// 取り込みのプレビューを、材料マスターとレシピに保存する
// - 店舗の材料に結びついた行 → その材料
// - 共有マスターに結びついた行 → 同じ共有マスターを使う店舗の材料があればそれ、無ければ作る（仕入れ値は空）
// - 結びつかなかった行 → 名前で新しい材料を作る（同じ名前は1つにまとめる）
import { shopNameFor } from "../shared/mext";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { suggestAllergens } from "../shared/allergenGuess";
import type { ParsedRecipe } from "../shared/importTypes";
import { guessPieces } from "../shared/tidy";
import { toMatchKey } from "../shared/matchKey";
import { deriveRecipe, sanitizeRecipe } from "../shared/recipe";
import type { GlobalIngredient, Ingredient } from "../shared/types";
import { refPricePatch } from "../shared/link";
import { globalIndex } from "../ai/globalIndex";
import { rememberAliases } from "../ai/resolve";
import { loadIngredientMap } from "./save";

const MAX_RECIPES = 300;

/**
 * recipes は「取り込まない」（skip）も含めた一覧。レシピの id は「取り込みの id と一覧の番号」で決めるので、
 * 途中で止まって押し直しても同じレシピは1つだけ（材料は、前の回で作ったものが名前で見つかる）
 */
export async function saveImportedRecipes(orgId: string, uid: string, importId: string, recipes: ParsedRecipe[]): Promise<string[]> {
  const db = getFirestore();
  const org = `organizations/${orgId}`;
  const ingById = await loadIngredientMap(orgId);
  const g = await globalIndex();
  const byGlobal = new Map([...ingById.values()].filter((i) => i.globalRef).map((i) => [i.globalRef!, i.id]));
  const byName = new Map([...ingById.values()].flatMap((i) => [i.name, ...(i.aliases ?? [])].map((n) => [toMatchKey(n), i.id] as const)));
  const newIngs: Ingredient[] = [];
  const aliases: { name: string; globalId: string }[] = [];

  const create = (name: string, globalId: string | null): string => {
    const gl = globalId ? g.byId.get(globalId) : undefined;
    const ing: Ingredient = {
      id: db.collection(`${org}/ingredients`).doc().id,
      name: gl ? shopNameFor(gl.id, gl.name, name) : name.slice(0, 60),
      purchasePrice: null,
      purchaseQty: 1,
      purchaseUnit: "kg",
      // 共有の材料のアレルゲンに、名前からの推定を足す（お店が確かめるまでは「未確認」のまま）
      allergens: suggestAllergens([], `${name} ${gl?.name ?? ""}`, gl?.allergens ?? [], gl?.id),
      globalRef: gl ? gl.id : null,
    };
    newIngs.push(ing);
    ingById.set(ing.id, ing);
    byName.set(toMatchKey(ing.name), ing.id);
    if (gl) byGlobal.set(gl.id, ing.id);
    return ing.id;
  };

  const picked = recipes.map((r, n) => ({ r, id: `${importId}-${n}` })).filter((x) => !x.r.skip).slice(0, MAX_RECIPES);
  const inputs = picked.map(({ r }) => {
    const items = r.items.map((it) => {
      const m = it.match;
      let id: string | null = null;
      if (m.kind === "tenant" && m.id && ingById.has(m.id)) id = m.id;
      else if (m.kind === "global" && m.id && g.byId.has(m.id)) {
        id = byGlobal.get(m.id) ?? create(it.std || it.raw, m.id);
        if (m.via === "user" || (m.via === "ai" && m.confidence >= 0.85)) aliases.push({ name: it.std || it.raw, globalId: m.id });
      } else {
        const name = (it.std || it.raw).trim();
        if (name) id = byName.get(toMatchKey(name)) ?? create(name, null);
      }
      const ing = id ? ingById.get(id) : undefined;
      return { ingredientId: id, name: ing?.name ?? it.raw, qty: it.qty, unit: it.unit, ...(it.raw && it.raw !== ing?.name ? { note: `元の表記：${it.raw}` } : {}) };
    });
    return sanitizeRecipe({
      name: r.name, category: r.category, subcategory: r.subcategory ?? "", tags: ["取り込み"], items,
      steps: r.steps.map((text) => ({ text })), yield: { pieces: r.pieces ?? guessPieces([r.name, r.notes, ...r.steps]) ?? 1 },
      sellingPrice: null, targetCostRate: null, memo: r.notes,
    });
  });
  // 前の回で保存できていて、そのあと手で直したレシピは上書きしない
  const before = picked.length ? await db.getAll(...picked.map((x) => db.doc(`${org}/recipes/${x.id}`))) : [];
  const edited = new Set(before.filter((d) => Number(d.get("version") ?? 1) > 1).map((d) => d.id));

  // 共有の材料に参考価格があれば、仕入れ値が決まるまでの目安として入れる（「参考価格」の印付き）
  const gIds = [...new Set(newIngs.map((i) => i.globalRef).filter((x): x is string => !!x))];
  for (let i = 0; i < gIds.length; i += 300) {
    const docs = await db.getAll(...gIds.slice(i, i + 300).map((id) => db.doc(`globalIngredients/${id}`)));
    const byId = new Map(docs.filter((d) => d.exists).map((d) => [d.id, d.data() as GlobalIngredient]));
    for (const ing of newIngs) if (ing.globalRef && byId.has(ing.globalRef)) Object.assign(ing, refPricePatch(ing, byId.get(ing.globalRef)));
  }

  // Firestore の一括書き込みは500件まで。材料 → レシピの順に400件ずつ
  const writes: ((b: FirebaseFirestore.WriteBatch) => void)[] = [];
  for (const ing of newIngs) {
    const { id, ...data } = ing;
    writes.push((b) => b.set(db.doc(`${org}/ingredients/${id}`), { ...data, createdBy: uid, createdAt: FieldValue.serverTimestamp() }));
  }
  const ids: string[] = [];
  for (const [n, input] of inputs.entries()) {
    if (typeof input === "string") continue;
    const ref = db.doc(`${org}/recipes/${picked[n].id}`);
    ids.push(ref.id);
    if (edited.has(ref.id)) continue;
    const derived = deriveRecipe(input, ingById);
    writes.push((b) => b.set(ref, {
      ...input, ...derived, version: 1, archived: false, updatedBy: uid,
      createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
    }));
  }
  for (let i = 0; i < writes.length; i += 400) {
    const b = db.batch();
    writes.slice(i, i + 400).forEach((w) => w(b));
    await b.commit();
  }
  await rememberAliases(orgId, aliases);
  return ids;
}
