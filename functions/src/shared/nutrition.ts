// レシピの栄養成分（1個あたり・100gあたり）。材料の100gあたりの成分 × 使った重さ を足して、できあがりの個数で割る。
// 焼くと水分が飛んで軽くなるが、成分の合計は変わらないので「1個あたり」は合計÷個数で出す。
// 100gあたりは、焼き上がりの重さが入っていればそれで割る（45gに焼き上がる52gの生地なら、同じ成分が45gに詰まる）。
// 成分表からの計算なので、ラベルには「推定値」と書く（食品表示基準：分析していない値はその旨を書く）
import type { Ingredient, RecipeItem } from "./types";
import { toGrams } from "./units";

export const LABEL_NUTRIENTS = ["kcal", "protein", "fat", "carbohydrate", "salt"] as const;
export type NutrientKey = (typeof LABEL_NUTRIENTS)[number];
export const LABEL_NUTRIENT_NAMES: Record<NutrientKey, string> = { kcal: "熱量", protein: "たんぱく質", fat: "脂質", carbohydrate: "炭水化物", salt: "食塩相当量" };

export type NutritionOf = (ing: Ingredient) => Record<string, number> | null | undefined;

export interface RecipeNutrition {
  /** 1個あたり（個数が無いレシピは全量）。unknownKeys の項目は分かる材料だけの足し算（少なく出る） */
  perPiece: Record<NutrientKey, number> | null;
  /** 100gあたり */
  per100: Record<NutrientKey, number> | null;
  /** 1個の重さ(g)。レシピに入れた値、無ければ材料の合計÷個数 */
  gramsPerPiece: number | null;
  /** 成分か重さが分からない材料の名前（1つでもあればラベルに出さない） */
  missing: string[];
  /** そのうち、お店の材料に結んであるもの（材料の編集で成分を入れられる）。自家製の材料は作るレシピ recipeId（中身を直す） */
  missingIngs: MissingNutrition[];
  /** どれかの材料で値が分からない項目（画面では「—」にする。0として出さない） */
  unknownKeys: NutrientKey[];
  /** AIがネットで調べた成分を使っている材料の名前（画面で「AI推定」と出す） */
  aiNames: string[];
}

/** 成分が足りない材料1つ。reason：weight＝重さに直せない／none＝成分が1つも無い／part＝一部の項目が空（lack）／inner＝自家製の中身に欠け */
export interface MissingNutrition { id: string; name: string; recipeId?: string; /** レシピの行の名前（材料の名前と違うことがある） */ item?: string; reason: "weight" | "none" | "part" | "inner"; lack?: NutrientKey[] }

const okNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;

/**
 * 100gあたりの成分のうち、分からない項目（ラベルの5項目）。空・数でない・マイナスは分からないとみなす。
 * 明示した 0 は分かっている値（食塩 0g など）。熱量だけ入っていても、ほかの4つが空ならそろっていない（以前はそろったことにして0gを刷った。2026-12-19）
 */
export function missingNutrients(n: Record<string, unknown> | null | undefined): NutrientKey[] {
  return LABEL_NUTRIENTS.filter((k) => !okNum(n?.[k]));
}
/** 5項目がすべて分かっているか */
export const nutritionComplete = (n: Record<string, unknown> | null | undefined) => missingNutrients(n).length === 0;
/** 1項目でも分かっているか */
export const hasAnyNutrient = (n: Record<string, unknown> | null | undefined) => missingNutrients(n).length < LABEL_NUTRIENTS.length;

/** 材料の成分が「そろっている」か。自家製の材料は、中身に成分の分からない行が残っていればそろっていない（0として足した少ない値なので） */
const innerMissing = (ing: Ingredient | undefined) => !!ing?.madeFrom && (ing.nutritionMissing ?? 0) > 0;

/** 材料1つの成分の足りなさ（無ければ null）。レシピの行・材料の一覧・ラベルで同じ判定を使う */
export function ingredientNutritionGap(ing: Ingredient, nutOf: NutritionOf): Pick<MissingNutrition, "reason" | "lack"> | null {
  const n = nutOf(ing);
  const lack = missingNutrients(n);
  if (lack.length === LABEL_NUTRIENTS.length) return { reason: "none", lack };
  if (lack.length) return { reason: "part", lack };
  if (innerMissing(ing)) return { reason: "inner" };
  return null;
}

