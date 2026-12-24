// 自家製の材料（タルト生地・クレームダマンド・クランブルなど）を、それを作るレシピに結ぶ（Ingredient.madeFrom）。
// 結ぶと、材料の値段（レシピの材料の合計を、できあがりの重さか材料の合計の重さで割る）とアレルゲン（レシピの材料のアレルゲン）がレシピから入る。
// レシピを直す・レシピの材料の値段が変わると、サーバー（recipes/madeFrom.ts の syncMadeFrom）が入れ直す。
import { sortAllergens } from "./allergens";
import { calcCost, round2 } from "./cost";
import { toMatchKey } from "./matchKey";
import { missingNutrients, LABEL_NUTRIENTS } from "./nutrition";
import type { Ingredient, RecipeItem, RecipeYield } from "./types";
import { toGrams } from "./units";

export type MadeFromPatch = Pick<Ingredient, "allergens" | "allergensConfirmed" | "purchasePrice" | "purchaseQty" | "purchaseUnit" | "priceTax" | "priceSource">
  & Partial<Pick<Ingredient, "nutrition" | "nutritionMissing">>;

/** 自家製の材料を作るレシピのうち、計算に使うところ */
export interface MadeRecipe { items: RecipeItem[]; yield?: Pick<RecipeYield, "finishedGrams"> }

/** できあがり全部の重さ（りんごのキャラメリゼなど、煮詰めて減ったあと）。入れていなければ null */
const finished = (y: MadeRecipe["yield"]) => (y?.finishedGrams && y.finishedGrams > 0 ? y.finishedGrams : null);

/** 材料の100gあたりの成分（kcal・protein・fat・carbohydrate・salt）。自家製なら材料の nutrition、ほかは結んだ共有の材料（成分表）から */
export type NutritionOf = (ing: Ingredient) => Record<string, number> | null | undefined;

/**
 * 中身の材料の成分（100gあたり）から、自家製の材料の100gあたりの成分を出す。
 * 重さは値段と同じく、できあがり全部の重さ（yield.finishedGrams）。入れていなければ材料の合計（焼く・煮詰めるで減る分は見ない）。成分の分からない行は 0 として足し、行数を missing に返す
 */
export function madeFromNutrition({ items, yield: y }: MadeRecipe, ingById: Map<string, Ingredient>, nutOf: NutritionOf): { nutrition: Record<string, number> | null; missing: number } {
  const sum: Record<string, number> = {};
  let grams = 0;
  let missing = 0;
  let known = 0;
  for (const it of items) {
    if (!it.name.trim() || it.unit === "適量") continue;
    const ing = it.ingredientId ? ingById.get(it.ingredientId) : undefined;
    const g = toGrams(it.qty, it.unit, ing ?? {});
    if (g === null || g <= 0) { missing += 1; continue; }
    grams += g;
    const n = ing ? nutOf(ing) : null;
    const lack = missingNutrients(n);
    if (!n || lack.length === LABEL_NUTRIENTS.length) { missing += 1; continue; }
    // ラベルの5項目のどれかが空（熱量だけ入っているなど）、または中身にまた自家製の材料があり、その中身に成分の分からない行が残っていれば、
    // こちらも欠けている（入れ子でもラベルに少ない値を出さない。2026-12-19：以前は熱量だけの材料も「分かる」と数えた）
    if (lack.length || (ing?.madeFrom && (ing.nutritionMissing ?? 0) > 0)) missing += 1;
    const keys = Object.keys(n).filter((k) => typeof n[k] === "number" && Number.isFinite(n[k]) && n[k] >= 0);
    known += 1;
    for (const k of keys) sum[k] = (sum[k] ?? 0) + (n[k] * g) / 100;
  }
  if (!known || grams <= 0) return { nutrition: null, missing };
  return { nutrition: Object.fromEntries(Object.entries(sum).map(([k, v]) => [k, Math.round((v / (finished(y) ?? grams)) * 100 * 100) / 100])), missing };
}

