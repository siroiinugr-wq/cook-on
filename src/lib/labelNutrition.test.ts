import { describe, expect, it } from "vitest";
import { allergenDrift, allergenDriftText, nutritionBlocked, nutritionOmitted } from "./labelBuild";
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

describe("手で直した原材料名のアレルゲンが古いラベル（2026-12-24 MASA）", () => {
  const base = "小麦粉、砂糖、卵、（一部に小麦・卵を含む）";
  const nut = "小麦粉、砂糖、卵、くるみ、（一部に小麦・卵・くるみを含む）";
  const l = (ingredientsText: string, ingredientsBase = base) => ({ ingredientsText, ingredientsBase } as LabelInfo);

  it("アレルゲンが増えたのに文に無ければ止める", () => {
    const d = allergenDrift(l("薄力粉（国産）、砂糖、卵、（一部に小麦・卵を含む）"), nut);
    expect(d).toEqual({ add: ["くるみ"], drop: [] });
    expect(allergenDriftText(d!)).toBe("くるみが増えた");
  });
  it("原材料にだけ書き足して「一部に…を含む」に無いときも止める", () => {
    expect(allergenDrift(l("薄力粉、卵、くるみ、（一部に小麦・卵を含む）"), nut)?.add).toEqual(["くるみ"]);
  });
  it("無くなったアレルゲンが文に残っていれば止める", () => {
    expect(allergenDrift(l("薄力粉、砂糖、卵、（一部に小麦・卵を含む）"), "小麦粉、砂糖、（一部に小麦を含む）")).toEqual({ add: [], drop: ["卵"] });
  });
  it("アレルゲンが同じなら（順番や砂糖が変わっただけなら）止めない", () => {
    expect(allergenDrift(l("薄力粉、卵、（一部に小麦・卵を含む）"), "砂糖、小麦粉、卵、（一部に小麦・卵を含む）")).toBeNull();
  });
  it("文を直し終わっている・確かめた・手で直していないなら止めない", () => {
    expect(allergenDrift(l("薄力粉、卵、くるみ、（一部に小麦・卵・くるみを含む）"), nut)).toBeNull();
    expect(allergenDrift(l("薄力粉（小麦を含む）、卵、くるみ"), nut)).toBeNull();
    expect(allergenDrift(l("薄力粉、卵", nut), nut)).toBeNull();
    expect(allergenDrift({} as LabelInfo, nut)).toBeNull();
  });
});
