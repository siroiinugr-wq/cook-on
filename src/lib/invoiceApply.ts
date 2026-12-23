// 仕入れの明細（読み取った行）を、お店の材料に順番に反映する。画面は pages/InvoicePhotosPage.tsx。
// 1回の反映の中で作った・直した材料を手元で覚えながら進める。以前は押したときの一覧だけを見ていたので、
// 同じ材料の行が2つあると、同じ名前の材料が2つできる・別名が片方消える・古い日付の値段が残ることがあった（2026-12-23）
import { shopNameFor } from "@shared/mext";
import { suggestAllergens } from "@shared/allergenGuess";
import { invoicePatch, type InvoiceLine } from "@shared/invoice";
import type { GlobalIngredient, Ingredient } from "@shared/types";

/** 「新しく登録」を選んだ行の target */
export const NEW_TARGET = "__new__";

export interface ApplyDeps {
  save: (ingredientId: string, patch: Partial<Ingredient>) => Promise<unknown>;
  create: (d: Partial<Ingredient> & { name: string }) => Promise<string>;
  global: (id: string) => Promise<GlobalIngredient | null | undefined>;
}

/**
 * rows を日付の古い順に反映する（同じ材料なら新しい日付の値段が残る）。済んだ行を onDone で1つずつ知らせるので、
 * 途中で失敗しても、済んだ行だけを一覧から外せる（押し直しで二重に登録しない）
 */
export async function applyInvoiceRows<R extends InvoiceLine & { target: string }>(rows: R[], list: Ingredient[], deps: ApplyDeps, onDone: (row: R) => void): Promise<void> {
  const known = new Map(list.map((i) => [i.id, i]));
  /** この反映で、レシートの品名のまま新しく作った材料 */
  const madeByName = new Map<string, string>();
  const update = async (ing: Ingredient, r: R) => {
    const patch = invoicePatch(r, ing);
    await deps.save(ing.id, patch);
    known.set(ing.id, { ...ing, ...patch });
  };
  const add = async (d: Partial<Ingredient> & { name: string }) => {
    const id = await deps.create(d);
    known.set(id, { ...d, id } as Ingredient);
    return id;
  };

  for (const r of [...rows].sort((a, b) => (a.date || "").localeCompare(b.date || ""))) {
    if (r.target !== NEW_TARGET) {
      const ing = known.get(r.target);
      if (!ing) continue;
      await update(ing, r);
    } else if (r.global) {
      const ref = r.global.id;
      // 同じ共有の材料に結んだ材料がもうある（前の行で登録したなど）なら、その値段を直す
      const same = [...known.values()].find((i) => i.globalRef === ref);
      if (same) await update(same, r);
      else {
        // 共有の材料（成分表の成分・アレルゲン）に結んで登録。名前は共有の名前、レシートの表記は別名に覚える
        const g = await deps.global(ref);
        const name = shopNameFor(ref, g?.name ?? r.global.name, r.generic ?? "");
        await add({ name, globalRef: ref, allergens: suggestAllergens([], `${r.raw} ${name}`, g?.allergens ?? [], ref), ...invoicePatch(r, { name }) });
      }
    } else {
      const name = r.raw.slice(0, 60);
      const same = known.get(madeByName.get(name) ?? "");
      if (same) await update(same, r);
      else madeByName.set(name, await add({ name, allergens: suggestAllergens([], r.raw), ...invoicePatch(r, { name: r.raw }), aliases: [] }));
    }
    onDone(r);
  }
}
