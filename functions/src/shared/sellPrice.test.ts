import { describe, expect, it } from "vitest";
import { cleanSellRate, sellFromInput, sellRateOf, sellSettingsOf, sellShown, sellTag, suggestSell } from "./sellPrice";

describe("売価の税込・税抜", () => {
  it("設定が無ければ税抜・8%", () => {
    expect(sellSettingsOf(undefined)).toEqual({ sellPriceMode: "ex", sellTaxRate: 0.08 });
    expect(sellSettingsOf({ sellPriceMode: "in", sellTaxRate: 0.1 })).toEqual({ sellPriceMode: "in", sellTaxRate: 0.1 });
    expect(sellSettingsOf({ sellPriceMode: "x", sellTaxRate: 0.05 })).toEqual({ sellPriceMode: "ex", sellTaxRate: 0.08 });
  });
  it("レシピの税率が先、無ければお店の既定", () => {
    const s = sellSettingsOf({ sellPriceMode: "in", sellTaxRate: 0.08 });
    expect(sellRateOf({}, s)).toBe(0.08);
    expect(sellRateOf({ sellingTaxRate: 0.1 }, s)).toBe(0.1);
    expect(cleanSellRate(0.05)).toBeNull();
  });
  it("税込で入れた値段は、税抜で保存しても同じ税込に戻る", () => {
    for (const rate of [0.08, 0.1]) {
      for (const n of [100, 280, 300, 333, 480, 1234, 5980]) {
        const ex = sellFromInput(n, "in", rate)!;
        expect(sellShown(ex, "in", rate)).toBe(n);
      }
    }
    expect(sellFromInput(324, "in", 0.08)).toBe(300);
    expect(sellFromInput(300, "ex", 0.08)).toBe(300);
    expect(sellFromInput(0, "in", 0.08)).toBeNull();
  });
  it("税抜のお店は四捨五入した税抜を出す", () => {
    expect(sellShown(277.78, "ex", 0.08)).toBe(278);
    expect(sellShown(null, "ex", 0.08)).toBeNull();
    expect(sellTag("ex", 0.1)).toBe("税抜");
    expect(sellTag("in", 0.1)).toBe("税込10%");
  });
  it("逆算は税込のお店なら税込をきりのよい数にする", () => {
    // 原価 90円・原価率30% → 税抜300円以上 → 税込8%は324円以上 → 330円
    expect(suggestSell(90, 0.3, "in", 0.08)).toEqual({ ex: 305.56, shown: 330 });
    expect(suggestSell(90, 0.3, "ex", 0.08)).toEqual({ ex: 300, shown: 300 });
    expect(suggestSell(0, 0.3, "ex", 0.08)).toBeNull();
  });
});
