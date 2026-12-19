// デモモードの「手元のデータベース」。Firestore と同じパスで読み書きでき、ブラウザに覚える（読み込み直しても残る）。
// Firebase をつなぐ前でも、画面の流れ（AIのクレジット消費・取り込みのプレビューまで）を一通り試せるようにするため。
import type { ColOptions } from "./store";
import { seedDemo } from "./demoData";
import { staffIngredient, staffRecipe } from "@shared/staffView";

type Doc = Record<string, unknown>;
const KEY = "cookon-demo-v4";
let data: Map<string, Doc> = load();
const listeners = new Set<() => void>();

function load(): Map<string, Doc> {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return new Map(JSON.parse(raw) as [string, Doc][]);
  } catch {
    // 読めなければ最初のデータから
  }
  return new Map(seedDemo());
}

function persist() {
  try {
    localStorage.setItem(KEY, JSON.stringify([...data.entries()]));
  } catch {
    // 覚えられなくても、開いている間は動く
  }
}

function notify() {
  persist();
  // 呼んだ側の処理が終わってから知らせる（Firestore の onSnapshot と同じく非同期に）
  queueMicrotask(() => listeners.forEach((f) => f()));
}

/** デモのデータを最初の状態に戻す（設定画面から） */
export function resetDemo() {
  data = new Map(seedDemo());
  notify();
}

const parentOf = (path: string) => path.split("/").slice(0, -1).join("/");
const idOf = (path: string) => path.split("/").pop() ?? "";
const now = () => new Date().toISOString();

export function demoGet(path: string): Doc | null {
  const staff = staffSource(path);
  if (staff) {
    const src = demoGet(staff.path);
    return src ? staff.strip(src) : null;
  }
  const d = data.get(path);
  return d ? structuredClone(d) : null;
}

// スタッフ用の写し（本番は Functions のトリガが作る）。デモでは元のデータから値段を抜いてその場で作る
const STAFF_SRC: Record<string, { src: string; strip: (d: Doc) => Doc }> = {
  staffRecipes: { src: "recipes", strip: staffRecipe },
  staffIngredients: { src: "ingredients", strip: staffIngredient },
};
function staffSource(path: string): { path: string; strip: (d: Doc) => Doc } | null {
  const parts = path.split("/");
  const i = parts.findIndex((p) => p in STAFF_SRC);
  if (i < 0) return null;
  const m = STAFF_SRC[parts[i]];
  return { path: [...parts.slice(0, i), m.src, ...parts.slice(i + 1)].join("/"), strip: m.strip };
}

export function demoListDocs(colPath: string): { id: string; data: Doc }[] {
  const staff = staffSource(colPath);
  if (staff) return demoListDocs(staff.path).map((x) => ({ id: x.id, data: staff.strip(x.data) }));
  return [...data.entries()].filter(([p]) => parentOf(p) === colPath).map(([p, d]) => ({ id: idOf(p), data: structuredClone(d) }));
}

export function demoListenDoc(path: string, cb: (d: unknown) => void) {
  const run = () => {
    const d = demoGet(path);
    cb(d ? { ...d, id: idOf(path) } : null);
  };
  listeners.add(run);
  queueMicrotask(run);
  return () => void listeners.delete(run);
}

export function demoListenCol(path: string, cb: (l: unknown[]) => void, opts: ColOptions = {}) {
  const run = () => {
    let list = demoListDocs(path).map((x) => ({ ...x.data, id: x.id })) as Doc[];
    for (const [f, op, v] of opts.where ?? []) {
      list = list.filter((d) => {
        const x = d[f];
        if (op === "==") return x === v || (v === false && x === undefined);
        if (op === "!=") return x !== v;
        if (op === "array-contains") return Array.isArray(x) && x.includes(v);
        if (op === "in") return Array.isArray(v) && v.includes(x);
        return true;
      });
    }
    if (opts.orderBy) {
      const [f, dir] = opts.orderBy;
      list.sort((a, b) => String(a[f] ?? "").localeCompare(String(b[f] ?? "")) * (dir === "desc" ? -1 : 1));
    }
    cb(opts.limit ? list.slice(0, opts.limit) : list);
  };
  listeners.add(run);
  queueMicrotask(run);
  return () => void listeners.delete(run);
}

/** 書き込みのあとに、本番の Functions のトリガの代わりをする処理（demoFunctions.ts が登録する） */
type Trigger = (path: string, before: Doc | null, after: Doc | null) => void;
const triggers: Trigger[] = [];
export function onDemoWrite(t: Trigger) {
  triggers.push(t);
}

export function demoWrite(path: string, after: Doc | null, runTriggers = true) {
  const before = demoGet(path);
  if (after) data.set(path, after);
  else data.delete(path);
  if (runTriggers) triggers.forEach((t) => t(path, before, after));
  notify();
}

/**
 * 本番の setDoc と同じ足し方：merge は中のマップ（nutrition など）もキーごとに足す（消したキーは残る）。
 * replace は渡した項目を丸ごと置き換える（本番の mergeFields）。以前のデモは一番上だけ足していて、本番との違いに気づけなかった
 */
export async function demoSet(path: string, d: Doc, merge: boolean, stamp = true, replace = false) {
  const cur = merge ? demoGet(path) ?? {} : {};
  const next = replace || !merge ? { ...cur, ...d } : deepMerge(cur, d);
  demoWrite(path, { ...next, ...(stamp ? { updatedAt: now() } : {}) });
}

const isMap = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
function deepMerge(cur: Record<string, unknown>, d: Record<string, unknown>): Record<string, unknown> {
  const out = { ...cur };
  for (const [k, v] of Object.entries(d)) out[k] = isMap(v) && isMap(out[k]) ? deepMerge(out[k] as Record<string, unknown>, v) : v;
  return out;
}

export async function demoUpdate(path: string, d: Doc) {
  const cur = demoGet(path);
  if (!cur) throw new Error("見つかりません。");
  demoWrite(path, { ...cur, ...d });
}

export async function demoDelete(path: string) {
  demoWrite(path, null);
}

