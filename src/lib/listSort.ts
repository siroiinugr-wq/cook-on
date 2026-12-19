// 一覧（レシピ・材料）の並べ替えと「栄養成分が足りない」の見分け。並べ方は端末ごとに覚える（localStorage）
import { ingredientNutritionGap, recipeNutrition, type NutritionOf } from "@shared/nutrition";
import type { Ingredient, Recipe } from "@shared/types";

export type RecipeSort = "group" | "new" | "updated" | "name" | "rate";
export const RECIPE_SORTS: { id: RecipeSort; label: string; money?: boolean }[] = [
  { id: "group", label: "分類ごと" },
  { id: "new", label: "新着順" },
  { id: "updated", label: "更新順" },
  { id: "name", label: "名前順" },
  { id: "rate", label: "原価率の高い順", money: true },
];

export type IngredientSort = "name" | "new" | "updated" | "used";
export const INGREDIENT_SORTS: { id: IngredientSort; label: string }[] = [
  { id: "name", label: "名前順" },
  { id: "new", label: "新着順" },
  { id: "updated", label: "更新順" },
  { id: "used", label: "よく使う順" },
];

/** 日時を数に（無いものは 0 ＝いちばん後ろ） */
export function ms(v: unknown): number {
  if (!v) return 0;
  if (v instanceof Date) return v.getTime() || 0;
  if (typeof v === "string" || typeof v === "number") return new Date(v).getTime() || 0;
  const t = v as { toMillis?: () => number };
  return typeof t.toMillis === "function" ? t.toMillis() : 0;
}

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, "ja");

/** レシピを並べる（"group" はそのまま返す。分類ごとのまとまりは groupRecipes が作る） */
export function sortRecipes(list: Recipe[], sort: RecipeSort): Recipe[] {
  const xs = [...list];
  if (sort === "new") return xs.sort((a, b) => (ms(b.createdAt) || ms(b.updatedAt)) - (ms(a.createdAt) || ms(a.updatedAt)) || byName(a, b));
  if (sort === "updated") return xs.sort((a, b) => ms(b.updatedAt) - ms(a.updatedAt) || byName(a, b));
  if (sort === "name") return xs.sort(byName);
  // 原価率が分からないレシピは後ろ
  if (sort === "rate") return xs.sort((a, b) => (b.costCache?.rate ?? -1) - (a.costCache?.rate ?? -1) || byName(a, b));
  return xs;
}

/** 材料を並べる。新着順は作った日時（無い古い材料は後ろに名前順） */
export function sortIngredients(list: Ingredient[], sort: IngredientSort, usedIn: Map<string, number> = new Map()): Ingredient[] {
  const xs = [...list];
  if (sort === "new") return xs.sort((a, b) => ms(b.createdAt) - ms(a.createdAt) || byName(a, b));
  if (sort === "updated") return xs.sort((a, b) => ms(b.updatedAt) - ms(a.updatedAt) || byName(a, b));
  if (sort === "used") return xs.sort((a, b) => (usedIn.get(b.id) ?? 0) - (usedIn.get(a.id) ?? 0) || byName(a, b));
  return xs.sort(byName);
}

/** 材料の栄養成分がそろっていない（成分表にも袋の値にも、ラベルの5項目のどれかが無い。自家製は中身に欠けがある）。判定は shared/nutrition.ts の1か所 */
export function lacksNutrition(ing: Ingredient, nutOf: NutritionOf): boolean {
  return ingredientNutritionGap(ing, nutOf) !== null;
}

/** 栄養成分が出せない材料の行があるレシピ（ラベルの栄養成分表示が出ないもの）→ その数 */
export function recipesLackingNutrition(list: Recipe[], ingById: Map<string, Ingredient>, nutOf: NutritionOf): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of list) {
    const n = recipeNutrition(r.items ?? [], ingById, nutOf, r.yield ?? {}).missing.length;
    if (n) out.set(r.id, n);
  }
  return out;
}

/** 端末に覚えた並べ方を読む（知らない値なら初期値） */
export function loadChoice<T extends string>(key: string, ok: readonly { id: T }[], fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return ok.some((x) => x.id === v) ? (v as T) : fallback;
  } catch {
    return fallback;
  }
}
export function saveChoice(key: string, v: string) {
  try {
    localStorage.setItem(key, v);
  } catch {
    // 覚えられなくても使える
  }
}
