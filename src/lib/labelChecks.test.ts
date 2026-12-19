import { describe, expect, it } from "vitest";
import { recipeLeafIssues, issuesOfIngredient } from "./labelChecks";
import type { Ingredient, RecipeItem } from "@shared/types";

const full = { kcal: 350, protein: 10, fat: 2, carbohydrate: 73, salt: 0 };
const ing = (id: string, p: Partial<Ingredient> = {}) => ({ id, name: id, purchasePrice: null, purchaseQty: 1, purchaseUnit: "g", allergens: [], allergensConfirmed: true, nutrition: full, ...p } as Ingredient);
const item = (id: string, qty = 100) => ({ name: id, qty, unit: "g", ingredientId: id } as RecipeItem);
const nutOf = (i: Ingredient) => i.nutrition;

describe("表示の確認：自家製の中までたどる（2026-12-19 再検証）", () => {
  it("仕込みの中の粉が未確認なら、親でも「クリーム → 粉」で出る（栄養はそろっている）", () => {
    const byId = new Map([
      ["粉", ing("粉", { allergensConfirmed: false })],
      ["クリーム", ing("クリーム", { madeFrom: "r_cream", allergensConfirmed: false })],
    ]);
    const recipes = new Map([["r_cream", { items: [item("粉")] }]]);
    const xs = recipeLeafIssues([item("クリーム", 50)], byId, recipes, nutOf);
    expect(xs).toEqual([{ id: "粉", name: "粉", via: ["クリーム"], allergen: true, nutrition: null }]);
  });

  it("2段の仕込み・同じ粉を2つの経路で使っても1件。確かめると消える", () => {
    const flour = ing("粉", { allergensConfirmed: false });
    const byId = new Map([
      ["粉", flour],
      ["生地", ing("生地", { madeFrom: "r_dough" })],
      ["クリーム", ing("クリーム", { madeFrom: "r_cream" })],
    ]);
    const recipes = new Map([["r_dough", { items: [item("粉")] }], ["r_cream", { items: [item("生地"), item("粉")] }]]);
    const xs = recipeLeafIssues([item("クリーム"), item("粉")], byId, recipes, nutOf);
    expect(xs).toHaveLength(1);
    expect(xs[0]).toMatchObject({ id: "粉", allergen: true, via: ["クリーム", "生地"] });
    byId.set("粉", { ...flour, allergensConfirmed: true });
    expect(recipeLeafIssues([item("クリーム"), item("粉")], byId, recipes, nutOf)).toEqual([]);
  });

  it("栄養だけ足りない中の材料も、どの項目かまで出る", () => {
    const byId = new Map([["粉", ing("粉", { nutrition: { kcal: 350, protein: 10, fat: 2, carbohydrate: 73 } })], ["クリーム", ing("クリーム", { madeFrom: "r" })]]);
    const xs = issuesOfIngredient(byId.get("クリーム")!, byId, new Map([["r", { items: [item("粉")] }]]), nutOf);
    expect(xs[0]).toMatchObject({ id: "粉", allergen: false, nutrition: { reason: "part", lack: ["salt"] } });
  });

  it("中身のレシピが読めない自家製の材料は、自分の印で見る", () => {
    const cream = ing("クリーム", { madeFrom: "r", allergensConfirmed: false });
    expect(issuesOfIngredient(cream, new Map([["クリーム", cream]]), new Map(), nutOf)).toMatchObject([{ id: "クリーム", allergen: true, via: [] }]);
  });

  it("ぐるぐる回る結び方でも止まる", () => {
    const byId = new Map([["A", ing("A", { madeFrom: "ra" })], ["B", ing("B", { madeFrom: "rb" })]]);
    const recipes = new Map([["ra", { items: [item("B")] }], ["rb", { items: [item("A")] }]]);
    expect(() => recipeLeafIssues([item("A")], byId, recipes, nutOf)).not.toThrow();
  });
});
