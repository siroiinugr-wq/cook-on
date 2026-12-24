import { describe, expect, it } from "vitest";
import { categorySuspect, dropCategoryHits, guessAllergens, needsPackageCheck, suggestAllergens } from "./allergenGuess";
import { guessMextAllergens } from "./mext";
import { madeFromCandidates, madeFromChanged, madeFromNutrition, madeFromPatch, usesIngredient } from "./madeFrom";
import type { Ingredient, RecipeItem } from "./types";

describe("アレルゲンの推定（2026-11-03 の見直し）", () => {
  it("成分表の分類の見出しから付けない", () => {
    expect(guessMextAllergens("10319", "＜えび・かに類＞ （えび類） あまえび 生")).toEqual(["shrimp"]);
    expect(guessMextAllergens("10361", "＜いか・たこ類＞ （たこ類） まだこ ゆで")).toEqual([]);
    expect(guessMextAllergens("10335", "＜えび・かに類＞ （かに類） ずわいがに 生")).toEqual(["crab"]);
    expect(guessAllergens("あまえび ＜えび・かに類＞ （えび類） あまえび 生")).toEqual(["shrimp"]);
    expect(guessAllergens("ゆでだこ ＜いか・たこ類＞ （たこ類） まだこ ゆで")).toEqual([]);
  });
  it("誤って付いた分を外す（成分表に結んだ材料だけ）", () => {
    expect(dropCategoryHits(["shrimp", "crab"], ["あまえび"])).toEqual(["shrimp"]);
    expect(dropCategoryHits(["squid"], ["ゆでだこ"])).toEqual([]);
    expect(suggestAllergens([], "あまえび", ["shrimp", "crab"], "mext_10319")).toEqual(["shrimp"]);
    expect(suggestAllergens([], "シーフードミックス", ["shrimp", "squid"], "ugc_1")).toEqual(["shrimp", "squid"]);
    expect(categorySuspect({ name: "ゆでだこ", allergens: ["squid"], globalRef: "mext_10361" })).toBe(true);
    expect(categorySuspect({ name: "するめいか", allergens: ["squid"], globalRef: "mext_10345" })).toBe(false);
  });
  it("お店で作る生地・クリーム・ミックスナッツ", () => {
    expect(guessAllergens("タルト生地シュクレ")).toEqual(expect.arrayContaining(["wheat", "egg", "milk"]));
    expect(guessAllergens("クレームダマンド")).toEqual(expect.arrayContaining(["almond", "egg", "milk"]));
    expect(guessAllergens("クランブル")).toEqual(expect.arrayContaining(["wheat", "milk"]));
    expect(guessAllergens("ミックスナッツ")).toEqual(expect.arrayContaining(["almond", "cashew", "walnut"]));
  });
  it("既製品らしい名前は袋の裏で確かめてもらう", () => {
    expect(needsPackageCheck("シーザードレッシング")).toBe(true);
    expect(needsPackageCheck("エビチリの素")).toBe(true);
    expect(needsPackageCheck("薄力粉")).toBe(false);
  });
});

const ing = (id: string, p: Partial<Ingredient>): Ingredient => ({ id, name: id, purchasePrice: null, purchaseQty: 1, purchaseUnit: "kg", allergens: [], ...p });

