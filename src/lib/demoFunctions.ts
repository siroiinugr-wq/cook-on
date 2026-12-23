// デモモードの「にせの Cloud Functions」。本番の関数と同じ名前・同じ引数・同じ返り値の形にしてある。
// レシピの保存と版、原価アラートは shared の同じ計算で本物どおりに動く。AIの部分だけ demoAi.ts の簡易版。
import { RECIPE_KEEP_ON_STAFF_SAVE } from "@shared/staffView";
import { CREDIT_COST, LABEL_NAME_BATCH, POP_DRAFT_BATCH, RECIPE_CATEGORY_BATCH, type CreditAction } from "@shared/credits";
import { sanitizePop } from "@shared/pop";
import { HOMEMADE_CATEGORY, HOMEMADE_HINT, madeFromChanged, madeFromPatch, usesIngredient } from "@shared/madeFrom";
import { DEFAULT_TARGET_RATE } from "@shared/cost";
import type { PackCtx } from "@shared/packaging";
import { deriveRecipe, sanitizeRecipe } from "@shared/recipe";
import type { CostCache, Ingredient, PackagingMaterial, PackagingSet } from "@shared/types";
import { judgeUgc } from "@shared/ugc";
import { demoGet, demoListDocs, demoWrite, onDemoWrite } from "./demo";
import { DEMO_ORG } from "./demoData";
import { demoAiCall } from "./demoAi";
import { demoTidyCall } from "./demoTidy";
import { demoLinkCall, demoShareCall } from "./demoShare";

type Data = Record<string, unknown>;
const O = `organizations/${DEMO_ORG}`;
const now = () => new Date().toISOString();
const rid = () => `demo${Math.random().toString(36).slice(2, 12)}`;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function demoIngredientMap(): Map<string, Ingredient> {
  return new Map(demoListDocs(`${O}/ingredients`).map((x) => [x.id, { ...(x.data as unknown as Ingredient), id: x.id }]));
}

export function demoPackaging(): PackCtx {
  return {
    matById: new Map(demoListDocs(`${O}/packaging`).map((x) => [x.id, { ...(x.data as unknown as PackagingMaterial), id: x.id }])),
    setById: new Map(demoListDocs(`${O}/packagingSets`).map((x) => [x.id, { ...(x.data as unknown as PackagingSet), id: x.id }])),
  };
}

/** 本番の writeRecipe と同じ：今の中身を versions に写してから版を上げる */
export function demoWriteRecipe(recipeId: string | null, raw: unknown, note = "", trialNew = false) {
  const sane = sanitizeRecipe(raw);
  if (typeof sane === "string") throw new Error(sane);
  const id = recipeId ?? rid();
  const path = `${O}/recipes/${id}`;
  const cur = demoGet(path);
  // スタッフ（?demoRole=editor）が保存したら、売価・目標原価率・包装は今のレシピから引き継ぐ（本番の recipes/save.ts と同じ）
  const input = demoStaff() ? { ...sane, ...Object.fromEntries(RECIPE_KEEP_ON_STAFF_SAVE.map((k) => [k, cur?.[k] ?? (k === "packaging" ? [] : null)])) } as typeof sane : sane;
  if (recipeId && !cur) throw new Error("レシピが見つかりません。");
  const prev = cur ? Number(cur.version ?? 1) : 0;
  if (cur) demoWrite(`${path}/versions/${prev}`, { ...cur, archivedAt: now() }, false);
  const keep = cur ? Object.fromEntries((["trial", "trialNote", "trialAt"] as const).filter((k) => cur[k] !== undefined).map((k) => [k, cur[k]])) : trialNew ? { trial: true } : {};
  demoWrite(path, {
    ...input, ...keep, ...deriveRecipe(input, demoIngredientMap(), demoPackaging()), version: prev + 1, archived: false,
    updatedAt: now(), updatedBy: "demo-user", ...(note ? { changeNote: note } : {}),
  });
  // 本番の writeRecipe と同じ：このレシピから作る自家製の材料に、値段・アレルゲン・成分を入れ直す
  demoSyncMadeFrom([id]);
  return { recipeId: id, version: prev + 1 };
}

