// クレジットの「仮押さえ → 確定／返金」（設計書 ②）
//
// 1. 受付番号（requestId）で二重請求を防ぐ：同じ番号の2回目は、1回目の結果を返すだけ
// 2. 仮押さえ：トランザクションの中で「残高を読む→足りれば引く→通帳に hold を書く」を一度に行う。
//    同時に10回押されても、残高より多くは引けない
// 3. AIを呼ぶ
// 4. 成功：通帳を spent にする（一部だけ成功なら、使わなかった分を返す）／失敗：全額返して refunded にする
//
// 5. 関数が時間切れなどで途中で止まると 4 まで進めず、仮押さえのまま残る。次にそのお店がAIを使うときに releaseStuck が返す
//
// 画面から送られた金額は使わない。消費量は shared/credits.ts の CREDIT_COST からここで計算する。
// 無制限の店舗（organizations.unlimited = true、運営がコンソールで付ける）は残高を見ず、0クレジットとして記録する。

import { HttpsError } from "firebase-functions/v2/https";
import { getFirestore, FieldValue, type DocumentSnapshot, type Transaction } from "firebase-admin/firestore";
import { CREDIT_COST, type CreditAction } from "../shared/credits";
import { canRunAction, MONEY_ACTIONS } from "../shared/roles";
import type { Role } from "../shared/types";
import { costYen, GEMINI_MODEL, PROMPT_VERSION } from "../ai/config";
import type { Usage } from "../ai/gemini";

export interface Charge {
  orgId: string;
  uid: string;
  action: CreditAction;
  /** 何単位使うか（取り込みなら分けた数、名寄せなら20件ごとの数） */
  units: number;
  requestId: string;
}

export interface WorkResult<T> {
  result: T;
  usage?: Usage;
  /** 実際に使った単位（一部が失敗した取り込みなど）。省略＝全部 */
  usedUnits?: number;
}

const REQUEST_ID = /^[A-Za-z0-9_-]{8,64}$/;

export function requestIdOf(v: unknown): string {
  const s = String(v ?? "");
  if (!REQUEST_ID.test(s)) throw new HttpsError("invalid-argument", "受付番号の形が正しくありません。画面を読み込み直してください。");
  return s;
}

/** 結果が大きすぎて受付票に残せないとき（取り込みは imports に保存するので id だけ返す） */
const MAX_STORED_RESULT = 200_000;

export async function runWithCredits<T>(c: Charge, work: () => Promise<WorkResult<T>>): Promise<T> {
  const db = getFirestore();
  const orgRef = db.doc(`organizations/${c.orgId}`);
  const reqRef = db.doc(`aiRequests/${c.orgId}_${c.requestId}`);
  const ledgerRef = orgRef.collection("creditLedger").doc();
  const unit = CREDIT_COST[c.action];
  const cost = unit * c.units;
  /** 実際に引いた量（無制限の店舗なら0） */
  let charged = cost;

  // AIを使ってよい人か（スタッフは管理者がメンバー一覧でオンにした人だけ。お金のAIはオーナー・管理者だけ）
  const member = (await orgRef.collection("members").doc(c.uid).get()).data();
  if (!canRunAction(c.action, member?.role as Role | undefined, member?.ai === true)) {
    throw new HttpsError("permission-denied", MONEY_ACTIONS.includes(c.action)
      ? "この操作は原価を扱える役割の人だけが使えます。"
      : "AIを使う許可がまだありません。お店の管理者に、設定のメンバーで「AIを使う」をオンにしてもらってください。");
  }

  // 前に途中で止まった分があれば、残高を見る前に返しておく（失敗しても、今の操作は続ける）
  await releaseStuck(c.orgId).catch((e) => console.error("途中で止まったクレジットを返せませんでした", c.orgId, e));

  // ── 仮押さえ ──
  const replay = await db.runTransaction(async (tx) => {
    const [req, org] = await Promise.all([tx.get(reqRef), tx.get(orgRef)]);
    if (req.exists) {
      const r = req.data()!;
      if (r.status === "done") return { result: r.result as T };
      throw new HttpsError("already-exists", "同じ操作を処理しています。少し待ってから画面を確かめてください。");
    }
    if (!org.exists) throw new HttpsError("not-found", "店舗が見つかりません。");
    const free = org.data()?.unlimited === true;
    charged = free ? 0 : cost;
    const balance = Number(org.data()?.credits ?? 0);
    if (!free && balance < cost) {
      throw new HttpsError("resource-exhausted", `クレジットが足りません（残り${balance} / 必要${cost}）。クレジットの画面から追加できます。`);
    }
    if (charged > 0) tx.update(orgRef, { credits: FieldValue.increment(-charged) });
    tx.set(ledgerRef, {
      kind: "spend", action: c.action, amount: charged ? -charged : 0, status: "held", uid: c.uid, requestId: c.requestId, ...(free ? { free: true } : {}),
      createdAt: FieldValue.serverTimestamp(),
    });
    tx.set(reqRef, {
      orgId: c.orgId, uid: c.uid, action: c.action, status: "running", ledgerId: ledgerRef.id,
      createdAt: FieldValue.serverTimestamp(),
    });
    return null;
  });
  if (replay) return replay.result;

  // ── AIを呼ぶ ──
  let out: WorkResult<T>;
  try {
    out = await work();
  } catch (e) {
    await refund(c, charged, ledgerRef.path, reqRef.path, e);
    throw toHttpsError(e);
  }

  // ── 確定（使わなかった分は返す）──
  const used = Math.max(0, Math.min(c.units, out.usedUnits ?? c.units));
  const back = charged > 0 ? (c.units - used) * unit : 0;
  const stored = JSON.stringify(out.result ?? null).length <= MAX_STORED_RESULT ? out.result : null;
  await db.runTransaction(async (tx: Transaction) => {
    // 時間切れとみなしてもう返した分（releaseStuck）は、あとから終わっても引き直さない・二重に返さない
    if ((await tx.get(ledgerRef)).data()?.status !== "held") return;
    if (back > 0) tx.update(orgRef, { credits: FieldValue.increment(back) });
    tx.update(ledgerRef, {
      status: "spent",
      amount: charged ? -(charged - back) : 0,
      ...(back > 0 ? { refunded: back } : {}),
      settledAt: FieldValue.serverTimestamp(),
    });
    // 原価（トークン数・円）は店舗が読める通帳には書かず、Functions だけが読む受付票に残す
    tx.update(reqRef, {
      status: "done", result: stored ?? null, settledAt: FieldValue.serverTimestamp(),
      usage: out.usage ?? null, costYen: out.usage ? costYen(out.usage) : null, model: GEMINI_MODEL, promptVersion: PROMPT_VERSION,
    });
  });
  return out.result;
}

