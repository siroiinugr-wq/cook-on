// ナビ（/guide）：何をしたいかをクリックで選んでいくと、使う画面とそのあとの流れが分かる（AI経理のナビと同じ形、MASA 2026-12-19）。
// 「レシピを入れる」「仕入れ値を入れる」→ どこから → 手で・画像から → 行き先の画面へ。ほかは何をしたいかを選ぶとそのまま行き先へ。
// ナビは道案内だけ（ここでは何も作らない）。道すじは lib/navTree.ts
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Icon, type IconName } from "../components/common/Icon";
import { useOrgCtx } from "../contexts/OrgContext";
import { METHOD_LABEL, NAV, navBlocked, searchNav, type NavHit, type NavKind, type NavMethod, type NavSource } from "../lib/navTree";

const KIND_ICON: Record<NavKind["key"], IconName> = { recipe: "book", price: "receipt", material: "scale", make: "printer", check: "check", setup: "settings" };
const card = "flex w-full items-center gap-3 rounded-2xl border border-line bg-paper p-4 text-left";

export function NavPage() {
  const navigate = useNavigate();
  const { canEdit, seeMoney, isAdmin } = useOrgCtx();
  const can = { edit: canEdit, money: seeMoney, admin: isAdmin };
  const [kind, setKind] = useState<NavKind | null>(null);
  const [source, setSource] = useState<NavSource | null>(null);
  const [method, setMethod] = useState<NavMethod | null>(null);
  const [query, setQuery] = useState("");
  const hits = searchNav(query);
  const pick = (h: NavHit) => { setKind(h.kind); setSource(h.source); setMethod(h.method); setQuery(""); };

  // 行き先が1つ（leaf）なら入れ方は聞かない。入れ方が1つしか無いときも、選ばせずにそれを出す
  const direct = source?.leaf ?? null;
  const has = source?.methods ?? {};
  const methods = source && !direct ? (Object.keys(METHOD_LABEL) as NavMethod[]) : [];
  const only = source && !direct && Object.keys(has).length === 1 && !source.missing ? (Object.keys(has)[0] as NavMethod) : null;
  const chosen = method ?? only;
  const leaf = direct ?? (chosen ? has[chosen] ?? null : null);
  const step = !kind ? 1 : !source ? 2 : !leaf ? 3 : 4;
  const blocked = leaf ? navBlocked(leaf, can) : null;

  const back = () => {
    if (method && !only) setMethod(null);
    else if (source) { setSource(null); setMethod(null); }
    else if (kind) setKind(null);
    else navigate(-1);
  };
  const trail = [kind?.label, source?.label, chosen && !only && !direct ? METHOD_LABEL[chosen].label : null].filter(Boolean);
  const inputKind = (k: NavKind) => k.key === "recipe" || k.key === "price";

  return (
    <div className="space-y-3">
      <div className="no-print flex items-center gap-2">
        <button type="button" onClick={back} className="-ml-2 flex items-center rounded-lg p-1.5 text-muted" aria-label="戻る"><Icon name="back" /></button>
        <h1 className="flex-1 font-serif text-2xl">ナビ</h1>
        <Link to="/" className="text-sm text-muted">レシピへ</Link>
      </div>
      {trail.length > 0 && <p className="text-xs text-muted">{trail.join(" ＞ ")}</p>}

      {step === 1 && (
        <>
          <h2 className="font-serif text-xl">何をしますか？</h2>
          <label className="flex items-center gap-2 rounded-2xl border border-line bg-paper px-3 py-2.5">
            <Icon name="search" className="h-5 w-5 shrink-0 text-clay" />
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="言葉で探す（ラベル・レシート・作り方 など）"
              className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-faint" />
          </label>
          {query.trim() ? (
            hits.length ? hits.map((h) => (
              <button key={`${h.kind.key}-${h.source.key}-${h.method ?? ""}`} type="button" className={card} onClick={() => pick(h)}>
                <span className="flex-1">
                  <span className="block text-xs text-muted">{h.kind.label}</span>
                  <b className="block">{h.source.label}{h.method ? `・${METHOD_LABEL[h.method].label}` : ""}</b>
                  <span className="text-sm text-muted">{h.source.hint}</span>
                </span>
                <Icon name="chevron" className="h-5 w-5 shrink-0 text-clay" />
              </button>
            )) : <p className="rounded-xl bg-sand px-3 py-2 text-sm text-muted">見つかりませんでした。ちがう言葉で探すか、下の項目から選んでください。</p>
          ) : NAV.map((k, i) => (<div key={k.key}>
            {i === 0 && <p className="mb-2 text-xs font-bold text-muted">入れる</p>}
            {k.key === "make" && <p className="mb-2 mt-3 text-xs font-bold text-muted">使う・確かめる・設定する</p>}
            <button type="button" className={card} onClick={() => setKind(k)}>
              <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${inputKind(k) ? "bg-clay-soft text-clay-strong" : "bg-sand text-clay"}`}>
                <Icon name={KIND_ICON[k.key]} className="h-6 w-6" />
              </span>
              <span className="flex-1"><b className={`block ${inputKind(k) ? "text-lg" : ""}`}>{k.label}</b><span className="text-sm text-muted">{k.hint}</span></span>
              <Icon name="chevron" className="h-5 w-5 shrink-0 text-clay" />
            </button>
          </div>))}
          <p className="pt-2 text-xs text-muted">慣れてきたら、下の入口から直接開けます。</p>
        </>
      )}

      {step === 2 && kind && (
        <>
          <h2 className="font-serif text-xl">{inputKind(kind) ? "どこから入れますか？" : "何をしたいですか？"}</h2>
          {kind.sources.map((s) => (
            <button key={s.key} type="button" className={card} onClick={() => setSource(s)}>
              <span className="flex-1"><b className="block">{s.label}</b><span className="text-sm text-muted">{s.hint}</span></span>
              <Icon name="chevron" className="h-5 w-5 shrink-0 text-clay" />
            </button>
          ))}
        </>
      )}

      {step === 3 && source && (
        <>
          <h2 className="font-serif text-xl">どうやって入れますか？</h2>
          {methods.map((m) => has[m] ? (
            <button key={m} type="button" className={card} onClick={() => setMethod(m)}>
              <Icon name={m === "image" ? "camera" : "list"} className="h-6 w-6 shrink-0 text-clay" />
              <span className="flex-1"><b className="block">{METHOD_LABEL[m].label}</b><span className="text-sm text-muted">{METHOD_LABEL[m].hint}</span></span>
              <Icon name="chevron" className="h-5 w-5 shrink-0 text-clay" />
            </button>
          ) : source.missing?.[m] ? (
            <div key={m} className={`${card} bg-sand text-muted`}>
              <Icon name={m === "image" ? "camera" : "list"} className="h-6 w-6 shrink-0 text-faint" />
              <span className="flex-1"><b className="block">{METHOD_LABEL[m].label}</b><span className="text-sm">{source.missing[m]}</span></span>
            </div>
          ) : null)}
        </>
      )}

      {step === 4 && leaf && (
        <section className="space-y-3 rounded-2xl border border-line bg-paper p-4">
          <h2 className="font-serif text-xl">{source?.label}{only || direct || !chosen ? "" : `・${METHOD_LABEL[chosen].label}`}</h2>
          <p className="text-ink-soft">{leaf.what}</p>
          <div>
            <p className="text-xs font-bold text-muted">このあとの流れ</p>
            <ol className="mt-1 space-y-1">
              {leaf.next.map((n, i) => (
                <li key={n} className="flex gap-2 text-sm">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-clay-soft text-xs font-bold text-clay-strong">{i + 1}</span>{n}
                </li>
              ))}
            </ol>
          </div>
          {blocked ? (
            <p className="rounded-xl bg-sand px-3 py-2 text-sm text-ink-soft">{blocked}必要ならお店の管理者に頼んでください。</p>
          ) : (
            <button type="button" onClick={() => navigate(leaf.to)} className="flex w-full items-center justify-center gap-1 rounded-xl bg-clay py-3.5 text-lg font-bold text-white">
              {leaf.button}<Icon name="chevron" className="h-5 w-5" />
            </button>
          )}
        </section>
      )}
    </div>
  );
}