/** 材料の100gあたりの成分（本番の recipes/madeFrom.ts と同じ：材料に入れた値、無ければ結んだ共有の材料） */
const demoNutOf = (ing: Ingredient) => ing.nutrition ?? (ing.globalRef ? (demoGet(`globalIngredients/${ing.globalRef}`)?.nutrition as Record<string, number> | undefined) : null) ?? null;

/**
 * 本番の syncMadeFrom（recipes/madeFrom.ts）と同じ：recipeIds のレシピから作る自家製の材料に値段・アレルゲン・成分を入れ直す。
 * 書いた材料のトリガが、それを使うレシピをまた計算し直す（つながっていく）。同じ値なら書かないので止まる。
 * 以前のデモはこれが無く、仕入れ値や仕込みを直しても自家製の材料の値段・成分が古いままだった（2026-12-19 検証）
 */
export function demoSyncMadeFrom(recipeIds: string[], onlyIngredient?: string) {
  const ids = new Set(recipeIds.filter(Boolean));
  if (!ids.size) return;
  const byId = demoIngredientMap();
  const recipes = demoListDocs(`${O}/recipes`);
  const recipeIngredients = new Map(recipes.map((r) => [r.id, ((r.data.ingredientIds as string[] | undefined) ?? [])]));
  const madeFromOf = new Map([...byId.values()].flatMap((i) => (i.madeFrom ? [[i.id, i.madeFrom] as const] : [])));
  for (const ing of byId.values()) {
    if (!ing.madeFrom || !ids.has(ing.madeFrom) || (onlyIngredient && ing.id !== onlyIngredient)) continue;
    if (usesIngredient(ing.madeFrom, ing.id, recipeIngredients, madeFromOf)) continue;
    const input = sanitizeRecipe(demoGet(`${O}/recipes/${ing.madeFrom}`));
    if (typeof input === "string") continue;
    // 前の書き込みのトリガで変わっているかもしれないので、材料は読み直す
    const fresh = demoIngredientMap();
    const cur = fresh.get(ing.id);
    if (!cur) continue;
    const { missing: _missing, ...patch } = madeFromPatch(input.items, fresh, demoNutOf);
    if (!madeFromChanged(cur, patch)) continue;
    demoWrite(`${O}/ingredients/${ing.id}`, { ...demoGet(`${O}/ingredients/${ing.id}`), ...patch });
  }
}

/** 本番の runWithCredits と同じ順：足りなければ断る → 引く → 失敗したら返す */
export async function demoWithCredits<T>(action: CreditAction, units: number, work: () => Promise<{ result: T; usedUnits?: number }>): Promise<T> {
  const cost = CREDIT_COST[action] * units;
  const org = demoGet(O)!;
  const balance = Number(org.credits ?? 0);
  if (balance < cost) throw new Error(`クレジットが足りません（残り${balance} / 必要${cost}）。クレジットの画面から追加できます。`);
  const ledger = `${O}/creditLedger/${rid()}`;
  demoWrite(O, { ...org, credits: balance - cost });
  demoWrite(ledger, { kind: "spend", action, amount: -cost, status: "held", createdAt: now() });
  try {
    await wait(700); // AIの待ち時間のつもり
    const out = await work();
    const back = (units - Math.min(units, out.usedUnits ?? units)) * CREDIT_COST[action];
    if (back > 0) demoWrite(O, { ...demoGet(O)!, credits: Number(demoGet(O)!.credits) + back });
    demoWrite(ledger, { ...demoGet(ledger)!, status: "spent", amount: -(cost - back) });
    return out.result;
  } catch (e) {
    demoWrite(O, { ...demoGet(O)!, credits: Number(demoGet(O)!.credits) + cost });
    demoWrite(ledger, { ...demoGet(ledger)!, status: "refunded", amount: 0, refunded: cost });
    throw e;
  }
}

function demoStaff(): boolean {
  try {
    return ["editor", "viewer"].includes(localStorage.getItem("cookon-demoRole") ?? "");
  } catch {
    return false;
  }
}