describe("自家製の材料（レシピに結ぶ）", () => {
  const byId = new Map([
    ["flour", ing("flour", { purchasePrice: 300, purchaseQty: 1, purchaseUnit: "kg", allergens: ["wheat"], allergensConfirmed: true })],
    ["butter", ing("butter", { purchasePrice: 1500, purchaseQty: 1, purchaseUnit: "kg", allergens: ["milk"], allergensConfirmed: true })],
    ["egg", ing("egg", { purchasePrice: null, allergens: ["egg"] })],
  ]);
  it("値段は材料の合計、量は合計の重さ、アレルゲンは中身の分", () => {
    const p = madeFromPatch({ items: [
      { ingredientId: "flour", name: "薄力粉", qty: 200, unit: "g" },
      { ingredientId: "butter", name: "バター", qty: 100, unit: "g" },
    ] }, byId);
    expect(p).toMatchObject({ purchasePrice: 210, purchaseQty: 300, purchaseUnit: "g", allergens: expect.arrayContaining(["wheat", "milk"]), allergensConfirmed: true, missing: 0 });
  });
  it("値段の無い材料があれば値段は空、確かめていない材料があれば未確認", () => {
    const p = madeFromPatch({ items: [
      { ingredientId: "flour", name: "薄力粉", qty: 200, unit: "g" },
      { ingredientId: "egg", name: "卵", qty: 50, unit: "g" },
    ] }, byId);
    expect(p.purchasePrice).toBeNull();
    expect(p.allergensConfirmed).toBe(false);
    expect(madeFromChanged({ ...p }, p)).toBe(false);
    expect(madeFromChanged({ ...p, purchasePrice: 1 }, p)).toBe(true);
  });
  it("自分を使うレシピには結ばない（ぐるぐる回らない）", () => {
    const rec = new Map([["tart", ["dough", "flour"]], ["dough", ["flour"]]]);
    const made = new Map([["dough", "dough"]]);
    expect(usesIngredient("dough", "dough", new Map([["dough", ["dough"]]]), new Map())).toBe(true);
    expect(usesIngredient("dough", "x", rec, made)).toBe(false);
    expect(usesIngredient("tart", "flour", rec, made)).toBe(true);
  });
  it("同じ名前のレシピを候補にする", () => {
    const rs = [{ id: "1", name: "タルト生地（シュクレ）" }, { id: "2", name: "自家製クランブル" }, { id: "3", name: "いちごタルト" }];
    expect(madeFromCandidates({ name: "タルト生地" }, rs).map((r) => r.id)).toEqual(["1"]);
    expect(madeFromCandidates({ name: "クランブル" }, rs).map((r) => r.id)).toEqual(["2"]);
  });
});

describe("自家製の材料：成分と名前の一部", () => {
  it("中身の成分（100gあたり）を重さで割り合わせる", async () => {
    const { madeFromNutrition } = await import("./madeFrom");
    const ings = new Map<string, Ingredient>([
      ["a", { id: "a", name: "バター", purchasePrice: null, purchaseQty: 1, purchaseUnit: "g", allergens: [], globalRef: "g_a" }],
      ["b", { id: "b", name: "砂糖", purchasePrice: null, purchaseQty: 1, purchaseUnit: "g", allergens: [], globalRef: "g_b" }],
      ["c", { id: "c", name: "塩", purchasePrice: null, purchaseQty: 1, purchaseUnit: "g", allergens: [] }],
    ]);
    const nut: Record<string, Record<string, number>> = {
      g_a: { kcal: 700, protein: 0.6, fat: 80, carbohydrate: 0.2, salt: 0 }, g_b: { kcal: 400, protein: 0, fat: 0, carbohydrate: 100, salt: 0 },
    };
    const r = madeFromNutrition({ items: [
      { ingredientId: "a", name: "バター", qty: 100, unit: "g" },
      { ingredientId: "b", name: "砂糖", qty: 100, unit: "g" },
      { ingredientId: "c", name: "塩", qty: 0, unit: "適量" },
    ] }, ings, (i) => (i.globalRef ? nut[i.globalRef] : null));
    expect(r.missing).toBe(0);
    expect(r.nutrition).toEqual({ kcal: 550, protein: 0.3, fat: 40, carbohydrate: 50.1, salt: 0 });
    const r2 = madeFromNutrition({ items: [
      { ingredientId: "a", name: "バター", qty: 100, unit: "g" },
      { ingredientId: "c", name: "塩", qty: 100, unit: "g" },
    ] }, ings, (i) => (i.globalRef ? nut[i.globalRef] : null));
    expect(r2.missing).toBe(1);
    expect(r2.nutrition?.kcal).toBe(350);
  });
  it("熱量だけ・一部だけの材料は「欠け」に数える（ラベルに0gを刷らない。2026-12-19）", async () => {
    const { madeFromNutrition } = await import("./madeFrom");
    const ings = new Map<string, Ingredient>([
      ["p", { id: "p", name: "粉", purchasePrice: null, purchaseQty: 1, purchaseUnit: "g", allergens: [], nutrition: { kcal: 350 } }],
      ["z", { id: "z", name: "水", purchasePrice: null, purchaseQty: 1, purchaseUnit: "g", allergens: [], nutrition: { kcal: 0, protein: 0, fat: 0, carbohydrate: 0, salt: 0 } }],
    ]);
    const r = madeFromNutrition({ items: [{ ingredientId: "p", name: "粉", qty: 100, unit: "g" }, { ingredientId: "z", name: "水", qty: 100, unit: "g" }] }, ings, (i) => i.nutrition);
    expect(r.missing).toBe(1);
    expect(r.nutrition?.kcal).toBe(175);
    // 明示した 0 だけの材料（水）はそろっている
    const w = madeFromNutrition({ items: [{ ingredientId: "z", name: "水", qty: 100, unit: "g" }] }, ings, (i) => i.nutrition);
    expect(w.missing).toBe(0);
  });
  it("成分を渡したときだけ patch に入る", () => {
    const ings = new Map<string, Ingredient>();
    expect("nutrition" in madeFromPatch({ items: [] }, ings)).toBe(false);
    expect("nutrition" in madeFromPatch({ items: [] }, ings, () => null)).toBe(true);
  });
  it("名前の一部が同じレシピ", async () => {
    const { madeFromPartial } = await import("./madeFrom");
    const recipes = [{ id: "1", name: "クレームダマンド" }, { id: "2", name: "りんごのキャラメリゼ" }, { id: "3", name: "ガトーショコラ" }];
    expect(madeFromPartial({ name: "ダマンド" }, recipes).map((r) => r.id)).toEqual(["1"]);
    expect(madeFromPartial({ name: "キャラメリゼ" }, recipes).map((r) => r.id)).toEqual(["2"]);
    expect(madeFromPartial({ name: "ショコラ" }, recipes).map((r) => r.id)).toEqual(["3"]);
    expect(madeFromPartial({ name: "卵" }, recipes)).toEqual([]);
  });
});

