// レシピの保存・版の復元・アーカイブ（変更履歴は versions/{n} に残し、消さない）
// 検索用の列（材料の逆引き・アレルゲン・原価）は必ずここで作り直すので、画面からはレシピを直接書かせない。
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import type { PackCtx } from "../shared/packaging";
import { deriveRecipe, sanitizeRecipe, type RecipeInput } from "../shared/recipe";
import type { Ingredient, PackagingMaterial, PackagingSet } from "../shared/types";
import { REGION } from "../ai/config";
import { idOf, requireRole, roleOf, ROLES } from "../core/auth";
import { canSeeMoney } from "../shared/roles";
import { RECIPE_KEEP_ON_STAFF_SAVE } from "../shared/staffView";
import { syncMadeFrom } from "./madeFrom";

export async function loadIngredientMap(orgId: string): Promise<Map<string, Ingredient>> {
  const snap = await getFirestore().collection(`organizations/${orgId}/ingredients`).get();
  return new Map(snap.docs.map((d) => [d.id, { ...(d.data() as Ingredient), id: d.id }]));
}

/** 店舗の包装資材とセット（レシピの包装の原価に使う） */
export async function loadPackaging(orgId: string): Promise<PackCtx> {
  const db = getFirestore();
  const [mats, sets] = await Promise.all([
    db.collection(`organizations/${orgId}/packaging`).get(),
    db.collection(`organizations/${orgId}/packagingSets`).get(),
  ]);
  return {
    matById: new Map(mats.docs.map((d) => [d.id, { ...(d.data() as PackagingMaterial), id: d.id }])),
    setById: new Map(sets.docs.map((d) => [d.id, { ...(d.data() as PackagingSet), id: d.id }])),
  };
}

/** 保存の本体。既存なら今の中身を versions に写してから、版を1つ上げて上書きする */
export async function writeRecipe(orgId: string, recipeId: string | null, input: RecipeInput, uid: string, note = "", opts: { trial?: boolean } = {}) {
  const db = getFirestore();
  const col = db.collection(`organizations/${orgId}/recipes`);
  const ref = recipeId ? col.doc(recipeId) : col.doc();
  const [ingById, pack] = await Promise.all([loadIngredientMap(orgId), loadPackaging(orgId)]);
  const derived = deriveRecipe(input, ingById, pack);
  const version = await db.runTransaction(async (tx) => {
    const cur = await tx.get(ref);
    if (recipeId && !cur.exists) throw new HttpsError("not-found", "レシピが見つかりません。");
    const prev = cur.exists ? Number(cur.data()?.version ?? 1) : 0;
    if (cur.exists) {
      tx.set(ref.collection("versions").doc(String(prev)), { ...cur.data(), archivedAt: FieldValue.serverTimestamp() });
    }
    // 試作の印とメモはレシピの中身とは別に持つ（setRecipeTrial）。保存で消えないよう今の値を写す。新しく作るときは opts.trial
    const old = cur.data() ?? {};
    const trial = cur.exists
      ? Object.fromEntries((["trial", "trialNote", "trialAt"] as const).filter((k) => old[k] !== undefined).map((k) => [k, old[k]]))
      : opts.trial ? { trial: true } : {};
    tx.set(ref, {
      ...input,
      ...trial,
      ...derived,
      version: prev + 1,
      archived: false,
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: uid,
      ...(note ? { changeNote: note.slice(0, 100) } : {}),
      ...(cur.exists ? {} : { createdAt: FieldValue.serverTimestamp() }),
    });
    return prev + 1;
  });
  // このレシピから作る自家製の材料（タルト生地など）の値段・アレルゲンを入れ直す
  await syncMadeFrom(orgId, [ref.id]);
  return { recipeId: ref.id, version };
}

/** スタッフ（値段を見られない人）が保存したときは、売価・目標原価率・包装を今のレシピから引き継ぐ。
 *  スタッフの画面は値段を抜いた写しを読んでいるので、そのまま保存すると売価が消えてしまうため */
async function keepMoney(orgId: string, recipeId: string | null, input: RecipeInput, staff: boolean): Promise<RecipeInput> {
  if (!staff) return input;
  const cur = recipeId ? (await getFirestore().doc(`organizations/${orgId}/recipes/${recipeId}`).get()).data() : undefined;
  const out: Record<string, unknown> = { ...input, sellingPrice: null, sellingTaxRate: null, targetCostRate: null, packaging: [] };
  if (cur) for (const k of RECIPE_KEEP_ON_STAFF_SAVE) if (cur[k] !== undefined) out[k] = cur[k];
  return out as unknown as RecipeInput;
}

export const saveRecipe = onCall({ region: REGION }, async (req) => {
  const orgId = idOf(req.data?.orgId, "店舗ID");
  const uid = requireRole(req.auth, orgId, ROLES.EDIT);
  const recipeId = req.data?.recipeId ? idOf(req.data.recipeId, "レシピID") : null;
  const input = sanitizeRecipe(req.data?.recipe);
  if (typeof input === "string") throw new HttpsError("invalid-argument", input);
  const staff = !canSeeMoney(roleOf(req.auth, orgId));
  return writeRecipe(orgId, recipeId, await keepMoney(orgId, recipeId, input, staff), uid, String(req.data?.note ?? ""), { trial: req.data?.trial === true });
});

/** 過去の版に戻す＝その版の中身を新しい版として保存する（戻したことも履歴に残る） */
export const restoreRecipeVersion = onCall({ region: REGION }, async (req) => {
  const orgId = idOf(req.data?.orgId, "店舗ID");
  const uid = requireRole(req.auth, orgId, ROLES.EDIT);
  const recipeId = idOf(req.data?.recipeId, "レシピID");
  const version = Number(req.data?.version);
  if (!Number.isInteger(version) || version < 1) throw new HttpsError("invalid-argument", "版の番号が正しくありません。");
  const snap = await getFirestore().doc(`organizations/${orgId}/recipes/${recipeId}/versions/${version}`).get();
  if (!snap.exists) throw new HttpsError("not-found", "その版は見つかりません。");
  const input = sanitizeRecipe(snap.data());
  if (typeof input === "string") throw new HttpsError("failed-precondition", input);
  const staff = !canSeeMoney(roleOf(req.auth, orgId));
  return writeRecipe(orgId, recipeId, await keepMoney(orgId, recipeId, input, staff), uid, `第${version}版に戻した`);
});

/** 一覧から外す（消さない。履歴も残る）。戻すときは archived=false で同じ関数を呼ぶ */
export const archiveRecipe = onCall({ region: REGION }, async (req) => {
  const orgId = idOf(req.data?.orgId, "店舗ID");
  requireRole(req.auth, orgId, ROLES.EDIT);
  const recipeId = idOf(req.data?.recipeId, "レシピID");
  await getFirestore().doc(`organizations/${orgId}/recipes/${recipeId}`).update({
    archived: req.data?.archived !== false,
    updatedAt: FieldValue.serverTimestamp(),
  });
  return { ok: true };
});