export async function demoCall<T>(name: string, data: object): Promise<T> {
  const d = data as Data;
  switch (name) {
    case "syncStaffViews":
    case "updateMember":
      return { ok: true } as T;
    case "saveRecipe":
      return demoWriteRecipe((d.recipeId as string) || null, d.recipe, String(d.note ?? ""), d.trial === true) as T;
    case "setRecipeTrial": {
      const p = `${O}/recipes/${d.recipeId}`;
      const cur = demoGet(p);
      if (!cur) throw new Error("レシピが見つかりません。");
      demoWrite(p, { ...cur, trial: d.trial === true, ...(typeof d.trialNote === "string" ? { trialNote: d.trialNote.slice(0, 1000), trialAt: new Date().toISOString() } : {}) });
      return { ok: true } as T;
    }
    case "setRecipeCategories": {
      let done = 0;
      for (const r of (d.rows as { recipeId: string; category: string; subcategory: string }[]) ?? []) {
        const p = `${O}/recipes/${r.recipeId}`;
        const cur = demoGet(p);
        if (!cur) continue;
        demoWrite(p, { ...cur, category: r.category.slice(0, 30), subcategory: r.subcategory.slice(0, 30) });
        done++;
      }
      return { done } as T;
    }
    case "setRecipePop": {
      let done = 0;
      for (const r of (d.rows as { recipeId: string; pop: unknown }[]) ?? []) {
        const p = `${O}/recipes/${r.recipeId}`;
        const cur = demoGet(p);
        if (!cur) continue;
        const { pop: _old, ...rest } = cur;
        const pop = sanitizePop(r.pop);
        demoWrite(p, pop ? { ...rest, pop } : rest);
        done++;
      }
      return { done } as T;
    }
    case "draftPops": {
      const ids = (d.recipeIds as string[]) ?? [];
      return demoWithCredits("popDraft", Math.ceil(ids.length / POP_DRAFT_BATCH), async () => ({
        result: { drafts: ids.flatMap((id) => {
          const r = demoGet(`${O}/recipes/${id}`);
          return r ? [{ recipeId: id, ...demoPopDraft(String(r.name), ((r.items as { name: string }[]) ?? []).map((x) => x.name)) }] : [];
        }) },
      })) as Promise<T>;
    }
    case "suggestRecipeCategories": {
      const ids = (d.recipeIds as string[]) ?? [];
      return demoWithCredits("recipeCategory", Math.ceil(ids.length / RECIPE_CATEGORY_BATCH), async () => ({
        result: { suggestions: ids.flatMap((id) => {
          const r = demoGet(`${O}/recipes/${id}`);
          return r ? [{ recipeId: id, ...demoRecipeCategory(String(r.name)), confidence: 0.7 }] : [];
        }) },
      })) as Promise<T>;
    }
    case "restoreRecipeVersion": {
      const v = demoGet(`${O}/recipes/${d.recipeId}/versions/${d.version}`);
      if (!v) throw new Error("その版は見つかりません。");
      return demoWriteRecipe(String(d.recipeId), v, `第${d.version}版に戻した`) as T;
    }
    case "archiveRecipe": {
      const p = `${O}/recipes/${d.recipeId}`;
      demoWrite(p, { ...demoGet(p)!, archived: d.archived !== false });
      return { ok: true } as T;
    }
    case "submitUgcProduct": {
      const id = rid();
      demoWrite(`ugcProducts/${id}`, { ...d, createdByOrg: DEMO_ORG, goodCount: 0, badCount: 0, status: "pending", createdAt: now() });
      return { productId: id, existed: false } as T;
    }
    case "createCheckout":
      throw new Error("クレジットの購入は準備中です。もうしばらくお待ちください。");
    case "createInvite":
    case "createOrganization":
      throw new Error("デモモードではこの操作はできません。Firebase をつないでからお試しください。");
    case "suggestLabelNames": {
      const ids = (d.ingredientIds as string[]) ?? [];
      const ings = demoIngredientMap();
      return demoWithCredits("labelName", Math.ceil(ids.length / LABEL_NAME_BATCH), async () => ({
        result: { suggestions: ids.flatMap((id) => {
          const i = ings.get(id);
          return i ? [{ ingredientId: id, ...demoLabelName(i.name), confidence: 0.8 }] : [];
        }) },
      })) as Promise<T>;
    }
    case "tidyRecipes":
    case "mergeIngredients":
    case "relinkIngredients":
    case "syncSteps":
    case "confirmLinks":
      return demoTidyCall(name, d) as T;
    case "createLinkCode":
    case "revokeLinkCode":
      return demoLinkCall(name) as T;
    case "estimateRefPrices":
    case "reviewSuggestion":
      return demoShareCall(name, d) as T;
    default:
      return demoAiCall<T>(name, d);
  }
}

