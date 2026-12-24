// AIのクレジットの後片付けと取り込みの保存のテスト（エミュレーターで実行：npm run test:rules。本番の鍵は使わない）
import { createRequire } from "node:module";
import { beforeEach, describe, expect, it } from "vitest";
import { releaseStuck, runWithCredits } from "../functions/src/core/credits";
import { saveImportedRecipes } from "../functions/src/recipes/importSave";
import type { ParsedRecipe } from "../functions/src/shared/importTypes";

// firebase-admin は functions の部品なので、そちらから読む。ルールのテストとデータが混ざらないようプロジェクトIDを分ける
const req = createRequire(new URL("../functions/package.json", import.meta.url));
const { initializeApp, getApps } = req("firebase-admin/app") as typeof import("../functions/node_modules/firebase-admin/lib/app");
const { getFirestore } = req("firebase-admin/firestore") as typeof import("../functions/node_modules/firebase-admin/lib/firestore");
if (!getApps().length) initializeApp({ projectId: "demo-cook-on-credits" });
const db = getFirestore();

const HOUR = 60 * 60 * 1000;
let n = 0;
let org = "";
const credits = async () => (await db.doc(`organizations/${org}`).get()).get("credits");
const spend = (requestId: string, work: () => Promise<{ result: string }>) =>
  runWithCredits({ orgId: org, uid: "u1", action: "importPhoto", units: 3, requestId }, work);

beforeEach(async () => {
  org = `org${Date.now()}${n++}`;
  await db.doc(`organizations/${org}`).set({ name: "A店", credits: 10 });
  await db.doc(`organizations/${org}/members/u1`).set({ role: "owner" });
});

/** 時間切れと同じ状態（仮押さえのまま）を作り、あとから終わらせる関数を返す */
async function hang(requestId: string) {
  let finish!: (ok: boolean) => void;
  let started!: () => void;
  const began = new Promise<void>((r) => { started = r; });
  const running = spend(requestId, () => new Promise((res, rej) => {
    finish = (ok) => (ok ? res({ result: "ok" }) : rej(new Error("だめ")));
    started();
  }));
  running.catch(() => undefined);
  await began;
  return { finish, running };
}

describe("途中で止まったAIの処理", () => {
  it("仮押さえのままの分を返し、読み取り中の取り込みを失敗にする。2回目は返さない", async () => {
    await hang("req-stuck-1");
    await db.doc(`organizations/${org}/imports/i1`).set({ status: "parsing" });
    expect(await credits()).toBe(7);
    expect(await releaseStuck(org)).toBe(0); // まだ動いているかもしれない
    expect(await credits()).toBe(7);
    expect(await releaseStuck(org, Date.now() + HOUR)).toBe(3);
    expect(await credits()).toBe(10);
    expect((await db.doc(`organizations/${org}/imports/i1`).get()).get("status")).toBe("failed");
    expect((await db.doc(`aiRequests/${org}_req-stuck-1`).get()).exists).toBe(false);
    expect(await releaseStuck(org, Date.now() + HOUR)).toBe(0);
    expect(await credits()).toBe(10);
  });
  it("返したあとで処理が終わっても、引き直さない・二重に返さない", async () => {
    const a = await hang("req-late-ok");
    const b = await hang("req-late-ng");
    expect(await credits()).toBe(4);
    await releaseStuck(org, Date.now() + HOUR);
    a.finish(true);
    b.finish(false);
    await a.running;
    await b.running.catch(() => undefined);
    expect(await credits()).toBe(10);
  });
  it("ふつうの成功は引き、失敗は返す", async () => {
    await spend("req-normal-1", async () => ({ result: "ok" }));
    expect(await credits()).toBe(7);
    await spend("req-normal-2", async () => { throw new Error("だめ"); }).catch(() => undefined);
    expect(await credits()).toBe(7);
  });
});

describe("取り込みの保存をやり直す", () => {
  const recipe = (name: string, skip = false) => ({
    name, category: "焼菓子", steps: [], notes: "", pieces: 1, skip,
    items: [{ raw: "薄力粉", std: "薄力粉", qty: 100, unit: "g", match: { kind: "new", id: null, name: null, confidence: 0 } }],
  }) as unknown as ParsedRecipe;
  it("同じ取り込みを2回保存しても、レシピも材料も二重にならず、手で直したものは残る", async () => {
    const list = [recipe("クッキー"), recipe("取り込まない", true), recipe("マフィン")];
    const first = await saveImportedRecipes(org, "u1", "imp1", list);
    expect(first).toEqual(["imp1-0", "imp1-2"]);
    await db.doc(`organizations/${org}/recipes/imp1-2`).update({ name: "直したマフィン", version: 2 });
    expect(await saveImportedRecipes(org, "u1", "imp1", list)).toEqual(first);
    const recipes = await db.collection(`organizations/${org}/recipes`).get();
    expect(recipes.docs.map((d) => d.get("name")).sort()).toEqual(["クッキー", "直したマフィン"]);
    expect((await db.collection(`organizations/${org}/ingredients`).get()).size).toBe(1);
  });
});