/**
 * レシピから、自家製の材料に入れる値。値段は材料の値段がそろっているときだけ（足りなければ null＝計算に入らない）。
 * nutOf を渡すと成分（100gあたり）も入れる（サーバーが共有の材料の成分を読んで渡す。画面は値段とアレルゲンだけ）
 */
export function madeFromPatch(recipe: MadeRecipe, ingById: Map<string, Ingredient>, nutOf?: NutritionOf): MadeFromPatch & { missing: number } {
  const { items } = recipe;
  const r = calcCost(items, ingById);
  const ids = [...new Set(items.map((i) => i.ingredientId).filter((x): x is string => !!x))];
  const allergens = sortAllergens(ids.flatMap((id) => ingById.get(id)?.allergens ?? []));
  // 中身の材料がすべて結ばれて、すべてアレルゲンを確かめてあれば「確認済み」
  const confirmed = items.every((it) => !it.name.trim() || (!!it.ingredientId && ingById.get(it.ingredientId)?.allergensConfirmed === true));
  const grams = Math.round(finished(recipe.yield) ?? r.totalGrams);
  return {
    allergens,
    allergensConfirmed: confirmed,
    purchasePrice: r.missing === 0 && grams > 0 ? round2(r.total) : null,
    purchaseQty: grams > 0 ? grams : 1,
    purchaseUnit: "g",
    priceTax: 0,
    priceSource: null,
    ...(nutOf ? (({ nutrition, missing }) => ({ nutrition, nutritionMissing: missing }))(madeFromNutrition(recipe, ingById, nutOf)) : {}),
    missing: r.missing,
  };
}

/** 今の材料の値と違うところがあるか（同じなら書かない。トリガが何度も回らないように） */
export function madeFromChanged(ing: Partial<Ingredient>, p: MadeFromPatch): boolean {
  const keys = Object.keys(p) as (keyof MadeFromPatch)[];
  return keys.some((k) => JSON.stringify(ing[k] ?? null) !== JSON.stringify(p[k] ?? null));
}

/**
 * レシピ recipeId が、材料 ingredientId を（自家製の材料をたどって）使っているか。
 * 使っていれば、その材料をそのレシピに結ぶとぐるぐる回るので結ばない
 */
export function usesIngredient(
  recipeId: string, ingredientId: string,
  recipeIngredients: Map<string, readonly string[]>, madeFromOf: Map<string, string>,
): boolean {
  const seen = new Set<string>();
  const stack = [recipeId];
  while (stack.length) {
    const rid = stack.pop()!;
    if (seen.has(rid)) continue;
    seen.add(rid);
    for (const id of recipeIngredients.get(rid) ?? []) {
      if (id === ingredientId) return true;
      const sub = madeFromOf.get(id);
      if (sub) stack.push(sub);
    }
  }
  return false;
}

/** 材料の名前と同じ名前のレシピ（自家製の材料の結び先の候補）。名前は照合キーで比べる */
export function madeFromCandidates<R extends { id: string; name: string }>(ing: { name: string; aliases?: string[] }, recipes: R[]): R[] {
  const keys = new Set([ing.name, ...(ing.aliases ?? [])].map(toMatchKey).filter(Boolean));
  const strip = (k: string) => k.replace(/^(自家製|手作り|ホームメイド)/, "");
  const loose = new Set([...keys].map(strip));
  return recipes.filter((r) => {
    const k = toMatchKey(r.name);
    return k && (keys.has(k) || loose.has(strip(k)));
  });
}

/**
 * 名前の一部が同じレシピ（「ダマンド」→「クレームダマンド」、「キャラメリゼ」→「りんごのキャラメリゼ」）。
 * 前か後ろが3文字以上そろうものだけ。仕入れる材料（バター・生クリーム）を間違えて結ばないよう、使うのは自家製らしい名前の材料だけにする
 */
