// レシピの栄養成分（1個あたり・100gあたり）。材料が結んだ共有の材料（食品成分表・既製品）の成分から計算した目安
import { Note } from "../common/Help";
import { useOrgCtx } from "../../contexts/OrgContext";
import { useMemo } from "react";
import { Link } from "react-router-dom";
import { MEXT_CREDIT } from "@shared/mext";
import { LABEL_NUTRIENT_NAMES, LABEL_NUTRIENTS, nutrientText, nutritionGapText, nutritionLeaves, finishedPerPiece, recipeNutrition, subRecipes } from "@shared/nutrition";
import type { Ingredient, Recipe } from "@shared/types";
import { useNutritionOf } from "../../hooks/useRecipeNutrition";
import { withLiveMadeFrom } from "@shared/madeFrom";
import { useCol } from "../../hooks/useData";
import { NutritionFill } from "./NutritionFill";
import { ui } from "../common/ui";

export function NutritionCard({ recipe, byId, canEdit }: { recipe: Recipe; byId: Map<string, Ingredient>; canEdit: boolean }) {
  const { seeMoney, recipesPath } = useOrgCtx();
  // 自家製の材料（カスタードなど）を使うときだけ、中身のレシピを読む（中身の材料の成分が分からなければ、AIで調べる相手にする）
  const homemade = recipe.items.some((it) => it.ingredientId && byId.get(it.ingredientId)?.madeFrom);
  const all = useCol<Recipe>(homemade ? recipesPath : null);
  const recipeById = useMemo(() => new Map(all.list.map((r) => [r.id, r as Recipe])), [all.list]);
  const subs = useMemo(() => subRecipes(recipe.items, byId, recipeById), [recipe, byId, recipeById]);
  const { nutOf, ready } = useNutritionOf(useMemo(() => [recipe, ...subs], [recipe, subs]), byId);
  // 自家製の材料の成分は今の中身から計算し直す（ラベルと同じ。2026-12-19）
  const live = useMemo(() => withLiveMadeFrom(byId, recipeById, nutOf), [byId, recipeById, nutOf]);
  const n = useMemo(() => recipeNutrition(recipe.items, live, nutOf, recipe.yield), [recipe, live, nutOf]);
  const leaves = useMemo(() => nutritionLeaves(recipe.items, live, recipeById, nutOf), [recipe, live, recipeById, nutOf]);
  if (!ready) return null;
  const tidy = canEdit && seeMoney && <Link to="/tidy#link" className="underline">データの整理で共有の材料に結ぶ</Link>;
  if (!n.perPiece) {
    return (
      <section className={`${ui.card} space-y-1 text-sm`}>
        <p className="font-bold">栄養成分</p>
        <p className="text-xs text-muted">材料が成分表（共有の材料）に結ばれていないので、まだ計算できません。{tidy}</p>
        <NutritionFill targets={leaves} />
      </section>
    );
  }
  const cols: [string, Record<string, number>][] = [[n.gramsPerPiece ? `1個（${Math.round(n.gramsPerPiece)}g）` : "1個", n.perPiece]];
  if (n.per100) cols.push(["100gあたり", n.per100]);
  return (
    <section className={`${ui.card} space-y-2 text-sm`}>
      <p className="font-bold">栄養成分（目安）</p>
      <table className="w-full text-sm">
        <thead><tr className="text-xs text-muted"><th className="text-left font-normal" />{cols.map(([h]) => <th key={h} className="text-right font-normal">{h}</th>)}</tr></thead>
        <tbody>
          {LABEL_NUTRIENTS.map((k) => (
            <tr key={k} className="border-t border-line">
              <td className="py-1">{LABEL_NUTRIENT_NAMES[k]}</td>
              {/* どれかの材料で値が分からない項目は「—」（0として足した少ない値を見せない） */}
              {cols.map(([h, v]) => <td key={h} className="py-1 text-right tabular-nums">{n.unknownKeys.includes(k) ? <span className="text-warn-strong">—</span> : nutrientText(k, v[k])}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      {n.missing.length > 0 && (
        <p className="text-xs text-warn-strong">
          成分がそろっていない材料：{n.missing.map((name) => { const m = n.missingIngs.find((x) => x.item === name || x.name === name); return m ? `${name}（${m.recipeId ? "自家製・" : ""}${nutritionGapText(m)}）` : `${name}（材料に未登録）`; }).join("、")}。
          {n.unknownKeys.length > 0 && `「—」の項目は計算できません。`}{tidy}
        </p>
      )}
      {n.missing.length > 0 && <NutritionFill targets={leaves} />}
      {n.aiNames.length > 0 && <p className="text-xs text-muted">AI推定：{n.aiNames.join("・")}の成分は、AIがネットで調べた値です（材料の編集で確かめ・直せます）。</p>}
      <Note short="材料の成分表から計算した推定値です。" title="栄養成分の目安について">
        <p>材料の成分表から計算した推定値です{finishedPerPiece(recipe.yield) ? "（100gあたりは、入れてある焼き上がりの重さで計算）" : "（焼いて減る水分は見ていません。レシピの編集で「焼き上がり1個の重さ」を入れると、100gあたりに反映します）"}。</p>
        <p>{n.missing.length ? "全部の材料の成分（5項目）がそろうと、ラベルに「栄養成分表示」として入れられます。" : "ラベルを作る画面で「栄養成分表示」としてラベルに入れられます。"}</p>
      </Note>
      <p className="text-[11px] text-faint">{MEXT_CREDIT}</p>
    </section>
  );
}
