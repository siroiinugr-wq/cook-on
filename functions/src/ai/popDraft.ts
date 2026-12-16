// 店頭のポップの説明と英語の品名を、レシピの名前と材料から AI で下書きする（5品で1クレジット）。
// 案を返すだけで保存はしない。ポップの画面で人が直して「レシピに覚える」（setRecipePop）
import { getFirestore } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { POP_DRAFT_BATCH, POP_DRAFT_MAX } from "../shared/credits";
import { sanitizePop } from "../shared/pop";
import type { Recipe } from "../shared/types";
import { GEMINI_API_KEY, REGION } from "./config";
import { idOf, requireRole, requireVerified, ROLES } from "../core/auth";
import { requestIdOf, runWithCredits } from "../core/credits";
import { addUsage, callGeminiJson, type Usage } from "./gemini";
import { POP_SCHEMA, POP_SYSTEM, type PopAnswer } from "./prompts";

export interface PopDraft { recipeId: string; nameEn: string; description: string }

const MASS = new Set(["g", "kg", "ml", "l", "cc"]);
/** 主な材料（重い順に8つ）。重さの単位でないもの（個・本）は後ろ */
function mainItems(r: Recipe): string {
  const w = (it: Recipe["items"][number]) => (MASS.has(String(it.unit).toLowerCase()) ? (it.qty ?? 0) * (String(it.unit).toLowerCase() === "kg" || String(it.unit).toLowerCase() === "l" ? 1000 : 1) : -1);
  return r.items.filter((it) => it.name).slice().sort((a, b) => w(b) - w(a)).slice(0, 8).map((it) => it.name).join("・");
}

export const draftPops = onCall({ region: REGION, timeoutSeconds: 300, secrets: [GEMINI_API_KEY] }, async (req) => {
  const orgId = idOf(req.data?.orgId, "店舗ID");
  const uid = requireRole(req.auth, orgId, ROLES.EDIT);
  requireVerified(req.auth);
  const requestId = requestIdOf(req.data?.requestId);
  const ids = [...new Set((Array.isArray(req.data?.recipeIds) ? req.data.recipeIds : []).map((x: unknown) => idOf(x, "レシピ")))].slice(0, POP_DRAFT_MAX) as string[];
  if (!ids.length) throw new HttpsError("invalid-argument", "レシピを選んでください。");
  const col = getFirestore().collection(`organizations/${orgId}/recipes`);
  const snaps = await Promise.all(ids.map((id) => col.doc(id).get()));
  const list = snaps.filter((s) => s.exists).map((s) => ({ ...(s.data() as Recipe), id: s.id }));
  if (!list.length) throw new HttpsError("not-found", "レシピが見つかりません。");
  // お店の書き方の見本：ほかのレシピにもう書いてある説明（3つまで）。口調と長さをそろえるため
  const want = new Set(ids);
  const samples = (await col.where("archived", "==", false).limit(200).get()).docs
    .map((d) => ({ ...(d.data() as Recipe), id: d.id }))
    .filter((r) => !want.has(r.id) && r.pop?.description)
    .slice(0, 3)
    .map((r) => `【${r.name}】${r.pop!.description!.replace(/\n/g, "／")}`);
  const batches: (typeof list)[] = [];
  for (let i = 0; i < list.length; i += POP_DRAFT_BATCH) batches.push(list.slice(i, i + POP_DRAFT_BATCH));

  return runWithCredits({ orgId, uid, action: "popDraft", units: batches.length, requestId }, async () => {
    let usage: Usage = { in: 0, out: 0 };
    let used = 0;
    const out: PopDraft[] = [];
    for (const b of batches) {
      try {
        const rows = b.map((r, i) => [
          `${i}. ${r.name}`,
          r.category ? `分類：${r.category}${r.subcategory ? `・${r.subcategory}` : ""}` : "",
          `材料：${mainItems(r) || "（なし）"}`,
          r.pop?.description ? `今の説明：${r.pop.description.replace(/\n/g, "／")}` : "",
          r.pop?.nameEn ? `今の英語名：${r.pop.nameEn}` : "",
        ].filter(Boolean).join("｜")).join("\n");
        const prompt = `${samples.length ? `お店の書き方の例：\n${samples.join("\n")}\n\n` : ""}商品：\n${rows}`;
        const r = await callGeminiJson<PopAnswer>({ system: POP_SYSTEM, prompt, schema: POP_SCHEMA, temperature: 0.7, maxOutputTokens: 4096 });
        usage = addUsage(usage, r.usage);
        used++;
        b.forEach((rec, i) => {
          const a = r.output.r?.find((x) => x.i === i);
          const pop = sanitizePop({ nameEn: a?.en, description: String(a?.desc ?? "").replace(/\\n/g, "\n") });
          if (pop) out.push({ recipeId: rec.id, nameEn: pop.nameEn ?? "", description: pop.description ?? "" });
        });
      } catch (e) {
        console.warn("ポップの下書きを作れませんでした", orgId, String((e as Error)?.message ?? e));
      }
    }
    if (!used) throw new HttpsError("internal", "AIが答えませんでした。クレジットは使われていません。");
    return { result: { drafts: out }, usage, usedUnits: used };
  });
});
