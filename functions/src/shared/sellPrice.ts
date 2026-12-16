// 売価を「税抜で入れて見せる」か「税込で入れて見せる」か（お店の設定。2026-12-16 MASA）
// 保存する売価（Recipe.sellingPrice）はいつも税抜。原価率・利益も税抜で計算する。
// 税込のお店は、入れた税込の値段を税率で割って税抜にして保存し、見せるときに税込へ戻す（仕入れ値の priceTax と同じ考え方）。
// 税率はお店の既定（持ち帰り8%か店内10%）と、レシピごとの上書き（店内で出すドリンクは10% など）。

import { fromExTax, toExTax, TAX_RATES } from "./cost";

export type SellMode = "ex" | "in";
/** 売価に使う税率（持ち帰り＝軽減税率8%、店内飲食＝10%） */
export const SELL_TAX_RATES = [TAX_RATES.takeout, TAX_RATES.eatIn] as const;
export type SellTaxRate = (typeof SELL_TAX_RATES)[number];

export interface SellSettings {
  /** 売価を税抜で入れて見せるか（ex）、税込で入れて見せるか（in）。既定は税抜 */
  sellPriceMode: SellMode;
  /** お店の主な税率（既定は持ち帰りの8%） */
  sellTaxRate: SellTaxRate;
}

export const DEFAULT_SELL: SellSettings = { sellPriceMode: "ex", sellTaxRate: TAX_RATES.takeout };

/** 0.08・0.1 だけを通す（ほかは null＝お店の既定） */
export function cleanSellRate(v: unknown): SellTaxRate | null {
  return v === 0.08 || v === 0.1 ? v : null;
}

/** 店舗の設定を読み取る（無い・おかしい値は既定） */
export function sellSettingsOf(s: { sellPriceMode?: unknown; sellTaxRate?: unknown } | null | undefined): SellSettings {
  return {
    sellPriceMode: s?.sellPriceMode === "in" ? "in" : "ex",
    sellTaxRate: cleanSellRate(s?.sellTaxRate) ?? DEFAULT_SELL.sellTaxRate,
  };
}

/** このレシピの税率（レシピで決めていればそちら、無ければお店の既定） */
export function sellRateOf(recipe: { sellingTaxRate?: number | null }, s: SellSettings): SellTaxRate {
  return cleanSellRate(recipe.sellingTaxRate) ?? s.sellTaxRate;
}

/** 税率の呼び方 */
export function rateName(rate: number): string {
  return rate === TAX_RATES.eatIn ? "店内10%" : "持ち帰り8%";
}

/** 税抜の売価 → 画面に出す値（税込のお店は税込。どちらも1円単位に四捨五入） */
export function sellShown(exTax: number | null | undefined, mode: SellMode, rate: number): number | null {
  if (exTax === null || exTax === undefined || !Number.isFinite(exTax)) return null;
  return mode === "in" ? fromExTax(exTax, rate) : Math.round(exTax);
}

/** 画面で入れた値 → 保存する税抜の売価（税込のお店は税率で割る。小数2桁まで） */
export function sellFromInput(n: number | null, mode: SellMode, rate: number): number | null {
  if (n === null || !(n > 0)) return null;
  return mode === "in" ? toExTax(n, rate) : n;
}

/** 欄や表の見出しに付ける「（税抜）」「（税込8%）」 */
export function sellTag(mode: SellMode, rate: number): string {
  return mode === "in" ? `税込${Math.round(rate * 100)}%` : "税抜";
}

/**
 * 目標の原価率から売価を逆算する。roundTo 円単位で切り上げ（安く付けすぎないため）。
 * 税込のお店は「税込の値段」をきりのよい数にする（税込300円など）。返すのは { ex: 税抜, shown: 画面に出す値 }
 */
export function suggestSell(costPerPiece: number, targetRate: number, mode: SellMode, rate: number, roundTo = 10): { ex: number; shown: number } | null {
  if (!(targetRate > 0) || !(costPerPiece > 0)) return null;
  const exMin = costPerPiece / targetRate;
  if (mode === "in") {
    const shown = Math.ceil((exMin * (1 + rate)) / roundTo) * roundTo;
    return { ex: toExTax(shown, rate), shown };
  }
  const ex = Math.ceil(exMin / roundTo) * roundTo;
  return { ex, shown: ex };
}
