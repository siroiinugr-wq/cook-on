import { describe, expect, it } from "vitest";
import type { InvoiceLine } from "@shared/invoice";
import type { GlobalIngredient, Ingredient } from "@shared/types";
import { applyInvoiceRows, NEW_TARGET } from "./invoiceApply";

type Row = InvoiceLine & { target: string };
const row = (p: Partial<Row>): Row => ({ raw: "ﾊｸﾘｷｺ", price: 540, qty: 1, unit: "kg", tax: 0.08, supplier: "", date: "2026-12-01", ingredientId: null, confidence: 1, target: "i1", ...p }) as Row;

function shop(list: Partial<Ingredient>[], failAt = -1) {
  const db = new Map(list.map((i) => [i.id!, { ...i } as Ingredient]));
  let writes = 0;
  const count = () => { if (writes++ === failAt) throw new Error("電波が切れた"); };
  return {
    db,
    deps: {
      save: async (id: string, p: Partial<Ingredient>) => { count(); db.set(id, { ...db.get(id)!, ...p }); },
      create: async (d: Partial<Ingredient> & { name: string }) => { count(); const id = `new${db.size}`; db.set(id, { ...d, id } as Ingredient); return id; },
      global: async () => ({ name: "薄力粉", allergens: ["wheat"] }) as unknown as GlobalIngredient,
    },
  };
}

describe("仕入れ明細の反映", () => {
  it("同じ材料の行が2つ：新しい日付の値段が残り、別名は両方覚える", async () => {
    const s = shop([{ id: "i1", name: "薄力粉" }]);
    await applyInvoiceRows([row({ price: 1080, date: "2026-12-20", raw: "A" }), row({ price: 540, date: "2026-12-01", raw: "B" })], [...s.db.values()], s.deps, () => undefined);
    expect(s.db.get("i1")).toMatchObject({ purchasePrice: 1000, aliases: ["B", "A"] });
  });
  it("新しく登録する同じ材料は1つだけ作る（共有の材料・レシートの品名）", async () => {
    const s = shop([]);
    const global = { id: "g1", name: "薄力粉", confidence: 1 };
    await applyInvoiceRows([row({ target: NEW_TARGET, global }), row({ target: NEW_TARGET, global, raw: "薄力粉1kg" }), row({ target: NEW_TARGET, raw: "型紙" }), row({ target: NEW_TARGET, raw: "型紙" })], [], s.deps, () => undefined);
    expect([...s.db.values()].map((i) => i.name)).toHaveLength(2);
  });
  it("途中で失敗したら、済んだ行だけを知らせる", async () => {
    const s = shop([{ id: "i1", name: "a" }, { id: "i2", name: "b" }], 1);
    const done: string[] = [];
    await expect(applyInvoiceRows([row({}), row({ target: "i2" })], [...s.db.values()], s.deps, (r) => done.push(r.target))).rejects.toThrow("電波が切れた");
    expect(done).toEqual(["i1"]);
  });
});
