// 材料の表：分量（倍率をかけた値）・g・原価。原価に入らなかった行は理由を出す
import { RefBadge } from "../ingredient/RefBadge";
import { Link, useLocation } from "react-router-dom";
import { calcCost, yen, type MissingReason } from "@shared/cost";
import type { Ingredient, RecipeItem } from "@shared/types";
import { formatQty } from "@shared/units";
import { ingredientNutritionGap, nutritionGapText, type NutritionOf } from "@shared/nutrition";
import { useOrgCtx } from "../../contexts/OrgContext";

export const MISSING_TEXT: Record<MissingReason, string> = {
  noIngredient: "材料の一覧に無い",
  noPrice: "仕入れ値が未入力",
  noGrams: "gに換算できない（1個の重さが未入力）",
};

/**
 * nutOf を渡すと、行ごとに「栄養 4項目未入力」「アレルゲン未確認」などの足りないものを出す（ラベルに必要なもの）。
 * 押すと材料の編集（自家製の材料は中身のレシピ）を開き、保存・閉じたらこのレシピに戻る。canEdit でない人には押せる印にしない
 */
export function ItemsTable({ items, byId, factor, nutOf, canEdit = false }: { items: RecipeItem[]; byId: Map<string, Ingredient>; factor: number; nutOf?: NutritionOf; canEdit?: boolean }) {
  const c = calcCost(items, byId, factor);
  // スタッフには原価の列を出さない（材料の写しに値段が無いので、出しても「—」になる）
  const { seeMoney } = useOrgCtx();
  // 材料を開いて保存・閉じたら、このレシピに戻る（from）
  const back = encodeURIComponent(useLocation().pathname);
  const open = (id: string) => `/ingredients?open=${id}&from=${back}`;
  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-paper">
      <table className="w-full text-sm">
        <thead className="bg-sand text-xs text-muted">
          <tr><th className="px-3 py-2 text-left font-medium">材料</th><th className="px-2 py-2 text-right font-medium">分量</th>{seeMoney && <th className="px-3 py-2 text-right font-medium">原価</th>}</tr>
        </thead>
        <tbody>
          {items.map((it, i) => {
            const l = c.lines[i];
            const qty = it.qty === null ? null : it.qty * factor;
            return (
              <tr key={i} className="border-t border-line align-top">
                <td className="px-3 py-2">
                  {it.ingredientId ? <Link to={open(it.ingredientId)} className="block underline decoration-line-strong underline-offset-2">{it.name}</Link> : <span className="block">{it.name}</span>}
                  {it.note && <span className="block text-xs text-muted">{it.note}</span>}
                  {l.missing && (seeMoney ? <Link to={it.ingredientId ? open(it.ingredientId) : "/tidy#link"} className="block text-xs text-warn-strong underline">{MISSING_TEXT[l.missing]}</Link>
                    : l.missing !== "noPrice" && <span className="block text-xs text-warn-strong">{MISSING_TEXT[l.missing]}</span>)}
                  {nutOf && it.unit !== "適量" && <RowChecks ing={it.ingredientId ? byId.get(it.ingredientId) : undefined} nutOf={nutOf} canEdit={canEdit} open={open} noGrams={l.missing === "noGrams"} />}
                </td>
                <td className="whitespace-nowrap px-2 py-2 text-right">
                  {it.unit === "適量" ? "適量" : `${formatQty(qty)}${it.unit}`}
                  {l.grams !== null && it.unit !== "g" && <span className="block text-xs text-muted">{formatQty(l.grams)}g</span>}
                </td>
                {seeMoney && <td className="whitespace-nowrap px-3 py-2 text-right">{l.cost === null ? <span className="text-faint">—</span> : yen(l.cost)}{l.cost !== null && it.ingredientId && byId.get(it.ingredientId)?.priceSource === "ref" && <RefBadge className="block w-fit ml-auto" />}</td>}
              </tr>
            );
          })}
        </tbody>
        <tfoot className="border-t-2 border-line-strong font-bold">
          <tr><td className="px-3 py-2">合計</td><td className="px-2 py-2 text-right">{formatQty(c.totalGrams)}g</td>{seeMoney && <td className="px-3 py-2 text-right">{yen(c.total)}</td>}</tr>
        </tfoot>
      </table>
    </div>
  );
}

/** 行の足りないもの（ラベルに要るもの）。重さが分からないのは上の原価の理由と同じなので出さない */
function RowChecks({ ing, nutOf, canEdit, open, noGrams }: { ing?: Ingredient; nutOf: NutritionOf; canEdit: boolean; open: (id: string) => string; noGrams: boolean }) {
  if (!ing) return null;
  const gap = noGrams ? null : ingredientNutritionGap(ing, nutOf);
  const allergen = !ing.madeFrom && ing.allergensConfirmed !== true;
  if (!gap && !allergen) return null;
  // 自家製の材料は中身のレシピで直す（中身の行にも同じ印が出る）
  const to = ing.madeFrom ? `/recipes/${ing.madeFrom}` : canEdit ? open(ing.id) : null;
  const chip = (text: string) => to
    ? <Link key={text} to={to} className="rounded-full bg-warn-soft px-1.5 py-0.5 text-[11px] text-warn-strong underline">{text}</Link>
    : <span key={text} className="rounded-full bg-warn-soft px-1.5 py-0.5 text-[11px] text-warn-strong">{text}</span>;
  return (
    <span className="mt-0.5 flex flex-wrap gap-1">
      {gap && chip(ing.madeFrom ? `自家製・${nutritionGapText(gap)}` : nutritionGapText(gap))}
      {allergen && chip("アレルゲン未確認")}
    </span>
  );
}