/** AIの代わり：よくある材料だけ一般的名称に直す */
function demoLabelName(name: string): { label: string; additive: boolean } {
  const rules: [RegExp, string, boolean?][] = [
    [/薄力|強力|中力/, "小麦粉"], [/全卵|卵$|^卵/, "鶏卵"], [/バター/, "バター"], [/キビ糖|きび砂糖|きび糖/i, "きび砂糖"], [/グラニュー|上白糖/, "砂糖"],
    [/生クリーム/, "クリーム（乳製品）"], [/ベーキングパウダー|BP/, "膨張剤", true], [/バニラ(エッセンス|オイル)/, "香料", true], [/塩/, "食塩"],
  ];
  const hit = rules.find(([re]) => re.test(name));
  return hit ? { label: hit[1], additive: hit[2] === true } : { label: name.replace(/（.*?）/g, ""), additive: false };
}

// ── 本番のトリガの代わり ──

/** recipes/costAlert.ts の recalcRecipes と同じ：使っているレシピを計算し直し、目標を初めて超えたらアラート */
function demoRecalc(uses: (r: Data) => boolean, cause: { id: string; name: string }) {
  const ingById = demoIngredientMap();
  const pack = demoPackaging();
  const target = Number((demoGet(O)?.settings as Data | undefined)?.targetCostRate) || DEFAULT_TARGET_RATE;
  const done: string[] = [];
  for (const r of demoListDocs(`${O}/recipes`)) {
    if (!uses(r.data)) continue;
    done.push(r.id);
    const input = sanitizeRecipe(r.data);
    if (typeof input === "string") continue;
    const derived = deriveRecipe(input, ingById, pack);
    demoWrite(`${O}/recipes/${r.id}`, {
      ...r.data, allergens: derived.allergens, costCache: derived.costCache,
      packagingIds: derived.packagingIds, packagingSetIds: derived.packagingSetIds,
    }, false);
    const old = r.data.costCache as CostCache | null;
    const t = input.targetCostRate ?? target;
    const rate = derived.costCache.rate;
    if (r.data.archived !== true && rate !== null && rate > t && (old?.rate ?? 0) <= t) {
      demoWrite(`${O}/alerts/${rid()}`, {
        kind: "costOverTarget", recipeId: r.id, recipeName: input.name, ingredientId: cause.id, ingredientName: cause.name,
        oldRate: old?.rate ?? null, newRate: rate, target: t, read: false, createdAt: now(),
      }, false);
    }
  }
  // 本番の recalcRecipes と同じ：計算し直したレシピから作る自家製の材料にも入れ直す
  demoSyncMadeFrom(done);
}
const has = (field: string, id: string) => (r: Data) => !!(r[field] as string[] | undefined)?.includes(id);

// 材料の仕入れ値が変わったら、使っているレシピの原価を計算し直し、目標を超えたらアラート（recipes/costAlert.ts と同じ）
onDemoWrite((path, before, after) => {
  const m = /^organizations\/demo\/ingredients\/([^/]+)$/.exec(path);
  if (!m) return;
  // 自家製の材料をレシピに結んだ（結び先を変えた）ら、そのレシピから値段・アレルゲン・成分を入れる（本番の onIngredientWritten と同じ）
  if (after?.madeFrom && after.madeFrom !== before?.madeFrom) demoSyncMadeFrom([String(after.madeFrom)], m[1]);
  if (!before || !after) return;
  // 本番の WATCH と同じ項目（成分・結び先・自家製の中身の欠けが変わっても、使っているレシピと自家製の材料へつなぐ）
  const keys = ["purchasePrice", "purchaseQty", "purchaseUnit", "gramsPerPiece", "gramsPerMl", "allergens", "allergensConfirmed", "nutrition", "globalRef", "nutritionMissing"];
  if (keys.every((k) => JSON.stringify(before[k] ?? null) === JSON.stringify(after[k] ?? null))) return;
  if (["purchasePrice", "purchaseQty", "purchaseUnit"].some((k) => before[k] !== after[k])) {
    demoWrite(`${path}/priceHistory/${rid()}`, {
      from: { price: before.purchasePrice ?? null, qty: before.purchaseQty, unit: before.purchaseUnit },
      to: { price: after.purchasePrice ?? null, qty: after.purchaseQty, unit: after.purchaseUnit }, at: now(),
    }, false);
  }
  demoRecalc(has("ingredientIds", m[1]), { id: m[1], name: String(after.name) });
});

