// Firestore と Functions への入口を1か所にまとめる。
// .env.local が無いデモモードでは、同じ形のまま lib/demo.ts の「手元のデータ」と「にせの関数」で動く。
// 画面の部品は firebase を直接 import せず、ここの関数だけを使う（デモと本番で画面のコードを分けないため）。
import {
  collection, deleteDoc, doc, getDoc, limit as qLimit, onSnapshot, orderBy as qOrderBy, query, serverTimestamp, setDoc,
  updateDoc, where as qWhere, type QueryConstraint, type WhereFilterOp,
} from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { db, functions, isDemo } from "./firebase";
import { demoDelete, demoGet, demoListenCol, demoListenDoc, demoSet, demoUpdate } from "./demo";
import { demoCall } from "./demoFunctions";
import { INGREDIENT_MONEY_KEYS } from "@shared/staffView";

export type Unsub = () => void;
export type WithId<T> = T & { id: string };
export interface ColOptions {
  where?: [string, WhereFilterOp, unknown][];
  orderBy?: [string, "asc" | "desc"];
  limit?: number;
}

/** Firestore の Timestamp・日付の文字列・数を Date にそろえる（表示用） */
export function toDate(v: unknown): Date | null {
  if (!v) return null;
  if (v instanceof Date) return v;
  if (typeof v === "string" || typeof v === "number") return new Date(v);
  const t = v as { toDate?: () => Date };
  return typeof t.toDate === "function" ? t.toDate() : null;
}

export function listenDoc<T>(path: string, cb: (d: WithId<T> | null) => void, onError?: (e: Error) => void): Unsub {
  if (isDemo || !db) return demoListenDoc(path, cb as (d: unknown) => void);
  return onSnapshot(doc(db, path),
    (s) => cb(s.exists() ? ({ ...(s.data() as T), id: s.id }) : null),
    (e) => { console.error("listenDoc", path, e); onError?.(e); cb(null); });
}

/** 1回だけ読む（共有マスターの材料を店舗に写すときなど） */
export async function getOnce<T>(path: string): Promise<WithId<T> | null> {
  if (isDemo || !db) {
    const d = demoGet(path);
    return d ? ({ ...(d as T), id: path.split("/").pop() ?? "" }) : null;
  }
  const s = await getDoc(doc(db, path));
  return s.exists() ? ({ ...(s.data() as T), id: s.id }) : null;
}

export function listenCol<T>(path: string, cb: (list: WithId<T>[]) => void, opts: ColOptions = {}, onError?: (e: Error) => void): Unsub {
  if (isDemo || !db) return demoListenCol(path, cb as (l: unknown[]) => void, opts);
  const cs: QueryConstraint[] = [
    ...(opts.where ?? []).map(([f, op, v]) => qWhere(f, op, v)),
    ...(opts.orderBy ? [qOrderBy(opts.orderBy[0], opts.orderBy[1])] : []),
    ...(opts.limit ? [qLimit(opts.limit)] : []),
  ];
  return onSnapshot(query(collection(db, path), ...cs),
    (s) => cb(s.docs.map((d) => ({ ...(d.data() as T), id: d.id }))),
    (e) => { console.error("listenCol", path, e); onError?.(e); cb([]); });
}

/**
 * 画面から直接書ける場所（ルールで許したところ）だけに使う：材料・店舗の設定・ブランド・票。
 * stamp：updatedAt を付けるか。ブランドと票はルールで項目を限っているので false にする
 * replace：渡した項目だけを丸ごと置き換える（ほかの項目は残す）。
 *   ふつうの merge は「中の入れ物（nutrition などのマップ）」も1つずつ足すので、画面で消したキーが古い値のまま残る
 *   （2026-12-19 GPT 検証：栄養の食塩だけ消しても 1.2 が残った）。画面が中身を全部持っているマップを書くときは replace にする
 */
export async function saveDoc(path: string, data: Record<string, unknown>, o: { merge?: boolean; stamp?: boolean; replace?: boolean } = {}): Promise<void> {
  const merge = o.merge !== false;
  const replace = merge && o.replace === true;
  const stamp = o.stamp !== false;
  if (staffMode && INGREDIENT_DOC.test(path)) data = staffSafe(data, !merge);
  // 材料を新しく作るときは作った日時も残す（一覧の「新着順」）
  const born = !merge && INGREDIENT_DOC.test(path) && !("createdAt" in data);
  if (isDemo || !db) return demoSet(path, born ? { ...data, createdAt: new Date().toISOString() } : data, merge, stamp, replace);
  if (born) data = { ...data, createdAt: serverTimestamp() };
  const body = stamp ? { ...data, updatedAt: serverTimestamp() } : data;
  // mergeFields に一番上の項目名を並べると、その項目は中まで丸ごと置き換わり、並べていない項目はそのまま残る
  await setDoc(doc(db, path), body, replace ? { mergeFields: Object.keys(body) } : { merge });
}

// ── スタッフ（値段を見られない人）の書き込み ──
// スタッフは値段を抜いた写しを読んでいるので、材料を書くときは値段の項目を送らない（ルールでも拒否される）。
// 新しく作るときだけ、ルールが求める purchasePrice: null を入れる。OrgProvider がいまの役割で切り替える
let staffMode = false;
export function setStaffMode(v: boolean) {
  staffMode = v;
}
const INGREDIENT_DOC = /^organizations\/[^/]+\/ingredients\/[^/]+$/;
function staffSafe(data: Record<string, unknown>, create: boolean): Record<string, unknown> {
  const out = Object.fromEntries(Object.entries(data).filter(([k]) => !(INGREDIENT_MONEY_KEYS as readonly string[]).includes(k)));
  return create ? { ...out, purchasePrice: null } : out;
}

export async function patchDoc(path: string, data: Record<string, unknown>): Promise<void> {
  if (isDemo || !db) return demoUpdate(path, data);
  await updateDoc(doc(db, path), data);
}

export async function removeDoc(path: string): Promise<void> {
  if (isDemo || !db) return demoDelete(path);
  await deleteDoc(doc(db, path));
}

/** 新しいドキュメントのID（保存する前に決めたいとき） */
export function newId(path: string): string {
  if (isDemo || !db) return `demo${Math.random().toString(36).slice(2, 12)}`;
  return doc(collection(db, path)).id;
}

/** Cloud Functions を呼ぶ。失敗したら日本語の一文の Error にする */
export async function call<T>(name: string, data: object, timeout = 540_000): Promise<T> {
  if (isDemo || !functions) return demoCall<T>(name, data);
  try {
    return (await httpsCallable(functions, name, { timeout })(data)).data as T;
  } catch (e) {
    throw new Error(errorText(e));
  }
}

/** 画面に出すエラーの文。Functions からの日本語はそのまま、英語の決まり文句は言い換える */
export function errorText(e: unknown): string {
  const err = e as { code?: string; message?: string };
  const msg = String(err?.message ?? "");
  if (/[ぁ-んァ-ン一-龥]/.test(msg)) return msg;
  if (/permission|insufficient/i.test(msg)) return "この操作の権限がありません。";
  if (/network|unavailable|offline/i.test(msg)) return "通信に失敗しました。接続を確かめてから、もう一度お試しください。";
  if (/deadline|timeout/i.test(msg)) return "時間がかかりすぎて止まりました。もう一度お試しください。";
  return "うまくいきませんでした。もう一度お試しください。";
}

/** AIを呼ぶときの受付番号。同じ操作の再送で二重にクレジットが引かれないよう、押すたびに1つ作る */
export function newRequestId(): string {
  const a = new Uint8Array(12);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
}
