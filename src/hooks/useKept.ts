// AIの結果（クレジットを使って作った案）を、確定するまでこの端末に残す（2026-12-16 MASA「AIを使う箇所は自動保存」）。
// useState と同じ使い方で、値が変わるたびに localStorage に書く。画面を離れても、次に開くと前の案から続けられる。
// 店舗ごと・置き場ごと（key）に分ける。古い案は KEEP_DAYS で捨てる（材料やレシピが変わって合わなくなるため）
import { useCallback, useEffect, useState } from "react";

const PREFIX = "cookon-ai:";
const KEEP_DAYS = 14;

interface Stored<T> { v: T; at: number }

function readKept<T>(key: string): Stored<T> | null {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (!raw) return null;
    const s = JSON.parse(raw) as Stored<T>;
    if (!s || typeof s.at !== "number" || Date.now() - s.at > KEEP_DAYS * 86400_000) { localStorage.removeItem(PREFIX + key); return null; }
    return s;
  } catch { return null; }
}

/**
 * 端末に残る state。empty と同じ値（初めの値）は残さない。
 * 返すのは [値, 変える, 捨てる, 残した日時（ms。残っていなければ null）]
 */
export function useKept<T>(key: string, empty: T): [T, (f: T | ((cur: T) => T)) => void, () => void, number | null] {
  const [state, setState] = useState<Stored<T> | null>(() => readKept<T>(key));
  // 置き場が変わったら（別のレシピを開いたなど）読み直す
  const [k, setK] = useState(key);
  if (k !== key) { setK(key); setState(readKept<T>(key)); }
  useEffect(() => {
    try {
      if (!state) localStorage.removeItem(PREFIX + key);
      else localStorage.setItem(PREFIX + key, JSON.stringify(state));
    } catch { /* 残せなくても今は使える */ }
  }, [key, state]);
  const set = useCallback((f: T | ((cur: T) => T)) => setState((cur) => {
    const prev = cur ? cur.v : empty;
    const v = typeof f === "function" ? (f as (c: T) => T)(prev) : f;
    return JSON.stringify(v) === JSON.stringify(empty) ? null : { v, at: Date.now() };
  // empty は呼ぶ側で毎回作る値でも中身で比べるので、依存に入れない
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), []);
  const clear = useCallback(() => setState(null), []);
  return [state ? state.v : empty, set, clear, state ? state.at : null];
}

/** 「11:20 に作った案」のような言い方 */
export function keptLabel(at: number | null): string {
  if (!at) return "";
  const d = new Date(at);
  const today = new Date().toDateString() === d.toDateString();
  const hm = `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
  return today ? `今日 ${hm}` : `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
}
