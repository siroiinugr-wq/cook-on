// 保存忘れを防ぐ（2026-12-16 MASA「編集後に下部に保存ボタンが出てくるようにする（全部の箇所で）」）
// - 手で保存が要る画面は useUnsaved(dirty) で「まだ保存していない」を知らせる
// - 直したら画面の下に SaveBar（保存ボタン）が出る
// - 保存しないまま別の画面へ移ろうとしたら確かめる（アプリの中の移動＝useBlocker、タブを閉じる・読み込み直す＝beforeunload）
// - 保存してすぐ移るときは pass() を呼んでから navigate する（state が変わる前に移るため）
import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { useBlocker } from "react-router-dom";
import { useConfirm } from "./ConfirmDialog";

interface Guard {
  set: (key: string, dirty: boolean) => void;
  pass: () => void;
}
const Ctx = createContext<Guard>({ set: () => {}, pass: () => {} });

export function UnsavedProvider({ children }: { children: ReactNode }) {
  const dirty = useRef(new Set<string>());
  const passing = useRef(false);
  const [any, setAny] = useState(false);
  const confirm = useConfirm();

  const set = useCallback((key: string, d: boolean) => {
    if (d) dirty.current.add(key);
    else dirty.current.delete(key);
    setAny(dirty.current.size > 0);
  }, []);
  // 保存してすぐ移るとき：次の1回の移動は止めない
  const pass = useCallback(() => {
    passing.current = true;
    setTimeout(() => { passing.current = false; }, 1500);
  }, []);

  const blocker = useBlocker(({ currentLocation, nextLocation }) => {
    if (passing.current) { passing.current = false; return false; }
    if (dirty.current.size === 0) return false;
    // 同じ画面の中の移動（#見出し・?の付け替え）は止めない
    return currentLocation.pathname !== nextLocation.pathname;
  });

  useEffect(() => {
    if (blocker.state !== "blocked") return;
    let live = true;
    confirm({
      title: "保存していない変更があります",
      body: "このまま移ると、直した内容は消えます。戻って下の「保存する」を押してください。",
      ok: "保存せずに移る",
      cancel: "戻る",
    }).then((go) => {
      if (!live) return;
      if (go) {
        dirty.current.clear();
        setAny(false);
        blocker.proceed?.();
      } else blocker.reset?.();
    });
    return () => { live = false; };
    // blocker は毎回新しいので state だけ見る
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blocker.state]);

  // タブを閉じる・読み込み直すとき（ブラウザ自身の確認が出る。文は変えられない）
  useEffect(() => {
    if (!any) return;
    const onLeave = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", onLeave);
    return () => window.removeEventListener("beforeunload", onLeave);
  }, [any]);

  const value = useMemo(() => ({ set, pass }), [set, pass]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** この画面（部品）に保存していない変更があるかを知らせる。返す pass() は「保存したので次の移動は止めない」 */
export function useUnsaved(dirty: boolean) {
  const key = useId();
  const { set, pass } = useContext(Ctx);
  useEffect(() => {
    set(key, dirty);
  }, [key, dirty, set]);
  useEffect(() => () => set(key, false), [key, set]);
  return pass;
}

/** 2つの値が同じか（項目の順番・undefined の項目の違いは見ない） */
export function sameValue(a: unknown, b: unknown) {
  return stable(a) === stable(b);
}
function stable(v: unknown): string {
  return JSON.stringify(v, (_k, x) =>
    x && typeof x === "object" && !Array.isArray(x)
      ? Object.fromEntries(Object.keys(x).sort().filter((k) => x[k] !== undefined && x[k] !== null && x[k] !== "").map((k) => [k, x[k]]))
      : x,
  ) ?? "";
}

/**
 * 直したら画面の下に出る保存ボタン。
 * nav：下の入口（5つのボタン）がある画面では、その上に出す
 * sheet：材料の編集などのシートの中では、シートの下に貼りつける
 */
export function SaveBar({ show, busy, onSave, label = "保存する", note = "保存していない変更があります", nav = false, sheet = false, disabled = false }: {
  show: boolean; busy?: boolean; onSave: () => void; label?: string; note?: string; nav?: boolean; sheet?: boolean; disabled?: boolean;
}) {
  if (!show) return null;
  const inner = (
    <div className="mx-auto flex max-w-3xl items-center gap-3">
      <p className="flex-1 text-sm font-bold text-warn-strong">{note}</p>
      <button type="button" disabled={busy || disabled} onClick={onSave}
        className="rounded-xl bg-clay px-5 py-3 font-bold text-white shadow disabled:opacity-50">{busy ? "保存中…" : label}</button>
    </div>
  );
  if (sheet) return <div className="no-print sticky -bottom-5 -mx-5 mt-4 border-t border-line bg-warn-soft/95 px-5 py-3 backdrop-blur">{inner}</div>;
  return (
    <div className={`no-print fixed inset-x-0 z-40 border-t border-line bg-warn-soft/95 px-4 py-3 backdrop-blur ${nav ? "bottom-16" : "bottom-0"}`}>{inner}</div>
  );
}

/**
 * シートの下の保存ボタン。直す前も後も同じ枠・同じ高さで出し、文言と色だけ変える。
 * 以前は直したとたんに普通のボタンから SaveBar に入れ替わり、枠の高さが25pxほど変わって、打っている欄が上に動いた（2026-12-19 GPT 検証）。
 * 直していなくても保存はできる（今までどおり）
 */
export function SheetSaveBar({ dirty, busy, onSave, disabled = false, note, label = "保存する" }: {
  dirty: boolean; busy?: boolean; onSave: () => void; disabled?: boolean; note?: string; label?: string;
}) {
  return (
    <div className={`no-print sticky -bottom-5 -mx-5 mt-4 border-t px-5 py-3 backdrop-blur ${dirty ? "border-line bg-warn-soft/95" : "border-transparent bg-paper/95"}`}>
      <div className="mx-auto flex max-w-3xl items-center gap-3">
        <p className={`line-clamp-2 flex-1 text-sm ${dirty ? "font-bold text-warn-strong" : "text-muted"}`}>{note ?? (dirty ? "まだ保存していません" : "")}</p>
        <button type="button" disabled={busy || disabled} onClick={onSave}
          className="rounded-xl bg-clay px-5 py-3 font-bold text-white shadow disabled:opacity-50">{busy ? "保存中…" : label}</button>
      </div>
    </div>
  );
}
