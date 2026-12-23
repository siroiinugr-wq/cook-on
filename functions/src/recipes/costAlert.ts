// 原価高騰アラート（設計書 ①）。AIは使わないので無料。
// 材料の仕入れ値・アレルゲンが変わったら、その材料を使うレシピの原価とアレルゲンを計算し直す。
// 原価率が目標を超えたら（前は超えていなかったら）alerts に書く。値上がりは priceHistory に残す。
// 包装資材・包装セットを直したときも同じ計算し直しを使う（recipes/packagingAlert.ts）
import { onDocumentWritten } from "firebase-functions/v2/firestore";
import { getFirestore, FieldValue, type DocumentReference, type DocumentSnapshot, type QueryDocumentSnapshot } from "firebase-admin/firestore";
import { DEFAULT_TARGET_RATE } from "../shared/cost";
import { deriveRecipe, sanitizeRecipe } from "../shared/recipe";
import type { CostCache, Ingredient } from "../shared/types";
import { REGION } from "../ai/config";
import { loadIngredientMap, loadPackaging } from "./save";
import { syncMadeFrom } from "./madeFrom";

const WATCH: (keyof Ingredient)[] = ["purchasePrice", "purchaseQty", "purchaseUnit", "gramsPerPiece", "gramsPerMl", "allergens", "allergensConfirmed", "nutrition",
  // 成分の出どころ：共有の材料に結び直した・自家製の材料の中身の欠けが変わった（入れ子の自家製の材料まで入れ直すため。2026-12-16）
  "globalRef", "nutritionMissing"];

/**
 * 変わったもの（材料・包装資材・包装セット）を使うレシピの原価・アレルゲン・包装の列を計算し直し、
 * 目標の原価率を初めて超えたレシピは alerts に書く。cause はお知らせに出す「何が変わったか」
 */
export async function recalcRecipes(orgId: string, recipes: QueryDocumentSnapshot[], cause: { id: string; name: string }) {
  if (!recipes.length) return;
  const org = getFirestore().doc(`organizations/${orgId}`);
  const orgTarget = Number((await org.get()).data()?.settings?.targetCostRate) || DEFAULT_TARGET_RATE;

  // 仕入れをまとめて反映すると、同じレシピの計算し直しが同時にいくつも走る。古い値段で計算したほうが後から書くと
  // 原価がずれたまま残るので、「読んだときから変わっていなければ書く」にし、変わっていたら読み直して計算し直す（2026-12-23）
  let todo: DocumentSnapshot[] = recipes;
  for (let round = 1; todo.length; round++) {
    const again = await recalcOnce(orgId, org, todo, cause, orgTarget, round < RECALC_ROUNDS);
    if (!again.length) break;
    await new Promise((r) => setTimeout(r, 100 * round + Math.random() * 200)); // 同時に走っているものと、書く時をずらす
    todo = (await getFirestore().getAll(...again)).filter((d) => d.exists);
  }
  // 計算し直したレシピから作る自家製の材料にも入れ直す（その材料のトリガが、使っているレシピをまた計算し直す）
  await syncMadeFrom(orgId, recipes.map((r) => r.id));
}

/** 読み直す回数の上限。最後の回は、変わっていても書く（何も書かずに終わらせない） */
const RECALC_ROUNDS = 6;
/** Firestore のエラー番号：読んだときから変わっていた／もう無い */
const FAILED_PRECONDITION = 9;
const NOT_FOUND = 5;

