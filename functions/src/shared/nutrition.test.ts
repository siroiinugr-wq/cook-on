import { describe, expect, it } from "vitest";
import { cleanWebNutrition, nutritionLabelText, nutritionLeaves, recipeNutrition, subRecipes } from "./nutrition";
import type { Ingredient, RecipeItem } from "./types";

const ing = (id: string, n?: Record<string, number>) => ({ id, name: id, nutrition: n } as unknown as Ingredient);
const item = (id: string, qty: number) => ({ name: id, qty, unit: "g", ingredientId: id } as unknown as RecipeItem);

describe("recipeNutrition", () => {
  const byId = new Map([
    ["粉", ing("粉", { kcal: 350, protein: 8, fat: 1.5, carbohydrate: 75, salt: 0 })],
    ["バター", ing("バター", { kcal: 700, protein: 0.5, fat: 80, carbohydrate: 0.2, salt: 1.9 })],
    ["謎", ing("謎")],
  ]);
  const nutOf = (i: Ingredient) => i.nutrition;

  it("合計を個数で割る。成分の無い材料は名前を返す", () => {
    const r = recipeNutrition([item("粉", 100), item("バター", 100), item("謎", 10)], byId, nutOf, { pieces: 10 });
    expect(r.perPiece?.kcal).toBeCloseTo(105);
    expect(r.gramsPerPiece).toBeCloseTo(21);
    expect(r.missing).toEqual(["謎"]);
    expect(nutritionLabelText(r)).toBeNull();
    const all = recipeNutrition([item("粉", 100), item("バター", 100), item("謎", 10)].slice(0, 2), byId, nutOf, { pieces: 10 });
    expect(nutritionLabelText(all, "piece")).toBe("1個（20g）当たり　熱量 105kcal、たんぱく質 0.9g、脂質 8.2g、炭水化物 7.5g、食塩相当量 0.19g（推定値）");
  });

  it("1個の重さが入っていれば、100gあたりは焼き上がりの重さで出す", () => {
    const r = recipeNutrition([item("粉", 100), item("バター", 100)], byId, nutOf, { pieces: 10, gramsPerPiece: 15 });
    expect(r.per100?.kcal).toBeCloseTo(700);
    expect(nutritionLabelText(r)).toMatch(/^100g当たり　熱量 700kcal、/);
    expect(nutritionLabelText(r, "piece")).toMatch(/^1個（15g）当たり　熱量 105kcal、/);
  });

  it("どれも分からなければ null", () => {
    expect(recipeNutrition([item("謎", 10)], byId, nutOf, { pieces: 1 }).perPiece).toBeNull();
  });
});

describe("自家製の材料（カスタードなど）の成分", () => {
  const n = { kcal: 100, protein: 5, fat: 5, carbohydrate: 8, salt: 0.1 };
  const custard = { id: "カスタード", name: "カスタード", madeFrom: "r_custard", nutrition: n, nutritionMissing: 0 } as unknown as Ingredient;
  const nutOf = (i: Ingredient) => i.nutrition;

  it("中身がそろっていれば、自家製の材料の成分（100gあたり）でラベルに出る", () => {
    const r = recipeNutrition([item("カスタード", 200)], new Map([["カスタード", custard]]), nutOf, { pieces: 2 });
    expect(r.perPiece?.kcal).toBeCloseTo(100);
    expect(nutritionLabelText(r)).not.toBeNull();
  });

  it("中身に成分の分からない行が残っていれば、目安は出すがラベルには出さない（以前は少ない値が刷られた）", () => {
    const part = { ...custard, nutritionMissing: 1 } as Ingredient;
    const r = recipeNutrition([item("カスタード", 200)], new Map([["カスタード", part]]), nutOf, { pieces: 2 });
    expect(r.perPiece?.kcal).toBeCloseTo(100);
    expect(r.missingIngs).toEqual([{ id: "カスタード", name: "カスタード", recipeId: "r_custard" }]);
    expect(nutritionLabelText(r)).toBeNull();
  });

  it("AIがネットで調べた成分の材料は aiNames に出る", () => {
    const ai = { ...ing("チョコ", n), nutritionSource: "ai" } as Ingredient;
    expect(recipeNutrition([item("チョコ", 10)], new Map([["チョコ", ai]]), nutOf, {}).aiNames).toEqual(["チョコ"]);
  });
});

describe("nutritionLeaves", () => {
  it("自家製の材料の中身（入れ子も）までたどって、成分の分からない仕入れる材料を集める", () => {
    const byId = new Map<string, Ingredient>([
      ["タルト", { id: "タルト", name: "タルト", madeFrom: "r1" } as unknown as Ingredient],
      ["カスタード", { id: "カスタード", name: "カスタード", madeFrom: "r2" } as unknown as Ingredient],
      ["卵黄", ing("卵黄")],
      ["粉", ing("粉", { kcal: 350, protein: 8, fat: 1.5, carbohydrate: 75, salt: 0 })],
      ["バニラ", ing("バニラ")],
    ]);
    const recipes = new Map([
      ["r1", { items: [item("カスタード", 100), item("粉", 50)] }],
      ["r2", { items: [item("卵黄", 40), item("バニラ", 1), item("タルト", 1)] }], // ぐるぐる回る結び方でも止まる
    ]);
    expect(nutritionLeaves([item("タルト", 100), item("バニラ", 1)], byId, recipes, (i) => i.nutrition).map((x) => x.id)).toEqual(["卵黄", "バニラ"]);
    expect(subRecipes([item("タルト", 100)], byId, recipes).length).toBe(2);
  });
});

describe("cleanWebNutrition", () => {
  it("そろった値だけ通す。ありえない値・欄の取り違えは捨てる", () => {
    expect(cleanWebNutrition({ kcal: 558, protein: 6.9, fat: 34.1, carbohydrate: 55.8, salt: 0.2 })).not.toBeNull();
    expect(cleanWebNutrition({ kcal: 237, protein: 0, fat: 0, carbohydrate: 0.1, salt: 0 })).not.toBeNull(); // ラム酒
    expect(cleanWebNutrition({ kcal: 558, protein: 6.9, fat: 34.1, carbohydrate: 55.8 })).toBeNull();
    expect(cleanWebNutrition({ kcal: 50, protein: 6.9, fat: 34.1, carbohydrate: 55.8, salt: 0.2 })).toBeNull();
    expect(cleanWebNutrition({ kcal: 1200, protein: 0, fat: 100, carbohydrate: 0, salt: 0 })).toBeNull();
  });
});
