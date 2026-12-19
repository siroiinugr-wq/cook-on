import { describe, expect, it } from "vitest";
import type { Ingredient, Recipe } from "@shared/types";
import { lacksNutrition, ms, recipesLackingNutrition, sortIngredients, sortRecipes } from "./listSort";

const r = (id: string, name: string, o: Partial<Recipe> = {}) => ({ id, name, items: [], yield: { pieces: 1 }, ...o }) as unknown as Recipe;
const ing = (id: string, name: string, o: Partial<Ingredient> = {}) => ({ id, name, purchasePrice: null, purchaseQty: 1, purchaseUnit: "kg", allergens: [], ...o }) as Ingredient;
const ts = (s: string) => ({ toMillis: () => Date.parse(s) });

describe("ms", () => {
  it("Firestore の時刻・文字列・空を数にする", () => {
    expect(ms(ts("2026-01-02"))).toBe(Date.parse("2026-01-02"));
    expect(ms("2026-01-02")).toBe(Date.parse("2026-01-02"));
    expect(ms(undefined)).toBe(0);
  });
});

describe("sortRecipes", () => {
  const list = [
    r("a", "いちごタルト", { createdAt: ts("2026-01-01"), updatedAt: ts("2026-03-01") }),
    r("b", "あんぱん", { createdAt: ts("2026-02-01"), updatedAt: ts("2026-02-01") }),
    r("c", "うぐいす餅", { updatedAt: ts("2026-01-15"), costCache: { rate: 0.4 } as Recipe["costCache"] }),
  ];
  it("新着順は作った日（無ければ更新日）の新しい順", () => {
    expect(sortRecipes(list, "new").map((x) => x.id)).toEqual(["b", "c", "a"]);
  });
  it("更新順・名前順・原価率の高い順", () => {
    expect(sortRecipes(list, "updated").map((x) => x.id)).toEqual(["a", "b", "c"]);
    expect(sortRecipes(list, "name").map((x) => x.id)).toEqual(["b", "a", "c"]);
    expect(sortRecipes(list, "rate")[0].id).toBe("c");
  });
  it("分類ごとは並びを変えない", () => {
    expect(sortRecipes(list, "group").map((x) => x.id)).toEqual(["a", "b", "c"]);
  });
});

describe("sortIngredients", () => {
  const list = [ing("x", "砂糖", { createdAt: ts("2026-05-01") }), ing("y", "バター"), ing("z", "薄力粉", { createdAt: ts("2026-06-01") })];
  it("新着順：作った日の無い古い材料は後ろ", () => {
    expect(sortIngredients(list, "new").map((x) => x.id)).toEqual(["z", "x", "y"]);
  });
  it("よく使う順", () => {
    expect(sortIngredients(list, "used", new Map([["y", 5], ["x", 1]])).map((x) => x.id)).toEqual(["y", "x", "z"]);
  });
});

describe("栄養成分が足りない", () => {
  const flour = ing("f", "薄力粉", { purchaseUnit: "g" });
  const choco = ing("c", "チョコ");
  const byId = new Map([[flour.id, flour], [choco.id, choco]]);
  const nutOf = (i: Ingredient) => (i.id === "f" ? { kcal: 349, protein: 8.3, fat: 1.5, carbohydrate: 75.8, salt: 0 } : null);
  it("材料：成分が無い・熱量が無いもの", () => {
    expect(lacksNutrition(flour, nutOf)).toBe(false);
    expect(lacksNutrition(choco, nutOf)).toBe(true);
  });
  it("材料：熱量だけ・1項目だけ空も「足りない」（明示した0はそろっている）", () => {
    expect(lacksNutrition(flour, () => ({ kcal: 350 }))).toBe(true);
    expect(lacksNutrition(flour, () => ({ kcal: 350, protein: 10, fat: 2, carbohydrate: 73 }))).toBe(true);
    expect(lacksNutrition(flour, () => ({ kcal: 0, protein: 0, fat: 0, carbohydrate: 0, salt: 0 }))).toBe(false);
  });
  it("材料：自家製で中身に欠けがあれば「足りない」", () => {
    const made = { ...flour, madeFrom: "r1", nutritionMissing: 1 } as Ingredient;
    expect(lacksNutrition(made, nutOf)).toBe(true);
  });
  it("レシピ：成分の分からない行の数", () => {
    const ok = r("ok", "クッキー", { items: [{ name: "薄力粉", qty: 100, unit: "g", ingredientId: "f" }] as Recipe["items"] });
    const ng = r("ng", "ガトー", { items: [{ name: "薄力粉", qty: 100, unit: "g", ingredientId: "f" }, { name: "チョコ", qty: 50, unit: "g", ingredientId: "c" }, { name: "塩", qty: 0, unit: "適量" }] as Recipe["items"] });
    const m = recipesLackingNutrition([ok, ng], byId, nutOf);
    expect(m.has("ok")).toBe(false);
    expect(m.get("ng")).toBe(1);
  });
});