/** 1回分。ほかの処理が先に書いていて、読み直しが要るレシピを返す。材料は必ずレシピより後に読む */
async function recalcOnce(orgId: string, org: DocumentReference, recipes: DocumentSnapshot[], cause: { id: string; name: string }, orgTarget: number, check: boolean): Promise<DocumentReference[]> {
  const [ingById, pack] = await Promise.all([loadIngredientMap(orgId), loadPackaging(orgId)]);
  const again: DocumentReference[] = [];
  const writes: Promise<unknown>[] = [];
  // 砂糖のように多くのレシピで使う材料もあるので、500件の上限が無い BulkWriter で書く
  const batch = getFirestore().bulkWriter();
  for (const r of recipes) {
    const input = sanitizeRecipe(r.data());
    if (typeof input === "string") continue;
    const derived = deriveRecipe(input, ingById, pack);
    // 版は上げない（中身は変えていない。計算結果だけ更新する）
    const data = {
      allergens: derived.allergens, costCache: derived.costCache,
      packagingIds: derived.packagingIds, packagingSetIds: derived.packagingSetIds,
    };
    writes.push((check && r.updateTime ? batch.update(r.ref, data, { lastUpdateTime: r.updateTime }) : batch.update(r.ref, data)).then(() => {
      const old = (r.data()?.costCache ?? null) as CostCache | null;
      const target = input.targetCostRate ?? orgTarget;
      const rate = derived.costCache.rate;
      // しまったレシピは知らせない（一覧に出ないレシピのお知らせがバッジに残っていた。2026-12-23）
      if (r.data()?.archived === true || rate === null || rate <= target || (old?.rate ?? 0) > target) return;
      return org.collection("alerts").add({
        kind: "costOverTarget",
        recipeId: r.id,
        recipeName: input.name,
        ingredientId: cause.id,
        ingredientName: cause.name,
        oldRate: old?.rate ?? null,
        newRate: rate,
        target,
        read: false,
        createdAt: FieldValue.serverTimestamp(),
      });
    }).catch((e: { code?: number }) => {
      if (e.code === FAILED_PRECONDITION) again.push(r.ref);
      else if (e.code !== NOT_FOUND) console.error("レシピの計算し直しを書けませんでした", orgId, r.id, e);
    }));
  }
  await batch.close();
  await Promise.all(writes);
  return again;
}

export const onIngredientWritten = onDocumentWritten(
  { document: "organizations/{orgId}/ingredients/{ingredientId}", region: REGION },
  async (event) => {
    const { orgId, ingredientId } = event.params;
    const before = event.data?.before.data() as Ingredient | undefined;
    const after = event.data?.after.data() as Ingredient | undefined;
    // 自家製の材料をレシピに結んだ（結び先を変えた）ら、そのレシピから値段・アレルゲンを入れる
    if (after?.madeFrom && after.madeFrom !== before?.madeFrom) {
      await syncMadeFrom(orgId, [after.madeFrom], ingredientId);
    }
    if (!before) return; // 新しく作ったときは、使っているレシピがまだ無い
    const org0 = getFirestore().doc(`organizations/${orgId}`);
    if (!after) {
      // 消したとき：使っていたレシピの原価・アレルゲンから外す（以前は計算し直さず、一覧に前の原価が残った。2026-11-12）
      const used = await org0.collection("recipes").where("ingredientIds", "array-contains", ingredientId).get();
      await recalcRecipes(orgId, used.docs, { id: ingredientId, name: before.name });
      return;
    }
    if (!WATCH.some((k) => JSON.stringify(before[k] ?? null) !== JSON.stringify(after[k] ?? null))) return;

    const org = getFirestore().doc(`organizations/${orgId}`);
    if (before.purchasePrice !== after.purchasePrice || before.purchaseQty !== after.purchaseQty || before.purchaseUnit !== after.purchaseUnit) {
      await org.collection(`ingredients/${ingredientId}/priceHistory`).add({
        from: { price: before.purchasePrice ?? null, qty: before.purchaseQty, unit: before.purchaseUnit },
        to: { price: after.purchasePrice ?? null, qty: after.purchaseQty, unit: after.purchaseUnit },
        at: FieldValue.serverTimestamp(),
      });
    }

    const recipes = await org.collection("recipes").where("ingredientIds", "array-contains", ingredientId).get();
    await recalcRecipes(orgId, recipes.docs, { id: ingredientId, name: after.name });
  },
);
