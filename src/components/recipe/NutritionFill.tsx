// 成分の分からない材料の100gあたりの栄養成分を、AIが Google 検索で1品ずつ調べて入れるボタン（1品1クレジット、見つからなかった品は0）。
// 自家製の材料（カスタードなど）は中身の材料までたどって調べる相手を集める（shared/nutrition.ts の nutritionLeaves）。
// 入れたあと、サーバーのトリガが自家製の材料の成分を入れ直し、レシピの栄養成分・ラベルに届く
import { useState } from "react";
import { nutritionSearchCredits, NUTRITION_SEARCH_MAX } from "@shared/credits";
import { useOrgCtx } from "../../contexts/OrgContext";
import { call, newRequestId } from "../../lib/store";
import { CostTag } from "../common/CreditBadge";
import { useCreditAction } from "../common/useCreditAction";

export type NutritionFilled = { id: string; values: Record<string, number>; basis: string; at: string };

export function NutritionFill({ targets, label, onDone }: { targets: { id: string; name: string }[]; label?: string; onDone?: (items: NutritionFilled[]) => void }) {
  const { orgId, org, canEdit, canRun } = useOrgCtx();
  const run = useCreditAction(org.credits);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  if (!targets.length || !canEdit || !canRun("nutritionSearch")) return null;
  const n = Math.min(targets.length, NUTRITION_SEARCH_MAX);
  const credits = nutritionSearchCredits(n);

  async function go() {
    setBusy(true);
    setMsg("");
    try {
      const names = targets.slice(0, 4).map((t) => t.name).join("・") + (targets.length > 4 ? ` ほか${targets.length - 4}品` : "");
      const r = await run({
        title: "栄養成分をネットで調べる", credits,
        detail: `${names} の100gあたりの栄養成分を、AIが Google 検索で調べて入れます（メーカーの表示や食品成分表。1回${NUTRITION_SEARCH_MAX}品まで）。「AI推定」と印が付き、見たページは材料に残ります。材料の編集でいつでも直せます。見つからなかった品のクレジットは戻ります。`,
        exec: () => call<{ filled: number; tried: number; left: number; names: string[]; items: NutritionFilled[] }>("fillNutritionFromWeb", { orgId, ingredientIds: targets.map((t) => t.id), requestId: newRequestId() }),
      });
      if (!r) return;
      if (r.items?.length) onDone?.(r.items);
      const miss = r.tried - r.filled;
      setMsg(r.filled
        ? `${r.names.join("・")} に成分を入れました${miss ? `（${miss}品は見つからず、袋の裏の値を手で入れてください）` : ""}。自家製の材料は少しあとに入れ直されます。${r.left ? `残り${r.left}品は、もう一度押すと調べます。` : ""}`
        : "ネットで確かな値が見つかりませんでした（クレジットは使われていません）。袋の裏の値を、材料の編集で入れてください。");
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-1">
      <button type="button" onClick={go} disabled={busy} className="inline-flex items-center gap-1 rounded-full border border-clay/40 bg-paper px-3 py-1 text-xs font-bold text-clay-strong disabled:opacity-50">
        {busy ? "調べています…" : label ?? `成分の分からない${targets.length}品をAIがネットで調べる`}
        {!busy && <CostTag credits={credits} />}
      </button>
      {msg && <p className="text-xs text-ink-soft">{msg}</p>}
    </div>
  );
}