/** レシピに入れた焼き上がり1個の重さ（無ければ、できあがり全部の重さ÷個数）。どちらも無ければ null＝材料の合計で計算する */
export function finishedPerPiece(y: { pieces?: number | null; gramsPerPiece?: number | null; finishedGrams?: number | null }): number | null {
  if (y.gramsPerPiece && y.gramsPerPiece > 0) return y.gramsPerPiece;
  return y.finishedGrams && y.finishedGrams > 0 ? y.finishedGrams / (y.pieces && y.pieces > 0 ? y.pieces : 1) : null;
}

export function recipeNutrition(
  items: RecipeItem[], ingById: Map<string, Ingredient>, nutOf: NutritionOf,
  y: { pieces?: number | null; gramsPerPiece?: number | null; finishedGrams?: number | null },
): RecipeNutrition {
  const sum = Object.fromEntries(LABEL_NUTRIENTS.map((k) => [k, 0])) as Record<NutrientKey, number>;
  const missing: string[] = [];
  const missingIngs: MissingNutrition[] = [];
  const unknown = new Set<NutrientKey>();
  const aiNames: string[] = [];
  let grams = 0;
  let known = 0;
  const miss = (name: string, ing: Ingredient | undefined, gap: Pick<MissingNutrition, "reason" | "lack">) => {
    if (!missing.includes(name)) missing.push(name);
    if (ing && !missingIngs.some((m) => m.id === ing.id)) missingIngs.push({ id: ing.id, name: ing.name, ...(ing.madeFrom ? { recipeId: ing.madeFrom } : {}), item: name, ...gap });
  };
  for (const it of items) {
    if (!it.name.trim() || it.unit === "適量") continue;
    const ing = it.ingredientId ? ingById.get(it.ingredientId) : undefined;
    const g = toGrams(it.qty, it.unit, ing ?? {});
    if (g !== null && g > 0) grams += g;
    if (!ing) { miss(it.name, undefined, { reason: "none" }); LABEL_NUTRIENTS.forEach((k) => unknown.add(k)); continue; }
    if (g === null || g <= 0) { miss(it.name, ing, { reason: "weight" }); LABEL_NUTRIENTS.forEach((k) => unknown.add(k)); continue; }
    const gap = ingredientNutritionGap(ing, nutOf);
    if (gap) {
      miss(it.name, ing, gap);
      // 分からない項目は「—」。分かる項目だけ画面の目安に入れる（missing にあるのでラベルには出ない）
      for (const k of gap.lack ?? []) unknown.add(k);
      if (gap.reason === "none") continue;
    }
    const n = nutOf(ing)!;
    known += 1;
    if (ing.nutritionSource === "ai" && !ing.madeFrom && !aiNames.includes(ing.name)) aiNames.push(ing.name);
    for (const k of LABEL_NUTRIENTS) if (okNum(n[k])) sum[k] += (n[k] * g) / 100;
  }
  const unknownKeys = LABEL_NUTRIENTS.filter((k) => unknown.has(k));
  const pieces = y.pieces && y.pieces > 0 ? y.pieces : 1;
  const gpp = finishedPerPiece(y) ?? (grams > 0 ? grams / pieces : null);
  if (!known) return { perPiece: null, per100: null, gramsPerPiece: gpp, missing, missingIngs, unknownKeys, aiNames };
  const map = (f: (v: number) => number) => Object.fromEntries(LABEL_NUTRIENTS.map((k) => [k, f(sum[k])])) as Record<NutrientKey, number>;
  return { perPiece: map((v) => v / pieces), per100: gpp ? map((v) => (v / pieces / gpp) * 100) : null, gramsPerPiece: gpp, missing, missingIngs, unknownKeys, aiNames };
}

/** 足りない理由を短く（「重さ不明」「栄養 4項目未入力」など）。分量表・ラベル・栄養の欄で共通 */
export function nutritionGapText(m: Pick<MissingNutrition, "reason" | "lack">): string {
  if (m.reason === "weight") return "重さ不明";
  if (m.reason === "inner") return "中身に成分不明";
  if (m.reason === "none") return "栄養 未入力";
  const lack = m.lack ?? [];
  return lack.length <= 2 ? `${lack.map((k) => LABEL_NUTRIENT_NAMES[k]).join("・")} 未入力` : `栄養 ${lack.length}項目未入力`;
}

/** 表示の丸め：熱量は整数、ほかは小数1桁（食塩相当量は1g未満なら2桁） */
export function nutrientText(k: NutrientKey, v: number): string {
  if (k === "kcal") return `${Math.round(v)}kcal`;
  const d = k === "salt" && v < 1 ? 100 : 10;
  return `${Math.round(v * d) / d}g`;
}

