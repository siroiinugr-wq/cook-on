// デモの自家製材料の入れ直し（2026-12-19 検証の再現）：仕入れ値・仕込みを直す・新しく結ぶと、本番と同じく値段と成分が入れ直される
import { describe, expect, it } from "vitest";
import { demoGet, demoSet } from "./demo";
import { demoCall } from "./demoFunctions";
import { recipeNutrition } from "@shared/nutrition";
import type { Ingredient, Recipe } from "@shared/types";

const O = "organizations/demo";
const ing = (id: string) => ({ ...(demoGet(`${O}/ingredients/${id}`) as unknown as Ingredient), id });
const recipe = (id: string) => demoGet(`${O}/recipes/${id}`) as unknown as Recipe;
const nutOf = (i: Ingredient) => i.nutrition ?? null;
const base = { category: "", subcategory: "", tags: [], steps: [], yield: { pieces: 1 }, sellingPrice: null, targetCostRate: null, packaging: [], photos: [] };

describe("デモの自家製材料", () => {
  it("仕入れ値・仕込みを直す・新しく結ぶと、親の値段と成分が入れ直される", async () => {
    const full = { kcal: 350, protein: 10, fat: 2, carbohydrate: 73, salt: 0 };
    await demoSet(`${O}/ingredients/t_flour`, { name: "検証粉", purchasePrice: 1000, purchaseQty: 1, purchaseUnit: "kg", priceTax: 0, allergens: ["wheat"], allergensConfirmed: true, globalRef: null, nutrition: full }, false);
    const dough = await demoCall<{ recipeId: string }>("saveRecipe", { recipe: { ...base, name: "検証生地", items: [{ name: "検証粉", qty: 100, unit: "g", ingredientId: "t_flour" }] } });
    // 材料にする（画面の UseAsIngredient と同じく、結び先だけ書く）
    await demoSet(`${O}/ingredients/t_dough`, { name: "検証生地", purchasePrice: null, purchaseQty: 1, purchaseUnit: "g", allergens: [], globalRef: null, madeFrom: dough.recipeId }, false);
    expect(ing("t_dough").purchasePrice).toBe(100);
    expect(ing("t_dough").nutrition?.kcal).toBe(350);
    const parent = await demoCall<{ recipeId: string }>("saveRecipe", { recipe: { ...base, name: "検証親", items: [{ name: "検証生地", qty: 50, unit: "g", ingredientId: "t_dough" }] } });
    expect(recipe(parent.recipeId).costCache?.total).toBeCloseTo(50);

    // 粉を 2,000円/kg に → 生地100gで200円、親50gで100円
    await demoSet(`${O}/ingredients/t_flour`, { purchasePrice: 2000 }, true);
    expect(ing("t_dough").purchasePrice).toBe(200);
    expect(recipe(parent.recipeId).costCache?.total).toBeCloseTo(100);
    const byId = new Map([["t_dough", ing("t_dough")]]);
    expect(recipeNutrition(recipe(parent.recipeId).items, byId, nutOf, { pieces: 1 }).perPiece?.kcal).toBeCloseTo(175);

    // 仕込みを 200g に → 生地は 200g で 400円（1gあたりは同じ）、親50gは100円のまま
    await demoCall("saveRecipe", { recipeId: dough.recipeId, recipe: { ...base, name: "検証生地", items: [{ name: "検証粉", qty: 200, unit: "g", ingredientId: "t_flour" }] } });
    expect(ing("t_dough").purchasePrice).toBe(400);
    expect(ing("t_dough").purchaseQty).toBe(200);
    expect(recipe(parent.recipeId).costCache?.total).toBeCloseTo(100);
  });
});