describe("入れ子の自家製の材料の成分", () => {
  it("中身の自家製の材料に欠けがあれば、外側も欠けとして数える（値は目安として足す）", () => {
    const n = { kcal: 100, protein: 5, fat: 5, carbohydrate: 8, salt: 0.1 };
    const byId = new Map<string, Ingredient>([
      ["カスタード", { id: "カスタード", name: "カスタード", madeFrom: "r2", nutrition: n, nutritionMissing: 1 } as unknown as Ingredient],
    ]);
    const r = madeFromNutrition({ items: [{ name: "カスタード", qty: 100, unit: "g", ingredientId: "カスタード" } as RecipeItem] }, byId, (i) => i.nutrition);
    expect(r.missing).toBe(1);
    expect(r.nutrition?.kcal).toBe(100);
  });
});

import { withLiveMadeFrom } from "./madeFrom";
import { recipeNutrition, nutritionLabelText } from "./nutrition";

// 2026-12-19 GPT 本番再検証：米粉の食塩を 0→1.2 に直すと、親のラベルが 0→0.4→1.2 と途中の値を出し、その間も印刷できた
describe("自家製の材料の成分は今の中身から計算し直す（withLiveMadeFrom）", () => {
  const base = { kcal: 360, protein: 6, fat: 0, carbohydrate: 84 };
  const ing = (id: string, p: Partial<Ingredient>): Ingredient => ({ id, name: id, purchasePrice: null, purchaseQty: 1, purchaseUnit: "g", allergens: [], ...p } as Ingredient);
  const row = (ingredientId: string, qty: number): RecipeItem => ({ name: ingredientId, qty, unit: "g", ingredientId } as RecipeItem);
  // 米粉は新しい値（食塩1.2）、生地・菓子に保存してある成分はまだ古い値（食塩0）のまま
  const rice = ing("rice", { nutrition: { ...base, salt: 1.2 } });
  const dough = ing("dough", { madeFrom: "r_dough", nutrition: { ...base, salt: 0 }, nutritionMissing: 0 });
  const sweet = ing("sweet", { madeFrom: "r_sweet", nutrition: { ...base, salt: 0 }, nutritionMissing: 0 });
  const byId = new Map([rice, dough, sweet].map((i) => [i.id, i]));
  const recipes = new Map([
    ["r_dough", { items: [row("rice", 100)] }],
    ["r_sweet", { items: [row("dough", 50), row("rice", 25)] }],
  ]);
  const nutOf = (i: Ingredient) => i.nutrition ?? null;
  const y = { pieces: 1 };

  it("保存した値のままだと途中の値（0.4）が出る＝不具合の再現", () => {
    const n = recipeNutrition([row("dough", 50), row("rice", 25)], byId, nutOf, y);
    expect(n.per100?.salt).toBeCloseTo(0.4);
  });
  it("今の中身から計算すると、全段が同じ時点の材料で 1.2 になる（二段でも）", () => {
    const live = withLiveMadeFrom(byId, recipes, nutOf);
    expect(live.get("dough")?.nutrition?.salt).toBeCloseTo(1.2);
    expect(recipeNutrition([row("dough", 50), row("rice", 25)], live, nutOf, y).per100?.salt).toBeCloseTo(1.2);
    expect(recipeNutrition([row("sweet", 50)], live, nutOf, y).per100?.salt).toBeCloseTo(1.2);
    // 元の一覧は書き換えない
    expect(byId.get("dough")?.nutrition?.salt).toBe(0);
  });
  it("中身の材料の成分が欠けたら、保存した値が残っていても欠けとして扱い、ラベルに出さない", () => {
    const { salt: _s, ...noSalt } = { ...base, salt: 0 };
    const m = new Map(byId); m.set("rice", ing("rice", { nutrition: noSalt }));
    const live = withLiveMadeFrom(m, recipes, nutOf);
    const n = recipeNutrition([row("sweet", 50)], live, nutOf, y);
    expect(nutritionLabelText(n)).toBeNull();
  });
  it("中身のレシピが無い材料・輪になっている材料は保存した値のまま", () => {
    const loop = new Map([["r_dough", { items: [row("dough", 10), row("rice", 10)] }]]);
    const live = withLiveMadeFrom(byId, loop, nutOf);
    expect(live.get("dough")?.nutrition?.salt).toBe(0);
    expect(live.get("sweet")?.nutrition?.salt).toBe(0);
  });
});