/** 失敗したら全額返す。受付票は消して、同じ番号でもう一度押せるようにする */
async function refund(c: Charge, cost: number, ledgerPath: string, reqPath: string, e: unknown) {
  const db = getFirestore();
  console.warn("AIの処理に失敗したのでクレジットを返します", c.action, c.orgId, String((e as Error)?.message ?? e));
  try {
    await db.runTransaction(async (tx) => {
      if ((await tx.get(db.doc(ledgerPath))).data()?.status !== "held") return; // もう返してある
      if (cost > 0) tx.update(db.doc(`organizations/${c.orgId}`), { credits: FieldValue.increment(cost) });
      tx.update(db.doc(ledgerPath), {
        status: "refunded", amount: 0, refunded: cost, settledAt: FieldValue.serverTimestamp(),
      });
      tx.delete(db.doc(reqPath));
    });
  } catch (err) {
    // 返金に失敗したら記録だけ残す（通帳の held が残るので、あとで直せる）
    console.error("返金に失敗しました", c.orgId, ledgerPath, err);
  }
}

/** 仮押さえがこれより古ければ、処理は途中で止まっている（一番長い関数で30分） */
const STUCK_MS = 35 * 60 * 1000;

/**
 * 途中で止まったAIの処理の後片付け：仮押さえのままのクレジットを全額返し、「読み取り中」のまま残った取り込みを「失敗」にする。
 * 決まった時刻に動く関数は増やさず、同じお店が次にAIを使うときに行う（残高が足りるかを見る前なので、足りなくて使えないことは起きない）
 */
export async function releaseStuck(orgId: string, now = Date.now()): Promise<number> {
  const db = getFirestore();
  const orgRef = db.doc(`organizations/${orgId}`);
  const old = (d: DocumentSnapshot) => (d.createTime?.toMillis() ?? now) < now - STUCK_MS;
  const held = (await orgRef.collection("creditLedger").where("status", "==", "held").get()).docs.filter(old);
  let released = 0;
  for (const h of held) {
    await db.runTransaction(async (tx) => {
      const cur = (await tx.get(h.ref)).data();
      if (cur?.status !== "held") return;
      const back = Math.max(0, -Number(cur.amount ?? 0));
      if (back > 0) tx.update(orgRef, { credits: FieldValue.increment(back) });
      tx.update(h.ref, { status: "refunded", amount: 0, refunded: back, settledAt: FieldValue.serverTimestamp() });
      if (cur.requestId) tx.delete(db.doc(`aiRequests/${orgId}_${cur.requestId}`));
      released += back;
    });
  }
  if (held.some((h) => /^import/.test(String(h.data().action)))) {
    const imports = (await orgRef.collection("imports").where("status", "==", "parsing").get()).docs.filter(old);
    // 読み取りがちょうど終わっていたら（preview）変えない
    await Promise.all(imports.map((d) => d.ref.update({ status: "failed", error: "時間がかかりすぎて止まりました。" }, { lastUpdateTime: d.updateTime }).catch(() => undefined)));
  }
  if (held.length) console.warn("途中で止まったAIの処理を片付けました", orgId, held.length, released);
  return released;
}

/** 画面に出す文は日本語の一文にする。AIの料金やトークンなど運営側の事情は書かない */
function toHttpsError(e: unknown): HttpsError {
  if (e instanceof HttpsError) return e;
  const msg = String((e as Error)?.message ?? e);
  if (/429|RESOURCE_EXHAUSTED/.test(msg)) return new HttpsError("unavailable", "混み合っています。少し時間をおいてお試しください。クレジットは使われていません。");
  return new HttpsError("internal", "うまく処理できませんでした。クレジットは使われていません。もう一度お試しください。");
}

/** 購入・付与でクレジットを足す（通帳にも書く） */
export async function addCredits(orgId: string, amount: number, kind: "purchase" | "grant", meta: Record<string, unknown>) {
  const db = getFirestore();
  const orgRef = db.doc(`organizations/${orgId}`);
  await db.runTransaction(async (tx) => {
    const org = await tx.get(orgRef);
    if (!org.exists) throw new HttpsError("not-found", "店舗が見つかりません。");
    tx.update(orgRef, { credits: FieldValue.increment(amount) });
    tx.set(orgRef.collection("creditLedger").doc(), {
      kind, amount, status: "done", ...meta, createdAt: FieldValue.serverTimestamp(),
    });
  });
}
