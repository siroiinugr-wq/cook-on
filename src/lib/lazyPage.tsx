// 画面ごとにプログラムを分けて、開いたときに読む（2026-12-24。以前は全部の画面を最初に1つのファイルで読んでいた）。
// - 最初の画面が落ち着いたら、残りの画面を裏で1つずつ読んでおく（押したときに待たせない・作業モードの途中で電波が切れても開ける）
// - 画面を開いたまま新しい版が公開されると、前の版のファイルはもう無い。そのときは1回だけ読み込み直して新しい版で開く
import { lazy, type ComponentType, type LazyExoticComponent } from "react";

const RELOADED = "cookon-chunkReload";
/** この時間のうちに2回目の失敗なら、読み込み直しても直らない（電波が無いなど）ので止める */
const RELOAD_GAP_MS = 20_000;

const loaders: (() => Promise<unknown>)[] = [];

/** 前の版のファイルが無くなって読めなかったとき、1回だけ読み込み直す。読み込み直すなら true */
function reloadOnce(): boolean {
  try {
    if (Date.now() - Number(sessionStorage.getItem(RELOADED) ?? 0) < RELOAD_GAP_MS) return false;
    sessionStorage.setItem(RELOADED, String(Date.now()));
  } catch {
    return false; // 印を残せないと、読み込み直しをくり返すかもしれない
  }
  location.reload();
  return true;
}

/** `lazyPage(() => import("./pages/XPage"), "XPage")`：名前付きで書き出した画面を、開いたときに読む */
export function lazyPage<K extends string, M extends Record<K, ComponentType<any>>>(load: () => Promise<M>, name: K): LazyExoticComponent<M[K]> {
  loaders.push(load);
  return lazy(async () => {
    try {
      return { default: (await load())[name] };
    } catch (e) {
      if (navigator.onLine !== false && reloadOnce()) return new Promise<never>(() => undefined); // 読み込み直すまで「読み込み中」のまま
      console.error(e);
      throw new Error("画面を読み込めませんでした。電波の良い場所で、もう一度お試しください。");
    }
  });
}

let started = false;
/** 残りの画面を裏で読む。通信量を抑える設定の端末では読まない */
export function preloadPages() {
  if (started) return;
  started = true;
  if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return;
  setTimeout(async () => {
    for (const load of loaders) {
      // 失敗しても、その画面を開いたときにもう一度読む
      await load().catch(() => undefined);
    }
  }, 2500);
}
