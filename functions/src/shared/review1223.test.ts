// 2026-12-23 の見直しで直したこと
import { describe, expect, it } from "vitest";
import { ALLERGENS, isRequiredAllergen } from "./allergens";
import { guessAllergens, needsAllergenReview, newAllergenSuspect } from "./allergenGuess";
import { suggestPrice } from "./cost";
import { refPricePatch } from "./link";
import { suggestSell } from "./sellPrice";
import { mergedIngredientPatch } from "./tidy";
import type { GlobalIngredient, Ingredient } from "./types";

const ing = (p: Partial<Ingredient>): Ingredient => ({ id: "a", name: "材料", purchasePrice: null, purchaseQty: 1, purchaseUnit: "kg", allergens: [], globalRef: null, ...p }) as Ingredient;

describe("アレルゲン表示の改正（2026-04-01 施行）", () => {
  it("義務9品目・推奨20品目。カシューナッツは義務、ピスタチオは推奨", () => {
    expect(ALLERGENS.filter((a) => a.required).map((a) => a.id).sort()).toEqual(["buckwheat", "cashew", "crab", "egg", "milk", "peanut", "shrimp", "walnut", "wheat"]);
    expect(ALLERGENS.filter((a) => !a.required)).toHaveLength(20);
    expect(isRequiredAllergen("cashew")).toBe(true);
    expect(isRequiredAllergen("pistachio")).toBe(false);
  });
  it("名前からピスタチオを推定し、確認済みでも付いていなければもう一度見てもらう", () => {
    expect(guessAllergens("ピスタチオペースト")).toEqual(["pistachio"]);
    const p = { name: "ピスタチオペースト", allergens: [], allergensConfirmed: true };
    expect(newAllergenSuspect(p)).toBe(true);
    expect(needsAllergenReview(p)).toBe(true);
    expect(needsAllergenReview({ ...p, allergens: ["pistachio"] })).toBe(false);
    expect(needsAllergenReview({ ...p, name: "ピスタチオ香料" })).toBe(false);
    expect(needsAllergenReview({ ...p, madeFrom: "r1" })).toBe(false);
  });
});

describe("売価の逆算", () => {
  it("割り切れるときに、計算の誤差で10円上がらない", () => {
    expect(suggestPrice(42, 0.35)).toBe(120);
    expect(suggestSell(42, 0.35, "ex", 0.08)?.shown).toBe(120);
    expect(suggestPrice(42.1, 0.35)).toBe(130);
  });
});

describe("お店で作る材料に、市販の参考価格を入れない", () => {
  const g = { refPrice: { price: 540, qty: 1, unit: "kg" } } as unknown as GlobalIngredient;
  it("madeFrom の材料は空のまま", () => {
    expect(refPricePatch({ purchasePrice: null }, g).purchasePrice).toBe(500);
    expect(refPricePatch({ purchasePrice: null, madeFrom: "r1" }, g)).toEqual({});
  });
});

describe("表記ゆれの材料をまとめる", () => {
  it("参考価格の印も写す（お店の仕入れ値に見せない）", () => {
    const p = mergedIngredientPatch(ing({}), [ing({ id: "b", name: "b", purchasePrice: 500, priceSource: "ref", gramsPerPiece: 50 })]);
    expect(p).toMatchObject({ purchasePrice: 500, priceSource: "ref", gramsPerPiece: 50, aliases: ["b"] });
  });
  it("残す側が参考価格なら、お店の仕入れ値に入れ替える。1個の重さも値段と同じ材料のもの", () => {
    const p = mergedIngredientPatch(ing({ purchasePrice: 500, priceSource: "ref", gramsPerPiece: 60 }), [ing({ id: "b", purchasePrice: 80, purchaseUnit: "個", gramsPerPiece: 50 })]);
    expect(p).toMatchObject({ purchasePrice: 80, purchaseUnit: "個", priceSource: null, gramsPerPiece: 50 });
  });
  it("残す側のお店の仕入れ値・ラベルの名前は変えない", () => {
    const p = mergedIngredientPatch(ing({ purchasePrice: 300, labelName: "小麦粉" }), [ing({ id: "b", purchasePrice: 999, labelName: "粉" })]);
    expect(p.purchasePrice).toBeUndefined();
    expect(p.labelName).toBeUndefined();
  });
  it("自家製の結び付けが残る。お店の仕入れ値がある材料には付けない", () => {
    const made = ing({ id: "b", madeFrom: "r1", purchasePrice: 700, nutrition: { kcal: 400 } });
    const p = mergedIngredientPatch(ing({}), [made]);
    expect(p).toMatchObject({ madeFrom: "r1", purchasePrice: 700 });
    expect(p.nutrition).toBeUndefined();
    expect(mergedIngredientPatch(ing({ purchasePrice: 300 }), [made]).madeFrom).toBeUndefined();
  });
  it("足したアレルゲンがあれば、確かめ直してもらう", () => {
    const keep = ing({ allergens: ["milk"], allergensConfirmed: true });
    expect(mergedIngredientPatch(keep, [ing({ id: "b", allergens: ["egg"] })])).toMatchObject({ allergens: ["egg", "milk"], allergensConfirmed: false });
    expect(mergedIngredientPatch(keep, [ing({ id: "b", allergens: ["milk"] })]).allergensConfirmed).toBe(true);
  });
  it("Firestore に書けない undefined を入れない", () => {
    const p = mergedIngredientPatch(ing({}), [ing({ id: "b", purchasePrice: 1, nutrition: { kcal: 1 } })]);
    expect(Object.values(p)).not.toContain(undefined);
  });
});
