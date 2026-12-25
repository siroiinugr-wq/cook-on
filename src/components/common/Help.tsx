// 説明のポップアップ（MASA 2026-12-24「説明を分かりやすくポップアップで」「原因がわからない・アンサーがない」）
// - ScreenHelpButton：上の枠のナビの隣（枠の無い画面は見出しの右）の「？」。いまの画面の使い方とうまくいかないときの答え（中身は lib/screenHelp.ts）
// - FirstVisitHint：はじめて開いた画面で1回だけ出す一言（端末に覚える）
// - HelpTip：ボタンや欄の横の小さな「？」。押すとその操作の説明
// - ErrorNote：うまくいかなかったときの文に、なぜ・どうすれば を添える（中身は lib/errorAnswer.ts）
import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link, useLocation } from "react-router-dom";
import { errorAnswer } from "../../lib/errorAnswer";
import { screenHelpOf, type ScreenHelp } from "../../lib/screenHelp";
import { errorText } from "../../lib/store";
import { Icon } from "./Icon";

/** 下から出る説明の箱（スマホは下、広い画面は真ん中）。外を押す・Esc・×で閉じる。
 *  上の枠（backdrop-blur）の中から開いても画面いっぱいに出るよう、body の直下に置く（createPortal） */
export function Popup({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return createPortal(
    <div className="no-print fixed inset-0 z-50 flex items-end justify-center bg-ink/40 sm:items-center" role="dialog" aria-modal="true" aria-label={title} onClick={onClose}>
      <div className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-paper p-5 text-left sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-2 flex items-start gap-2">
          <h2 className="flex-1 text-lg font-bold">{title}</h2>
          <button type="button" onClick={onClose} className="-mr-2 -mt-1 rounded-lg p-1.5 text-muted" aria-label="閉じる"><Icon name="close" /></button>
        </div>
        {children}
        <button type="button" onClick={onClose} className="mt-5 w-full rounded-xl border border-line-strong py-3">閉じる</button>
      </div>
    </div>,
    document.body,
  );
}

/** 小さな「？」。押すとその操作の説明が出る */
export function HelpTip({ title, children, label }: { title: string; children: ReactNode; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen(true); }}
        aria-label={`${title}の説明`}
        className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center gap-0.5 rounded-full border border-line-strong bg-paper px-1 align-middle text-[11px] font-bold leading-none text-muted">
        ?{label && <span className="font-normal">{label}</span>}
      </button>
      {open && <Popup title={title} onClose={() => setOpen(false)}><div className="space-y-2 text-sm text-ink-soft">{children}</div></Popup>}
    </>
  );
}

function ScreenHelpBody({ help, onClose }: { help: ScreenHelp; onClose: () => void }) {
  return (
    <div className="space-y-4 text-sm">
      <p className="text-ink-soft">{help.what}</p>
      {help.steps.length > 0 && (
        <section>
          <h3 className="mb-1 text-xs font-bold text-muted">主な操作</h3>
          <ol className="list-decimal space-y-1 pl-5 text-ink-soft">{help.steps.map((s) => <li key={s}>{s}</li>)}</ol>
        </section>
      )}
      {help.troubles.length > 0 && (
        <section>
          <h3 className="mb-1 text-xs font-bold text-muted">うまくいかないとき</h3>
          <ul className="space-y-2">
            {help.troubles.map((t) => (
              <li key={t.q}>
                <details className="rounded-xl bg-sand px-3 py-2">
                  <summary className="cursor-pointer font-medium">{t.q}</summary>
                  <p className="mt-1.5 text-ink-soft">{t.a}</p>
                  {t.to && <Link to={t.to} onClick={onClose} className="mt-1.5 inline-block font-bold text-clay-strong underline underline-offset-2">{t.toLabel ?? "直す場所へ"}</Link>}
                </details>
              </li>
            ))}
          </ul>
        </section>
      )}
      <p className="text-xs text-muted">
        何をすればよいか分からないときは、上の「ナビ」でしたいことを選ぶと行き先まで案内します。{" "}
        <Link to="/guide" onClick={onClose} className="font-bold text-clay-strong underline underline-offset-2">ナビを開く</Link>
      </p>
    </div>
  );
}

