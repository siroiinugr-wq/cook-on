import { describe, expect, it } from "vitest";
import type { Recipe } from "@shared/types";
import { dismissKinds, recipeGaps, recipeNotices, restoreKinds } from "./recipeNotices";

const base = (p: Partial<Recipe>): Recipe => ({
  id: "r1", name: "クッキー", category: "焼菓子", tags: [], items: [{ ingredientId: "i1", name: "薄力粉", qty: 100, unit: "g" }],
  steps: [{ text: "混ぜる" }], yield: { pieces: 10 }, sellingPrice: 200, targetCostRate: null, packaging: [{ kind: "set", id: "s1", qty: 1 }],
  ingredientIds: ["i1"], allergens: [], costCache: null, version: 1, ...p,
} as unknown as Recipe);
const money = { money: true, homemadeIds: new Set<string>() };

describe("未入力のお知らせ", () => {
  it("全部入っていれば何も出さない", () => {
    expect(recipeGaps(base({}), money)).toEqual([]);
  });
  it("作り方・分類・売価・包装・結んでいない材料を見つける", () => {
    const r = base({ steps: [], category: "", sellingPrice: null, packaging: [], items: [{ ingredientId: null, name: "バター", qty: 50, unit: "g" }] });
    expect(recipeGaps(r, money)).toEqual(["steps", "category", "link", "sell", "pack"]);
  });
  it("値段の見えない人・試作・自家製の材料には売価と包装を聞かない", () => {
    const r = base({ sellingPrice: null, packaging: [] });
    expect(recipeGaps(r, { money: false, homemadeIds: new Set() })).toEqual([]);
    expect(recipeGaps({ ...r, trial: true }, money)).toEqual([]);
    expect(recipeGaps(r, { money: true, homemadeIds: new Set(["r1"]) })).toEqual([]);
    expect(recipeGaps({ ...r, category: "自家製材料" }, money)).toEqual([]);
  });
  it("解除した項目は出さず、戻せる。埋まった項目の印は捨てる", () => {
    const r = base({ steps: [], sellingPrice: null });
    const [n] = recipeNotices([r], new Map([["r1", ["sell", "category"]]]), money);
    expect(n.open).toEqual(["steps"]);
    expect(n.dismissed).toEqual(["sell"]);
    expect(dismissKinds(n, ["sell", "category"], null)).toEqual(["steps", "sell"]);
    expect(dismissKinds(n, [], "sell")).toEqual([]);
    expect(dismissKinds(n, [], "steps")).toEqual(["steps"]);
    expect(restoreKinds(n, ["sell", "category"], null)).toEqual([]);
  });
});
