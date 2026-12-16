import { describe, expect, it } from "vitest";
import { parsePopPrice, popPaperOf, popPriceText, popPriceYen, sanitizePop } from "./pop";

describe("店頭のポップ", () => {
  it("説明と英語の品名をそろえる（空なら残さない）", () => {
    expect(sanitizePop({ nameEn: "  Baked Tart\n", description: "あまい\r\nタルト\n\n\n\nです" })).toEqual({ nameEn: "Baked Tart", description: "あまい\nタルト\n\nです" });
    expect(sanitizePop({ nameEn: " ", description: "" })).toBeUndefined();
    expect(sanitizePop(null)).toBeUndefined();
    expect(sanitizePop({ description: "あ".repeat(500) })!.description!.length).toBe(200);
  });
  it("値段は税抜の売価を税込に直す（レシピの税率→お店の既定→8%）", () => {
    expect(popPriceYen({ sellingPrice: 463 })).toBe(500);
    expect(popPriceYen({ sellingPrice: 400, sellingTaxRate: 0.1 }, { sellTaxRate: 0.08 })).toBe(440);
    expect(popPriceYen({ sellingPrice: 400 }, { sellTaxRate: 0.1 })).toBe(440);
    expect(popPriceYen({ sellingPrice: null })).toBeNull();
  });
  it("値段の書き方", () => {
    expect(popPriceText(500, "yen")).toBe("500yen");
    expect(popPriceText(1200, "en")).toBe("1,200円");
    expect(popPriceText(1200, "sign")).toBe("¥1,200");
    expect(popPriceText(null, "yen")).toBe("");
    expect(parsePopPrice("¥1,200")).toBe(1200);
    expect(parsePopPrice("５００円")).toBe(500);
    expect(parsePopPrice("")).toBeNull();
  });
  it("用紙：名刺サイズが基本、自由な大きさも読む", () => {
    expect(popPaperOf(null)).toMatchObject({ w: 91, h: 55, sheet: { cols: 2, rows: 5 } });
    expect(popPaperOf("custom:100x70")).toMatchObject({ w: 100, h: 70 });
    // 名刺10面が A4 に収まる
    const p = popPaperOf("card-a4");
    expect(p.sheet!.left * 2 + p.w * p.sheet!.cols).toBeCloseTo(210);
    expect(p.sheet!.top + p.h * p.sheet!.rows).toBeLessThanOrEqual(296);
  });
});