/** 見出しの右の「？使い方」。この画面の説明と、うまくいかないときの答え */
export function ScreenHelpButton({ path }: { path?: string }) {
  const here = useLocation().pathname;
  const help = screenHelpOf(path ?? here);
  const [open, setOpen] = useState(false);
  if (!help) return null;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={`${help.title}の使い方`}
        className="no-print flex h-10 w-11 shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl border border-line-strong bg-paper text-muted">
        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-muted text-[11px] font-bold text-paper">?</span><span className="text-[9px] font-bold leading-none">使い方</span>
      </button>
      {open && <Popup title={`使い方：${help.title}`} onClose={() => setOpen(false)}><ScreenHelpBody help={help} onClose={() => setOpen(false)} /></Popup>}
    </>
  );
}

const SEEN_KEY = "cookon-helpSeen";
function seenList(): string[] {
  try { const v = JSON.parse(localStorage.getItem(SEEN_KEY) ?? "[]"); return Array.isArray(v) ? v : []; } catch { return []; }
}

/** はじめて開いた画面で1回だけ出す一言。「閉じる」か「使い方」を押すと、その端末では次から出さない */
export function FirstVisitHint({ path }: { path?: string }) {
  const here = useLocation().pathname;
  const help = screenHelpOf(path ?? here);
  const [seen, setSeen] = useState(seenList);
  const [open, setOpen] = useState(false);
  if (!help) return null;
  const done = () => {
    const next = [...new Set([...seenList(), help.key])];
    try { localStorage.setItem(SEEN_KEY, JSON.stringify(next)); } catch { /* 覚えられなくても閉じる */ }
    setSeen(next);
  };
  return (
    <>
      {!seen.includes(help.key) && (
        <div className="no-print mb-3 flex items-start gap-2 rounded-xl border border-clay-light bg-paper px-3 py-2 text-sm" role="note">
          <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-clay text-[11px] font-bold text-white">?</span>
          <p className="min-w-0 flex-1 text-ink-soft">
            {help.hint}上の「？」でいつでも使い方を見られます。{" "}
            <button type="button" className="font-bold text-clay-strong underline underline-offset-2" onClick={() => { setOpen(true); done(); }}>使い方を見る</button>
          </p>
          <button type="button" onClick={done} className="-mr-1 shrink-0 rounded p-0.5 text-muted" aria-label="この一言を閉じる"><Icon name="close" className="h-4 w-4" /></button>
        </div>
      )}
      {open && <Popup title={`使い方：${help.title}`} onClose={() => setOpen(false)}><ScreenHelpBody help={help} onClose={() => setOpen(false)} /></Popup>}
    </>
  );
}

/** うまくいかなかったときの文と、なぜ・どうすれば。err が空なら何も出さない */
export function ErrorNote({ err, className = "" }: { err: string | null | undefined; className?: string }) {
  if (!err) return null;
  // 英語のまま届いた文（Firestore の権限など）は、日本語の決まり文句に言い換えてから答えを探す
  const text = errorText({ message: err });
  const a = errorAnswer(`${text} ${err}`);
  return (
    <div className={`rounded-xl bg-ng-soft p-3 text-sm text-ng-strong ${className}`} role="alert">
      <p className="font-bold">{text}</p>
      <p className="mt-1.5 text-ink-soft"><span className="font-bold">なぜ：</span>{a.why}</p>
      <div className="mt-1 text-ink-soft">
        <span className="font-bold">どうすれば：</span>
        <ul className="mt-0.5 list-disc space-y-0.5 pl-5">{a.todo.map((t) => <li key={t}>{t}</li>)}</ul>
      </div>
      {a.link && <Link to={a.link.to} className="mt-2 inline-block font-bold text-clay-strong underline underline-offset-2">{a.link.label}</Link>}
    </div>
  );
}

/** 画面に出す説明は1行だけ（short）。詳しいことは横の「？」で開く（MASA 2026-12-24「細かい説明は減らしてポップアップで」）。
 *  印刷を止める赤い注意など、見逃すと困るものには使わない */
export function Note({ short, title, children, className = "" }: { short: ReactNode; title: string; children: ReactNode; className?: string }) {
  return (
    <p className={`flex items-start gap-1.5 text-xs text-muted ${className}`}>
      <span className="min-w-0 flex-1">{short}</span>
      <HelpTip title={title}>{children}</HelpTip>
    </p>
  );
}
