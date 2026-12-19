// レシピの画面の「表示の確認」と分量の行の印（ラベルに要るもの：アレルゲンの確認・栄養成分）。
// ラベル（lib/labelBuild.ts）と同じく、自家製の材料（madeFrom）は中身のレシピまでたどって、仕入れる材料（葉）で数える。
// 「クリーム → 粉」のように、どの自家製の材料を通って見つかったかも返し、画面から葉の材料をじかに開けるようにする
import { ingredientNutritionGap, type MissingNutrition, type NutritionOf } from "@shared/nutrition";
import type { Ingredient, RecipeItem } from "@shared/types";

export interface LeafIssue {
  /** 直す材料（仕入れる材料。中身のレシピが読めない自家製の材料はその材料） */
  id: string;
  name: string;
  /** 通ってきた自家製の材料の名前（外から順）。じかの行なら空 */
  via: string[];
  allergen: boolean;
  nutrition: Pick<MissingNutrition, "reason" | "lack"> | null;
}

type Sub = { items: RecipeItem[] };

/** 行1つ（の材料）から見つかる足りないもの。同じ材料は1回だけ（seen を外から渡すと、行をまたいでも1回） */
export function issuesOfIngredient(
  ing: Ingredient, ingById: Map<string, Ingredient>, recipeById: Map<string, Sub>, nutOf: NutritionOf | undefined,
  via: string[] = [], seenRecipe: Set<string> = new Set(),
): LeafIssue[] {
  const sub = ing.madeFrom ? recipeById.get(ing.madeFrom) : undefined;
  if (ing.madeFrom && sub && !seenRecipe.has(ing.madeFrom)) {
    const seen = new Set([...seenRecipe, ing.madeFrom]);
    const out: LeafIssue[] = [];
    for (const it of sub.items) {
      if (!it.name.trim() || !it.ingredientId) continue;
      const child = ingById.get(it.ingredientId);
      if (!child) continue;
      for (const x of issuesOfIngredient(child, ingById, recipeById, nutOf, [...via, ing.name], seen)) {
        const cur = out.find((o) => o.id === x.id);
        if (cur) { cur.allergen ||= x.allergen; cur.nutrition ??= x.nutrition; } else out.push(x);
      }
    }
    // 中身のアレルゲン・成分がそろっていても、自家製の材料そのものに入れ直しが済んでいない（サーバーが入れる前）なら自分で数える
    if (!out.length) {
      const gap = nutOf ? ingredientNutritionGap(ing, nutOf) : null;
      if (ing.allergensConfirmed !== true || gap) out.push({ id: ing.id, name: ing.name, via, allergen: ing.allergensConfirmed !== true, nutrition: gap || null });
    }
    return out;
  }
  // 仕入れる材料、または中身のレシピが読めない自家製の材料（自分の印で見る）
  const allergen = ing.allergensConfirmed !== true;
  const nutrition = nutOf ? ingredientNutritionGap(ing, nutOf) : null;
  return allergen || nutrition ? [{ id: ing.id, name: ing.name, via, allergen, nutrition }] : [];
}


/** レシピ全体：材料ごとに1回だけ（同じ粉を2つの経路で使っても1件） */
export function recipeLeafIssues(items: RecipeItem[], ingById: Map<string, Ingredient>, recipeById: Map<string, Sub>, nutOf: NutritionOf | undefined): LeafIssue[] {
  const out: LeafIssue[] = [];
  for (const it of items) {
    if (!it.name.trim() || it.unit === "適量" || !it.ingredientId) continue;
    const ing = ingById.get(it.ingredientId);
    if (!ing) continue;
    for (const x of issuesOfIngredient(ing, ingById, recipeById, nutOf)) {
      const cur = out.find((o) => o.id === x.id);
      if (cur) { cur.allergen ||= x.allergen; cur.nutrition ??= x.nutrition; } else out.push(x);
    }
  }
  return out;
}
