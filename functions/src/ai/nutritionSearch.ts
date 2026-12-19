// 成分の分からない材料の100gあたりの栄養成分を、Google 検索つきのAIが1品ずつ調べて入れる（nutritionSearch＝1品1クレジット）。
// - 入れるのはお店の材料の nutrition（材料の編集で手で入れる欄と同じ）。印 nutritionSource: "ai" と記録 nutritionWeb（調べた日・何を見たか・見たページ・検索の候補）を付ける。
//   お店が値を直すと印は消える（記録は残す）。ラベルの「栄養成分表示（推定値）」に使える
// - 材料が結んでいる共有の材料に成分が無ければ、運営の精査への提案にもする（globalSuggestions/ainut_{id}。採用されるとほかのお店にも入る）
// - 入れると材料のトリガ（onIngredientWritten）が、それを中身に使う自家製の材料（カスタードなど）の成分を入れ直し、外側のレシピへつながっていく
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { NUTRITION_SEARCH_BATCH, NUTRITION_SEARCH_MAX } from "../shared/credits";
import { cleanWebNutrition, LABEL_NUTRIENTS, nutritionComplete } from "../shared/nutrition";
import type { GlobalIngredient, GlobalSuggestion, Ingredient, NutritionWeb } from "../shared/types";
import { GEMINI_API_KEY, REGION } from "./config";
import { addUsage, callGeminiSearchJson, type Usage } from "./gemini";
import { NUTRITION_SEARCH_SYSTEM, type NutritionSearchAnswer } from "./prompts";
import { idOf, requireRole, requireVerified, ROLES } from "../core/auth";
import { requestIdOf, runWithCredits } from "../core/credits";

const SEARCH_PARALLEL = 4;
/** これより自信が低ければ入れない */
const MIN_CONFIDENCE = 0.5;

/** ラベルの5項目がそろっているか（熱量だけでは足りない。2026-12-19） */
const hasKcal = (n: Record<string, number> | null | undefined) => nutritionComplete(n);
/** お店が手で入れた項目は残し、空の項目だけネットの値で埋める */
const fillGaps = (own: Record<string, number> | null | undefined, web: Record<string, number>) =>
  Object.fromEntries(LABEL_NUTRIENTS.map((k) => [k, typeof own?.[k] === "number" && Number.isFinite(own[k]) && own[k] >= 0 ? own[k] : web[k]]));

/** 材料1つを調べる。見つからない・値がおかしい・自信が低ければ found は null */
export async function searchNutrition(m: { name: string; aliases?: string[]; labelName?: string; category?: string }): Promise<{ found: NutritionWeb | null; usage: Usage }> {
  const r = await callGeminiSearchJson<NutritionSearchAnswer>({
    system: NUTRITION_SEARCH_SYSTEM,
    prompt: `材料：${m.name}${m.aliases?.length ? `（別名：${m.aliases.slice(0, 3).join("・")}）` : ""}${m.labelName ? `\nラベルの名前：${m.labelName.slice(0, 60)}` : ""}${m.category ? `\n分類：${m.category}` : ""}`,
    maxOutputTokens: 2048,
  });
  const a = r.output;
  const c = Math.max(0, Math.min(1, Number(a?.c) || 0));
  const values = cleanWebNutrition(a);
  if (!values || c < MIN_CONFIDENCE) return { found: null, usage: r.usage };
  return {
    found: { at: new Date().toISOString(), values, basis: String(a.basis ?? "").slice(0, 60), c, sources: r.sources.slice(0, 8), searchHtml: r.searchHtml.slice(0, 20000) },
    usage: r.usage,
  };
}