export function madeFromPartial<R extends { id: string; name: string }>(ing: { name: string; aliases?: string[] }, recipes: R[]): R[] {
  const strip = (k: string) => k.replace(/^(自家製|手作り|ホームメイド)/, "");
  const keys = [...new Set([ing.name, ...(ing.aliases ?? [])].map(toMatchKey).map(strip))].filter((k) => k.length >= 3);
  if (!keys.length) return [];
  return recipes.filter((r) => {
    const k = toMatchKey(r.name);
    return k.length >= 3 && keys.some((x) => x !== k && (k.endsWith(x) || k.startsWith(x) || x.endsWith(k)));
  });
}

/** 自家製らしい名前（生地・クリームなど）。レシピに結ぶよう勧める */
export const HOMEMADE_HINT = /キャラメリゼ|コンフィ|プラリネ|グラサージュ|ナパージュ|アパレイユ|クーリ|ムース|生地|シュクレ|サブレ|ブリゼ|ダマンド|アーモンドクリーム|フランジパーヌ|カスタード|パティシエール|クランブル|シュトロイゼル|ボトム|ガナッシュ|ジェノワーズ|ビスキュイ|スポンジ|ソース|コンポート|ジャム|シロップ|クリーム|フィリング|ペースト|自家製|手作り/;

/** 自家製材料（ほかのレシピの材料として作るレシピ）の分類の名前。一覧では材料に結んだレシピと一緒に別のグループにする */
export const HOMEMADE_CATEGORY = "自家製材料";

/**
 * 自家製の材料の成分を、保存してある値ではなく、今の中身のレシピと中身の材料から計算し直した材料の一覧（画面のラベル・栄養の目安用）。
 * 2026-12-19 GPT 検証：材料を直すと、じかに使う行はすぐ新しい値になるが、自家製の材料に保存した成分はサーバーがあとから入れ直すので、
 * その間ラベルに新旧が混ざった値（0→0.4→1.2）が出て、印刷もできた。全部を同じ時点の材料から計算すれば混ざらない。
 * 中身のレシピが読めていない材料・入れ子が輪になっている材料は、保存してある値のまま。計算はサーバーの syncMadeFrom と同じ madeFromNutrition
 */
export function withLiveMadeFrom(
  ingById: Map<string, Ingredient>, recipeById: Map<string, MadeRecipe>, nutOf: NutritionOf,
): Map<string, Ingredient> {
  const out = new Map(ingById);
  const done = new Set<string>();
  const visiting = new Set<string>();
  // 輪のせいで計算し直せなかった材料（それを使う材料も、保存した値と混ぜないよう計算し直さない）
  const stale = new Set<string>();
  const live: NutritionOf = (ing) => {
    const cur = out.get(ing.id) ?? ing;
    return cur.madeFrom ? cur.nutrition ?? null : nutOf(cur);
  };
  const solve = (id: string) => {
    if (done.has(id) || visiting.has(id)) return;
    const ing = out.get(id);
    const recipe = ing?.madeFrom ? recipeById.get(ing.madeFrom) : undefined;
    if (!ing || !recipe) { done.add(id); return; }
    visiting.add(id);
    for (const it of recipe.items) if (it.ingredientId && out.get(it.ingredientId)?.madeFrom) solve(it.ingredientId);
    // 中身に輪がある（自分を使う・まだ計算中の材料を使う）ときは計算しない（保存してある値のまま）
    const loop = recipe.items.some((it) => it.ingredientId && (visiting.has(it.ingredientId) || stale.has(it.ingredientId)));
    visiting.delete(id);
    if (loop) { stale.add(id); done.add(id); return; }
    const { nutrition, missing } = madeFromNutrition(recipe, out, live);
    out.set(id, { ...ing, nutrition, nutritionMissing: missing });
    done.add(id);
  };
  for (const id of ingById.keys()) solve(id);
  return out;
}
