// 未入力のお知らせ（MASA 2026-12-19「未入力箇所（作り方など）があるものをお知らせ・チェックしてまとめて解除」）。
// レシピごとに空の項目を見つけ、お店が「解除」した項目（noticeDismiss/{recipeId}.kinds）は出さない。
// 判定はここ1か所（やることの画面・下の入口のバッジ・テストが同じものを使う）
import type { Recipe } from "@shared/types";
import { HOMEMADE_CATEGORY } from "@shared/madeFrom";

export type GapKind = "items" | "steps" | "category" | "link" | "sell" | "pack";

export const GAP_LABEL: Record<GapKind, string> = {
  items: "材料・分量",
  steps: "作り方",
  category: "分類",
  link: "材料の結び付け",
  sell: "売価",
  pack: "包装",
};
/** 並べる順（作り方が一番よく聞かれるので前に） */
export const GAP_ORDER: GapKind[] = ["steps", "items", "category", "link", "sell", "pack"];

export interface GapOptions {
  /** 経営の情報を見られる人か（売価・包装は見られる人だけに聞く） */
  money: boolean;
  /** お店で作る材料（madeFrom）に結んでいるレシピ。売価・包装を聞かない */
  homemadeIds: Set<string>;
}

/** このレシピで空の項目（解除したものも含む） */
export function recipeGaps(r: Recipe, o: GapOptions): GapKind[] {
  const out: GapKind[] = [];
  const items = r.items ?? [];
  if (!r.steps?.length) out.push("steps");
  if (!items.length) out.push("items");
  if (!r.category?.trim()) out.push("category");
  if (items.some((it) => !it.ingredientId && it.name.trim() && it.unit !== "適量")) out.push("link");
  // 自家製の材料のレシピ・試作中は売らないので、売価と包装は聞かない
  const forSale = !r.trial && r.category !== HOMEMADE_CATEGORY && !o.homemadeIds.has(r.id);
  if (o.money && forSale && r.sellingPrice == null) out.push("sell");
  if (o.money && forSale && !r.packaging?.length) out.push("pack");
  return GAP_ORDER.filter((k) => out.includes(k));
}

export interface RecipeNotice {
  recipe: Recipe;
  /** まだ出す項目 */
  open: GapKind[];
  /** 解除した項目のうち、今も空のもの（「解除したものを見る」で戻せる） */
  dismissed: GapKind[];
}

/** 一覧の行。open が空で dismissed だけのレシピも返す（画面で出し分ける） */
export function recipeNotices(recipes: Recipe[], dismissed: Map<string, string[]>, o: GapOptions): RecipeNotice[] {
  return recipes.flatMap((recipe) => {
    const gaps = recipeGaps(recipe, o);
    if (!gaps.length) return [];
    const off = new Set(dismissed.get(recipe.id) ?? []);
    return [{ recipe, open: gaps.filter((k) => !off.has(k)), dismissed: gaps.filter((k) => off.has(k)) }];
  });
}

/** まとめて解除したあとの kinds（only を渡すとその項目だけ解除） */
export function dismissKinds(n: RecipeNotice, prev: string[], only: GapKind | null): string[] {
  const add = only ? n.open.filter((k) => k === only) : n.open;
  // 今は埋まっている項目の印は捨てる（あとでまた空になったら、もう一度お知らせする）
  const still = prev.filter((k) => n.dismissed.includes(k as GapKind));
  return GAP_ORDER.filter((k) => still.includes(k) || add.includes(k));
}

/** まとめて戻したあとの kinds */
export function restoreKinds(n: RecipeNotice, prev: string[], only: GapKind | null): string[] {
  const back = new Set(only ? n.dismissed.filter((k) => k === only) : n.dismissed);
  return prev.filter((k) => n.dismissed.includes(k as GapKind) && !back.has(k as GapKind));
}