// 包装資材・包装セットを直したら（recipes/packagingAlert.ts と同じ）
onDemoWrite((path, before, after) => {
  const m = /^organizations\/demo\/(packaging|packagingSets)\/([^/]+)$/.exec(path);
  if (!m || !before) return;
  const keys = m[1] === "packaging" ? ["purchasePrice", "purchaseQty"] : ["items"];
  if (after && keys.every((k) => JSON.stringify(before[k] ?? null) === JSON.stringify(after[k] ?? null))) return;
  demoRecalc(has(m[1] === "packaging" ? "packagingIds" : "packagingSetIds", m[2]), { id: m[2], name: String((after ?? before).name) });
});

// 票が入ったら数え直す（ugc/products.ts の onUgcVoteWritten と同じ決まり）
onDemoWrite((path, before, after) => {
  const m = /^organizations\/demo\/ugcVotes\/([^/]+)$/.exec(path);
  if (!m) return;
  const p = `ugcProducts/${m[1]}`;
  const prod = demoGet(p);
  if (!prod || prod.createdByOrg === DEMO_ORG || prod.status !== "pending") return;
  const g = (v: unknown) => (v === 1 ? 1 : 0);
  const b = (v: unknown) => (v === -1 ? 1 : 0);
  const good = Number(prod.goodCount) + g(after?.value) - g(before?.value);
  const bad = Number(prod.badCount) + b(after?.value) - b(before?.value);
  const v = judgeUgc(good, bad);
  demoWrite(p, { ...prod, goodCount: good, badCount: bad, status: v === "promote" ? "promoted" : v === "reject" ? "rejected" : "pending" }, false);
});

/** デモのにせのAI：名前から分類の案 */
function demoRecipeCategory(name: string): { category: string; subcategory: string; component: boolean } {
  if (HOMEMADE_HINT.test(name) && !/タルト$|ケーキ|クッキー/.test(name)) return { category: HOMEMADE_CATEGORY, subcategory: /生地|シュクレ|サブレ|ブリゼ|スポンジ|ジェノワーズ/.test(name) ? "生地" : "クリーム・フィリング", component: true };
  const rules: [RegExp, string, string][] = [[/クッキー|サブレ/, "焼菓子", "クッキー"], [/パウンド/, "焼菓子", "パウンドケーキ"], [/マドレーヌ|フィナンシェ/, "焼菓子", "フィナンシェ・マドレーヌ"], [/タルト/, "タルト", ""], [/ケーキ|ショート/, "ケーキ", ""]];
  const hit = rules.find(([re]) => re.test(name));
  return hit ? { category: hit[1], subcategory: hit[2], component: false } : { category: "焼菓子", subcategory: "", component: false };
}

/** デモのにせのポップの下書き（本物は Gemini が名前と材料から書く） */
const EN_WORDS: [RegExp, string][] = [
  [/いちご|苺/, "Strawberry"], [/りんご|林檎|アップル/, "Apple"], [/洋梨|ポワール/, "Pear"], [/レモン/, "Lemon"], [/抹茶/, "Matcha"],
  [/チョコ|ショコラ/, "Chocolate"], [/チーズ/, "Cheese"], [/キャラメル/, "Caramel"], [/ナッツ|くるみ|アーモンド|ピーカン/, "Nut"], [/胡麻|ごま/, "Sesame"],
  [/バター/, "Butter"], [/パウンド/, "Pound Cake"], [/タルト/, "Tart"], [/スコーン/, "Scone"], [/クッキー|サブレ/, "Cookie"],
  [/マドレーヌ/, "Madeleine"], [/フィナンシェ/, "Financier"], [/ケーキ/, "Cake"], [/プリン/, "Pudding"], [/マフィン/, "Muffin"],
];
function demoPopDraft(name: string, items: string[]): { nameEn: string; description: string } {
  const words = EN_WORDS.filter(([re]) => re.test(name)).map(([, w]) => w);
  const main = items.filter(Boolean).slice(0, 2).join("と");
  return {
    nameEn: words.length ? words.join(" ") : "Homemade Sweets",
    description: `${main ? `${main}の風味を活かした` : "素材の味を活かした"}\nやさしい甘さの${name}`,
  };
}