/** ラベルの栄養成分を何あたりで書くか（設定 settings.labelNutritionBasis。既定は100gあたり） */
export type NutritionBasis = "100g" | "piece";

/**
 * ラベルの栄養成分表示（横に並べる書き方）。「100g当たり　熱量 450kcal、…（推定値）」か「1個（45g）当たり　…」。
 * 100gあたりで1個の重さが分からないときは1個あたりで書く。
 * 成分の分からない材料が1つでもあれば出さない（少なく出た値をラベルに刷らせない）
 */
export function nutritionLabelText(n: RecipeNutrition, basis: NutritionBasis = "100g"): string | null {
  if (!n.perPiece || n.missing.length || n.unknownKeys.length) return null;
  const use100 = basis === "100g" && !!n.per100;
  const vals = use100 ? n.per100! : n.perPiece;
  const unit = use100 ? "100g当たり" : n.gramsPerPiece ? `1個（${Math.round(n.gramsPerPiece)}g）当たり` : "1個当たり";
  return `${unit}　${LABEL_NUTRIENTS.map((k) => `${LABEL_NUTRIENT_NAMES[k]} ${nutrientText(k, vals[k])}`).join("、")}（推定値）`;
}

/**
 * 成分の分からない「仕入れる材料」を、自家製の材料（madeFrom）の中身までたどって集める（AIでネットを調べる相手）。
 * カスタードを使うレシピなら、カスタードのレシピの中の卵黄・牛乳…まで見る。ぐるぐる回る結び方は1回で止める
 */
export function nutritionLeaves(
  items: RecipeItem[], ingById: Map<string, Ingredient>, recipeById: Map<string, { items: RecipeItem[] }>, nutOf: NutritionOf,
): { id: string; name: string }[] {
  const out: { id: string; name: string }[] = [];
  const seenRecipe = new Set<string>();
  const walk = (list: RecipeItem[]) => {
    for (const it of list) {
      if (!it.name.trim() || it.unit === "適量" || !it.ingredientId) continue;
      const ing = ingById.get(it.ingredientId);
      if (!ing) continue;
      if (ing.madeFrom) {
        const r = recipeById.get(ing.madeFrom);
        if (r && !seenRecipe.has(ing.madeFrom)) { seenRecipe.add(ing.madeFrom); walk(r.items); }
        continue;
      }
      if (!nutritionComplete(nutOf(ing)) && !out.some((o) => o.id === ing.id)) out.push({ id: ing.id, name: ing.name });
    }
  };
  walk(items);
  return out;
}

/** 自家製の材料の中身のレシピ（入れ子も）。画面が中身の材料の成分（共有の材料）を読むのに使う */
export function subRecipes<R extends { items: RecipeItem[] }>(items: RecipeItem[], ingById: Map<string, Ingredient>, recipeById: Map<string, R>): R[] {
  const out: R[] = [];
  const seen = new Set<string>();
  const walk = (list: RecipeItem[]) => {
    for (const it of list) {
      const rid = it.ingredientId ? ingById.get(it.ingredientId)?.madeFrom : undefined;
      if (!rid || seen.has(rid)) continue;
      seen.add(rid);
      const r = recipeById.get(rid);
      if (r) { out.push(r); walk(r.items); }
    }
  };
  walk(items);
  return out;
}

/** AIの答え（100gあたり）を確かめる。数でない・ありえない値（脂質120g・熱量1000kcal超）なら null */
export function cleanWebNutrition(a: Partial<Record<NutrientKey, unknown>> | null | undefined): Record<NutrientKey, number> | null {
  if (!a) return null;
  const out = {} as Record<NutrientKey, number>;
  for (const k of LABEL_NUTRIENTS) {
    const v = Number(a[k]);
    if (!Number.isFinite(v) || v < 0) return null;
    out[k] = Math.round(v * 100) / 100;
  }
  // 100gの中に入りきらない・純粋な油（900kcal）より多い熱量はおかしい
  if (out.kcal > 950 || out.protein + out.fat + out.carbohydrate + out.salt > 102) return null;
  // 3つの成分（たんぱく質4・脂質9・炭水化物4kcal/g）から見て熱量が少なすぎるものは、欄の取り違えとみなす。
  // 多いほうは見ない（ラム酒・ブランデーはアルコールの熱量があり、3つの成分はほぼ0）
  const est = out.protein * 4 + out.fat * 9 + out.carbohydrate * 4;
  if (out.kcal < est - Math.max(60, est * 0.35)) return null;
  return out;
}