export const fillNutritionFromWeb = onCall({ region: REGION, timeoutSeconds: 300, secrets: [GEMINI_API_KEY] }, async (req) => {
  const orgId = idOf(req.data?.orgId, "店舗ID");
  // 成分は値段ではないので、編集できる人なら使える（AIを使えるかは runWithCredits がメンバーごとに見る）
  const uid = requireRole(req.auth, orgId, ROLES.EDIT);
  requireVerified(req.auth);
  const requestId = requestIdOf(req.data?.requestId);
  const raw: unknown[] = Array.isArray(req.data?.ingredientIds) ? req.data.ingredientIds : [];
  const ids = [...new Set(raw.map((x) => idOf(x, "材料")))].slice(0, 100);
  if (!ids.length) throw new HttpsError("invalid-argument", "調べる材料を選んでください。");
  const db = getFirestore();
  const col = db.collection(`organizations/${orgId}/ingredients`);

  // 成分がまだ分からない材料だけ（自家製の材料は中身から計算するので調べない。共有の材料に成分があれば調べない）
  const snaps = await db.getAll(...ids.map((id) => col.doc(id)));
  const ings = snaps.filter((s) => s.exists).map((s) => ({ ...(s.data() as Ingredient), id: s.id })).filter((i) => !i.madeFrom && !hasKcal(i.nutrition));
  const refs = [...new Set(ings.map((i) => i.globalRef).filter((x): x is string => !!x))];
  const gSnaps = refs.length ? await db.getAll(...refs.map((id) => db.doc(`globalIngredients/${id}`))) : [];
  const globals = new Map(gSnaps.filter((s) => s.exists).map((s) => [s.id, { ...(s.data() as GlobalIngredient), id: s.id }]));
  const all = ings.filter((i) => !hasKcal(i.globalRef ? globals.get(i.globalRef)?.nutrition : null));
  const todo = all.slice(0, NUTRITION_SEARCH_MAX);
  if (!todo.length) return { filled: 0, tried: 0, left: 0, names: [], items: [] };

  const pending = await db.collection("globalSuggestions").where("source", "==", "ai").where("status", "==", "pending").get();
  const waiting = new Set(pending.docs.filter((d) => d.get("nutrition")).map((d) => String(d.get("globalId"))));

  return runWithCredits({ orgId, uid, action: "nutritionSearch", units: Math.ceil(todo.length / NUTRITION_SEARCH_BATCH), requestId }, async () => {
    let usage: Usage = { in: 0, out: 0 };
    let ok = 0;
    let filled = 0;
    const names: string[] = [];
    // 画面がすぐ出せるように、入れた値も返す（見たページ・検索の候補は材料の nutritionWeb に）
    const items: { id: string; values: Record<string, number>; basis: string; at: string }[] = [];
    for (let k = 0; k < todo.length; k += SEARCH_PARALLEL) {
      await Promise.all(todo.slice(k, k + SEARCH_PARALLEL).map(async (i) => {
        try {
          const g = i.globalRef ? globals.get(i.globalRef) : undefined;
          // 共有の材料の名前（成分表の名前）のほうが探しやすい。お店の呼び方は別名として渡す
          const r = await searchNutrition({ name: g?.name ?? i.name, aliases: [...(g && g.name !== i.name ? [i.name] : []), ...(i.aliases ?? [])], labelName: i.labelName, category: g?.category });
          usage = addUsage(usage, r.usage);
          ok++;
          const w = r.found;
          if (!w) return;
          // 調べている間にお店が手で入れていたら変えない
          const cur = await col.doc(i.id).get();
          if (!cur.exists || hasKcal(cur.get("nutrition"))) return;
          const values = fillGaps(cur.get("nutrition"), w.values);
          await col.doc(i.id).update({ nutrition: values, nutritionSource: "ai", nutritionWeb: w });
          filled++;
          names.push(i.name);
          items.push({ id: i.id, values, basis: w.basis, at: w.at });
          // 共有の材料に成分が無ければ、運営の精査画面に提案する（採用されるとほかのお店にも入る）
          if (g && !waiting.has(g.id)) {
            waiting.add(g.id);
            await db.doc(`globalSuggestions/ainut_${g.id}`).set(webNutritionSuggestion(g, w));
          }
        } catch (e) {
          console.warn("栄養成分の検索に失敗", orgId, i.id, String((e as Error)?.message ?? e));
        }
      }));
    }
    if (!ok) throw new HttpsError("internal", "ネットで調べられませんでした。クレジットは使われていません。");
    // 見つからなかった品のクレジットは戻す（入れた品の数だけ使う）
    return { result: { filled, tried: ok, left: all.length - todo.length, names, items }, usage, usedUnits: Math.ceil(filled / NUTRITION_SEARCH_BATCH) };
  });
});

/** ネットの成分を、運営が精査する共有の材料への提案にする */
export function webNutritionSuggestion(g: Pick<GlobalIngredient, "id" | "name">, w: NutritionWeb): Omit<GlobalSuggestion, "id"> {
  return {
    source: "ai", kind: "update", status: "pending", orgId: null, orgName: "ネットの栄養成分（AIが検索）", ingredientId: null,
    globalId: g.id, globalName: g.name, name: g.name, aliases: [], allergens: null, labelName: "", price: null,
    nutrition: w.values,
    note: `栄養成分（100gあたり）：${w.basis}・自信 ${Math.round(w.c * 100)}%`,
    sources: w.sources, searchHtml: w.searchHtml,
    sig: `ainut:${JSON.stringify(w.values)}`, updatedAt: FieldValue.serverTimestamp(),
  };
}