describe("できあがりの重さ（焼く・煮詰めるで減った分、2026-12-24）", () => {
  const nut = { kcal: 100, protein: 1, fat: 2, carbohydrate: 20, salt: 0.5 };
  const apple = { id: "apple", name: "りんご", allergens: [], allergensConfirmed: true, purchasePrice: 500, purchaseQty: 1000, purchaseUnit: "g", nutrition: nut } as unknown as Ingredient;
  const m = new Map([["apple", apple]]);
  const items = [{ ingredientId: "apple", name: "りんご", qty: 1000, unit: "g" }] as RecipeItem[];
  const of = (i: Ingredient) => i.nutrition ?? null;

  it("自家製の材料：1000gを600gに煮詰めると、値段は同じで600g分、成分は濃くなる", () => {
    const p = madeFromPatch({ items, yield: { finishedGrams: 600 } }, m, of);
    expect([p.purchasePrice, p.purchaseQty]).toEqual([500, 600]);
    expect(p.nutrition?.kcal).toBeCloseTo(166.67);
  });
  it("入れていなければ今までどおり材料の合計", () => {
    const p = madeFromPatch({ items, yield: { finishedGrams: null } }, m, of);
    expect([p.purchaseQty, p.nutrition?.kcal]).toEqual([1000, 100]);
  });
  it("商品：100gあたりだけ変わり、1個あたりは変わらない", () => {
    const raw = recipeNutrition(items, m, of, { pieces: 10 });
    const baked = recipeNutrition(items, m, of, { pieces: 10, gramsPerPiece: 80 });
    expect(baked.perPiece?.kcal).toBeCloseTo(raw.perPiece!.kcal);
    expect([raw.per100?.kcal, baked.per100?.kcal]).toEqual([100, 125]);
    expect(recipeNutrition(items, m, of, { pieces: 10, finishedGrams: 800 }).per100?.kcal).toBeCloseTo(125);
  });
});
