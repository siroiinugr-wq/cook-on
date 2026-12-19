// 材料の表：分量（倍率をかけた値）・g・原価。原価に入らなかった行は理由を出す
import { RefBadge } from "../ingredient/RefBadge";
import { Link, useLocation } from "react-router-dom";
import { calcCost, yen, type MissingReason } from "@shared/cost";
import type { Ingredient, RecipeItem } from "@shared/types";
import { formatQty } from "@shared/units";
import { nutritionGapText, type NutritionOf } from "@shared/nutrition";
import { issuesOfIngredient } from "../../lib/labelChecks";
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
export function ItemsTable({ items, byId, factor, nutOf, canEdit = false, recipeById = new Map() }: {
  items: RecipeItem[]; byId: Map<string, Ingredient>; factor: number; nutOf?: NutritionOf; canEdit?: boolean;
  /** 自家製の材料の中身のレシピ（中の材料の不足まで出す） */
  recipeById?: Map<string, { items: RecipeItem[] }>;
}) {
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
                  {nutOf && it.unit !== "適量" && <RowChecks ing={it.ingredientId ? byId.get(it.ingredientId) : undefined} byId={byId} recipeById={recipeById} nutOf={nutOf} canEdit={canEdit} open={open} noGrams={l.missing === "noGrams"} />}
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

/**
 * 行の足りないもの（ラベルに要るもの）。自家製の材料は中身までたどり、「クリーム → 粉：アレルゲン未確認」のように葉の材料を出して、
 * 押すと葉の材料をじかに開く（保存・閉じたらこのレシピへ戻る）。重さが分からないのは上の原価の理由と同じなので出さない
 */
function RowChecks({ ing, byId, recipeById, nutOf, canEdit, open, noGrams }: {
  ing?: Ingredient; byId: Map<string, Ingredient>; recipeById: Map<string, { items: RecipeItem[] }>; nutOf: NutritionOf;
  canEdit: boolean; open: (id: string) => string; noGrams: boolean;
}) {
  if (!ing) return null;
  const issues = issuesOfIngredient(ing, byId, recipeById, nutOf);
  if (!issues.length) return null;
  const chips = issues.flatMap((x) => {
    const who = x.via.length ? `${[...x.via, x.name].join(" → ")}：` : "";
    const texts: [string, boolean][] = [
      ...(x.nutrition && !(noGrams && !x.via.length) ? [[nutritionGapText(x.nutrition), true] as [string, boolean]] : []),
      ...(x.allergen ? [["アレルゲン未確認", false] as [string, boolean]] : []),
    ];
    // 中身のレシピが読めない自家製の材料は、中身のレシピへ。栄養の警告からは、材料の編集で空の欄まで動かす（need=nutrition）
    const to = (nut: boolean) => x.id === ing.id && ing.madeFrom ? `/recipes/${ing.madeFrom}` : canEdit ? `${open(x.id)}${nut ? "&need=nutrition" : ""}` : null;
    return texts.map(([t, nut]) => ({ key: `${x.id}:${t}`, text: `${who}${t}`, to: to(nut) }));
  });
  if (!chips.length) return null;
  return (
    <span className="mt-0.5 flex flex-wrap gap-1">
      {chips.map((c) => c.to
        ? <Link key={c.key} to={c.to} className="rounded-full bg-warn-soft px-1.5 py-0.5 text-[11px] text-warn-strong underline">{c.text}</Link>
        : <span key={c.key} className="rounded-full bg-warn-soft px-1.5 py-0.5 text-[11px] text-warn-strong">{c.text}</span>)}
    </span>
  );
}
