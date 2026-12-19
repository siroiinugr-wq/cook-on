import { describe, expect, it } from "vitest";
import { nutritionBlocked, nutritionOmitted } from "./labelBuild";
import type { LabelInfo } from "@shared/label";

const info = (nutrition: boolean) => ({ productName: "焼菓子", nutrition } as LabelInfo);

describe("栄養成分表示がそろわないときの印刷（2026-12-19 MASA 質問2）", () => {
  it("入れる設定でそろっていなければ止める", () => {
    expect(nutritionBlocked(info(true), null)).toBe(true);
    expect(nutritionBlocked(info(true), "栄養成分表示…")).toBe(false);
  });
  it("入れない設定なら止めず、注意だけ出す", () => {
    expect(nutritionBlocked(info(false), null)).toBe(false);
    expect(nutritionOmitted(info(false))).toBe(true);
    expect(nutritionOmitted(info(true))).toBe(false);
  });
});
