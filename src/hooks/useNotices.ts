// お知らせ（未入力のあるレシピ・値上がり）を読む。やることの画面と下の入口のバッジが同じものを使う。
// 未入力の判定は lib/recipeNotices.ts、解除の印は organizations/{orgId}/noticeDismiss/{recipeId}（お店で1つ。誰が解除してもみんなから消える）
import { useMemo } from "react";
import type { Ingredient, Recipe } from "@shared/types";
import { useOrgCtx } from "../contexts/OrgContext";
import { useCol } from "./useData";
import { recipeNotices } from "../lib/recipeNotices";
import { patchDoc, removeDoc, saveDoc } from "../lib/store";

export interface CostAlert { id: string; recipeId: string; recipeName: string; ingredientName: string; oldRate: number | null; newRate: number; target: number }

export function useNotices(ings: Ingredient[]) {
  const { orgId, recipesPath, seeMoney } = useOrgCtx();
  const recipes = useCol<Recipe>(recipesPath, { where: [["archived", "==", false]] });
  const dis = useCol<{ kinds?: string[] }>(`organizations/${orgId}/noticeDismiss`);
  const alerts = useCol<Omit<CostAlert, "id">>(seeMoney ? `organizations/${orgId}/alerts` : null, { where: [["read", "==", false]] });

  return useMemo(() => {
    const homemadeIds = new Set(ings.flatMap((i) => (i.madeFrom ? [i.madeFrom] : [])));
    const dismissed = new Map(dis.list.map((d) => [d.id, d.kinds ?? []]));
    const all = recipeNotices(recipes.list, dismissed, { money: seeMoney, homemadeIds })
      .sort((a, b) => a.recipe.name.localeCompare(b.recipe.name, "ja"));
    const open = all.filter((n) => n.open.length);
    return {
      all, open, dismissed, alerts: alerts.list as CostAlert[],
      /** お知らせの数（未入力のあるレシピ＋値上がり） */
      count: open.length + alerts.list.length,
      loading: recipes.loading || dis.loading,
    };
  }, [recipes.list, recipes.loading, dis.list, dis.loading, alerts.list, ings, seeMoney]);
}

/** 解除の印を書く（kinds が空なら印ごと消す） */
export async function writeDismiss(orgId: string, recipeId: string, kinds: string[], uid: string) {
  const path = `organizations/${orgId}/noticeDismiss/${recipeId}`;
  if (!kinds.length) return removeDoc(path).catch(() => undefined);
  return saveDoc(path, { kinds, by: uid }, { merge: false });
}

/** 値上がりのお知らせを確認済みにする */
export function readAlert(orgId: string, id: string) {
  return patchDoc(`organizations/${orgId}/alerts/${id}`, { read: true });
}
