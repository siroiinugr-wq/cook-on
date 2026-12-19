import { describe, expect, it } from "vitest";
import { demoGet, demoSet } from "./demo";

// 本番の setDoc と同じ足し方（2026-12-19 GPT 検証：栄養の食塩だけ消しても旧値 1.2 が残った）
describe("デモの保存は本番と同じ足し方", () => {
  const P = "organizations/demo/ingredients/t_merge";
  const full = { kcal: 360, protein: 6, fat: 0, carbs: 84, salt: 1.2 };
  it("merge は中のマップをキーごとに足す（消したキーが残る＝本番の不具合の再現）", async () => {
    await demoSet(P, { name: "米粉", nutrition: full }, false);
    const { salt: _s, ...noSalt } = full;
    await demoSet(P, { nutrition: noSalt }, true);
    expect((demoGet(P) as { nutrition: Record<string, number> }).nutrition.salt).toBe(1.2);
  });
  it("replace は渡した項目を丸ごと置き換え、ほかの項目は残す", async () => {
    await demoSet(P, { name: "米粉", purchasePrice: 1200, nutrition: full }, false);
    const { salt: _s, ...noSalt } = full;
    await demoSet(P, { nutrition: noSalt }, true, true, true);
    const d = demoGet(P) as { nutrition: Record<string, number>; purchasePrice: number };
    expect(d.nutrition).toEqual(noSalt);
    expect("salt" in d.nutrition).toBe(false);
    expect(d.purchasePrice).toBe(1200);
    // 0 → 空、別の項目を0に、を同時に
    const { protein: _p, ...rest } = { ...noSalt, salt: 0 };
    await demoSet(P, { nutrition: rest }, true, true, true);
    expect((demoGet(P) as { nutrition: Record<string, number> }).nutrition).toEqual({ kcal: 360, fat: 0, carbs: 84, salt: 0 });
  });
});
