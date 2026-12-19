// ログイン画面：Google／メールアドレス、「初めての方はこちら」で新規登録、パスワードの再設定（AI経理と同じ流れ）
import { useState } from "react";
import {
  GoogleAuthProvider, createUserWithEmailAndPassword, sendEmailVerification,
  sendPasswordResetEmail, signInWithEmailAndPassword, signInWithPopup,
} from "firebase/auth";
import { auth } from "../lib/firebase";
import { authMessage, verifyLinkSettings } from "../lib/authMessages";
import { readInvite } from "../lib/invite";
import { Icon } from "../components/common/Icon";
import { brandLogo, useBranding } from "../hooks/useBranding";

type Mode = "in" | "up" | "reset";

const RULES = [
  { label: "8文字以上", ok: (p: string) => p.length >= 8 },
  { label: "英字を含む", ok: (p: string) => /[a-zA-Z]/.test(p) },
  { label: "数字を含む", ok: (p: string) => /[0-9]/.test(p) },
];

export function LoginPage() {
  // 自社ドメインで開かれたときは、その店舗のロゴと名前で出す（ホワイトラベル）
  const brand = useBranding(null);
  const [mode, setMode] = useState<Mode>("in");
  const [email, setEmail] = useState("");
  const [pass, setPass] = useState("");
  const [pass2, setPass2] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [info, setInfo] = useState("");
  const invited = !!readInvite();

  const go = (m: Mode) => {
    setMode(m);
    setErr("");
    setInfo("");
  };

  async function withGoogle() {
    if (!auth) return;
    setErr("");
    setBusy(true);
    try {
      await signInWithPopup(auth, new GoogleAuthProvider());
    } catch (e) {
      console.error("Google login failed", e);
      setErr(authMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    if (!auth) return;
    setErr("");
    setInfo("");
    if (mode === "up") {
      if (pass !== pass2) return setErr("パスワードが一致しません。");
      if (!RULES.every((r) => r.ok(pass))) return setErr("パスワードは8文字以上で、英字と数字を含めてください。");
    }
    setBusy(true);
    try {
      if (mode === "reset") {
        await sendPasswordResetEmail(auth, email.trim());
        setMode("in");
        setInfo("再設定用のメールを送りました。届かない場合は迷惑メールもご確認ください。");
      } else if (mode === "up") {
        // 登録するとそのままログイン状態になり、メール確認の画面に切り替わる
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), pass);
        await sendEmailVerification(cred.user, verifyLinkSettings());
      } else {
        await signInWithEmailAndPassword(auth, email.trim(), pass);
      }
    } catch (e) {
      console.error("email auth failed", e);
      setErr(authMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const input = "w-full rounded-xl border border-line-strong bg-paper px-4 py-3";
  const canSubmit = !busy && !!email.trim() && (mode === "reset" || !!pass) && (mode !== "up" || !!pass2);

  return (
    <div className="flex min-h-screen items-center justify-center bg-cream p-6">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center gap-3 text-center">
          {brandLogo(brand)
            ? <img src={brandLogo(brand)!} alt="" className="h-16 w-16 rounded-2xl object-contain" />
            : <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-clay text-white"><Icon name="bowl" className="h-8 w-8" /></span>}
          <h1 className="font-serif text-3xl">{brand.appName}</h1>
          <p className="text-sm text-ink-soft">
            {mode === "up" ? "メールアドレスでアカウントを作ります" : mode === "reset" ? "パスワードの再設定" : "レシピと原価、食品表示をひとつに。"}
          </p>
        </div>

        {invited && mode !== "reset" && (
          <p className="mb-3 rounded-xl bg-clay-soft p-3 text-sm text-clay-strong">
            招待を受け取っています。ログイン（はじめての方は登録）すると、参加の画面に進みます。
          </p>
        )}

        <div className="space-y-4 rounded-2xl border border-line bg-paper p-6">
          {mode !== "reset" && (
            <>
              <button onClick={withGoogle} disabled={busy}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-line-strong bg-paper py-3 font-medium disabled:opacity-50">
                <span className="font-bold text-clay">G</span>
                {mode === "up" ? "Googleで登録" : "Googleでログイン"}
              </button>
              <div className="flex items-center gap-3">
                <span className="h-px flex-1 bg-line" />
                <span className="text-xs text-faint">または</span>
                <span className="h-px flex-1 bg-line" />
              </div>
            </>
          )}

          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="メールアドレス" autoComplete="email" className={input} />
          {mode !== "reset" && (
            <PasswordInput key={`p-${mode}`} value={pass} onChange={setPass} placeholder="パスワード" name="パスワード"
              autoComplete={mode === "up" ? "new-password" : "current-password"} className={input}
              onEnter={() => mode === "in" && canSubmit && submit()} />
          )}
          {mode === "up" && (
            <>
              <PasswordInput key={`p2-${mode}`} value={pass2} onChange={setPass2} placeholder="パスワード（確認）" name="確認用のパスワード" autoComplete="new-password" className={input} />
              <ul className="space-y-1 rounded-xl bg-sand p-3 text-xs text-muted">
                {RULES.map((r) => (
                  <li key={r.label} className={`flex items-center gap-1 ${r.ok(pass) ? "text-ok" : ""}`}>
                    {r.ok(pass) ? <Icon name="check" className="h-3.5 w-3.5" /> : <span className="w-3.5 text-center">・</span>}{r.label}
                  </li>
                ))}
              </ul>
            </>
          )}

          {err && <p className="rounded-xl bg-ng/10 p-3 text-sm text-ng">{err}</p>}
          {info && <p className="rounded-xl bg-sand p-3 text-sm text-ok">{info}</p>}

          <button onClick={submit} disabled={!canSubmit} className="w-full rounded-xl bg-clay py-3 font-bold text-white disabled:bg-line-strong">
            {busy ? "処理中…" : mode === "up" ? "アカウントを作る" : mode === "reset" ? "再設定メールを送る" : "メールアドレスでログイン"}
          </button>

          <div className="flex justify-between text-sm">
            {mode === "in" ? (
              <>
                <button onClick={() => go("up")} className="font-medium text-clay-strong underline">初めての方はこちら</button>
                <button onClick={() => go("reset")} className="text-muted underline">パスワードを忘れた</button>
              </>
            ) : (
              <button onClick={() => go("in")} className="text-muted underline">ログイン画面に戻る</button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * パスワードの欄。右端の目のボタンで、この欄だけ見える／隠すを切り替える（スマホで打ち間違いを確かめる。2026-12-19 MASA）。
 * 初めは隠す。画面（ログイン・新規登録）を切り替えると key で作り直して隠れた状態に戻る。
 * ボタンは type="button"（送信しない）。切り替えても値とカーソルの位置はそのまま（同じ input の type だけ変える）
 */
function PasswordInput({ value, onChange, placeholder, name, autoComplete, className, onEnter }: {
  value: string; onChange: (v: string) => void; placeholder: string; name: string; autoComplete: string; className: string; onEnter?: () => void;
}) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input type={show ? "text" : "password"} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={name}
        autoComplete={autoComplete} autoCapitalize="none" autoCorrect="off" spellCheck={false} className={`${className} pr-12`}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) onEnter?.(); }} />
      <button type="button" onClick={() => setShow((v) => !v)} aria-pressed={show} aria-label={`${name}を${show ? "隠す" : "表示する"}`}
        onMouseDown={(e) => e.preventDefault()} // 押してもカーソルが欄から外れないように
        className="absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-r-xl text-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-clay">
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" />
          {show && <path d="M4 4l16 16" />}
        </svg>
      </button>
    </div>
  );
}
