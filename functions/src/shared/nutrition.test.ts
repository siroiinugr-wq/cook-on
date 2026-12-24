import { describe, expect, it } from "vitest";
import { cleanWebNutrition, ingredientNutritionGap, missingNutrients, nutritionGapText, nutritionLabelText, nutritionLeaves, recipeNutrition, subRecipes } from "./nutrition";
import { madeFromNutrition } from "./madeFrom";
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
    expect(r.missingIngs).toEqual([{ id: "カスタード", name: "カスタード", recipeId: "r_custard", item: "カスタード", reason: "inner" }]);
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

describe("一部だけ入れた成分（2026-12-19：熱量だけで0gのラベルが出た）", () => {
  const full = { kcal: 350, protein: 10, fat: 2, carbohydrate: 73, salt: 0 };
  const nutOf = (i: Ingredient) => i.nutrition;
  const one = (n?: Record<string, number>) => new Map([["粉", ing("粉", n)]]);

  it("空・熱量だけ・1項目欠け・明示した0", () => {
    expect(missingNutrients(undefined)).toHaveLength(5);
    expect(missingNutrients({ kcal: 350 })).toEqual(["protein", "fat", "carbohydrate", "salt"]);
    expect(missingNutrients({ ...full, salt: undefined as unknown as number })).toEqual(["salt"]);
    expect(missingNutrients({ ...full, fat: -1 })).toEqual(["fat"]);
    expect(missingNutrients({ ...full, fat: Number.NaN })).toEqual(["fat"]);
    expect(missingNutrients({ kcal: 0, protein: 0, fat: 0, carbohydrate: 0, salt: 0 })).toEqual([]);
  });

  it("全部空：計算できない", () => {
    const r = recipeNutrition([item("粉", 100)], one({}), nutOf, { pieces: 1 });
    expect(r.perPiece).toBeNull();
    expect(r.missingIngs[0]).toMatchObject({ id: "粉", reason: "none" });
    expect(nutritionLabelText(r)).toBeNull();
  });

  it("熱量だけ：熱量は目安に出すが、ほかの4つは「分からない」でラベルに出さない", () => {
    const r = recipeNutrition([item("粉", 100)], one({ kcal: 350 }), nutOf, { pieces: 1 });
    expect(r.perPiece?.kcal).toBeCloseTo(350);
    expect(r.unknownKeys).toEqual(["protein", "fat", "carbohydrate", "salt"]);
    expect(r.missingIngs[0]).toMatchObject({ id: "粉", reason: "part", lack: ["protein", "fat", "carbohydrate", "salt"] });
    expect(nutritionLabelText(r)).toBeNull();
    expect(nutritionGapText(r.missingIngs[0])).toBe("栄養 4項目未入力");
  });

  it("1項目だけ欠け：その項目の名前を出す", () => {
    const r = recipeNutrition([item("粉", 100)], one({ kcal: 350, protein: 10, fat: 2, carbohydrate: 73 }), nutOf, { pieces: 1 });
    expect(r.unknownKeys).toEqual(["salt"]);
    expect(nutritionLabelText(r)).toBeNull();
    expect(nutritionGapText(r.missingIngs[0])).toBe("食塩相当量 未入力");
  });

  it("明示した0はそろっている", () => {
    const r = recipeNutrition([item("粉", 100)], one(full), nutOf, { pieces: 1 });
    expect(r.missing).toEqual([]);
    expect(nutritionLabelText(r, "piece")).toContain("食塩相当量 0g");
  });

  it("そろった材料とそろっていない材料の混合：同じ材料は1回だけ数える", () => {
    const byId = new Map([["粉", ing("粉", full)], ["クリーム", ing("クリーム", { kcal: 400 })]]);
    const r = recipeNutrition([item("粉", 100), item("クリーム", 50), item("クリーム", 20)], byId, nutOf, { pieces: 1 });
    expect(r.missing).toEqual(["クリーム"]);
    expect(r.missingIngs).toHaveLength(1);
    expect(r.perPiece?.kcal).toBeCloseTo(350 + 280);
    expect(r.unknownKeys).toContain("protein");
    expect(nutritionLabelText(r)).toBeNull();
  });

  it("重さが分からない行は weight", () => {
    const byId = new Map([["卵", { ...ing("卵", full), purchaseUnit: "個" } as Ingredient]]);
    const r = recipeNutrition([{ name: "卵", qty: 2, unit: "個", ingredientId: "卵" } as RecipeItem], byId, nutOf, { pieces: 1 });
    expect(r.missingIngs[0]).toMatchObject({ reason: "weight" });
    expect(nutritionGapText(r.missingIngs[0])).toBe("重さ不明");
  });

  it("仕込み2段：中の粉が熱量だけなら、生地も外側のレシピもラベルに出ない", () => {
    const flour = ing("粉", { kcal: 350 });
    // サーバーが自家製の材料に入れる値（madeFromNutrition）を、同じ計算で作る
    const inner = madeFromNutrition({ items: [item("粉", 100)] }, new Map([["粉", flour]]), nutOf);
    expect(inner.missing).toBe(1);
    const dough = { id: "生地", name: "生地", madeFrom: "r_dough", nutrition: inner.nutrition, nutritionMissing: inner.missing } as unknown as Ingredient;
    const mid = madeFromNutrition({ items: [item("生地", 200)] }, new Map([["生地", dough]]), nutOf);
    expect(mid.missing).toBe(1);
    const cream = { id: "クリーム", name: "クリーム", madeFrom: "r_cream", nutrition: mid.nutrition, nutritionMissing: mid.missing } as unknown as Ingredient;
    const r = recipeNutrition([item("クリーム", 50)], new Map([["クリーム", cream]]), nutOf, { pieces: 1 });
    expect(nutritionLabelText(r)).toBeNull();
    expect(ingredientNutritionGap(cream, nutOf)).not.toBeNull();
    // 中の粉に5つそろえると、外側まで出る
    const fixed = madeFromNutrition({ items: [item("粉", 100)] }, new Map([["粉", ing("粉", full)]]), nutOf);
    const dough2 = { ...dough, nutrition: fixed.nutrition, nutritionMissing: fixed.missing } as Ingredient;
    const mid2 = madeFromNutrition({ items: [item("生地", 200)] }, new Map([["生地", dough2]]), nutOf);
    const cream2 = { ...cream, nutrition: mid2.nutrition, nutritionMissing: mid2.missing } as Ingredient;
    const r2 = recipeNutrition([item("クリーム", 50)], new Map([["クリーム", cream2]]), nutOf, { pieces: 1 });
    expect(r2.perPiece?.kcal).toBeCloseTo(175);
    expect(nutritionLabelText(r2)).not.toBeNull();
  });

  it("nutritionLeaves：熱量だけの材料もAIで調べる相手に入る", () => {
    const byId = new Map([["粉", ing("粉", { kcal: 350 })], ["砂糖", ing("砂糖", full)]]);
    expect(nutritionLeaves([item("粉", 1), item("砂糖", 1)], byId, new Map(), nutOf).map((x) => x.id)).toEqual(["粉"]);
  });
});
