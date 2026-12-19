// お知らせ：未入力（作り方・売価・分類など）のあるレシピと、値上がりで目標の原価率を超えたレシピ。
// チェックを付けて「まとめて解除」（値上がりは確認済み）。解除したものは「解除したものを見る」から戻せる（MASA 2026-12-19）
import { useState } from "react";
import { Link } from "react-router-dom";
import { percent } from "@shared/cost";
import { useOrgCtx } from "../../contexts/OrgContext";
import { readAlert, writeDismiss, type useNotices } from "../../hooks/useNotices";
import { dismissKinds, GAP_LABEL, GAP_ORDER, restoreKinds, type GapKind, type RecipeNotice } from "../../lib/recipeNotices";
import { errorText } from "../../lib/store";
import { Icon } from "../common/Icon";
import { ui } from "../common/ui";

type Notices = ReturnType<typeof useNotices>;
type Filter = GapKind | "alert" | null;
const PAGE = 40;

export function NoticeList({ notices }: { notices: Notices }) {
  const { orgId, uid, canEdit, seeMoney } = useOrgCtx();
  const [filter, setFilter] = useState<Filter>(null);
  const [showOff, setShowOff] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const kindsOf = (n: RecipeNotice) => (showOff ? n.dismissed : n.open);
  const gapRows = filter === "alert" ? [] : notices.all.filter((n) => kindsOf(n).length && (!filter || kindsOf(n).includes(filter)));
  const alertRows = showOff || (filter && filter !== "alert") ? [] : notices.alerts;
  const rowIds = [...alertRows.map((a) => `a:${a.id}`), ...gapRows.map((n) => `r:${n.recipe.id}`)];
  const shown = more ? rowIds : rowIds.slice(0, PAGE);
  const sel = shown.filter((id) => picked.has(id));
  const offCount = notices.all.filter((n) => n.dismissed.length).length;
  const counts = GAP_ORDER.map((k) => [k, notices.all.filter((n) => kindsOf(n).includes(k)).length] as const).filter(([, c]) => c > 0);
  const toggle = (id: string) => setPicked((cur) => { const s = new Set(cur); if (s.has(id)) s.delete(id); else s.add(id); return s; });
  const allOn = shown.length > 0 && sel.length === shown.length;
  const only = filter && filter !== "alert" ? filter : null;

  const run = async () => {
    if (!sel.length) return;
    setBusy(true);
    setMsg("");
    try {
      await Promise.all(sel.map((id) => {
        if (id.startsWith("a:")) return readAlert(orgId, id.slice(2));
        const n = notices.all.find((x) => x.recipe.id === id.slice(2));
        if (!n) return null;
        const prev = notices.dismissed.get(n.recipe.id) ?? [];
        return writeDismiss(orgId, n.recipe.id, showOff ? restoreKinds(n, prev, only) : dismissKinds(n, prev, only), uid);
      }));
      setMsg(`${sel.length}件を${showOff ? "お知らせに戻しました" : "解除しました"}。`);
      setPicked(new Set());
      setFilter(null); // 絞った項目が空になっても「この条件のお知らせはありません」で止まらないように
    } catch (e) {
      setMsg(`できませんでした：${errorText(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const chip = (on: boolean) => `shrink-0 rounded-full border px-3 py-1 text-xs ${on ? "border-clay bg-clay text-white" : "border-line bg-paper text-ink-soft"}`;
  const pick = (f: Filter) => { setFilter(f); setPicked(new Set()); };

  return (
    <section id="notices" className="scroll-mt-20 space-y-2">
      <div className="flex items-baseline gap-2">
        <h2 className="flex flex-1 items-center gap-1 text-sm font-bold text-ink-soft"><Icon name="bell" className="h-4 w-4" />{showOff ? "解除したお知らせ" : `お知らせ${notices.count ? `（${notices.count}）` : ""}`}</h2>
        {(offCount > 0 || showOff) && (
          <button type="button" className="text-xs text-clay-strong underline" onClick={() => { setShowOff(!showOff); setFilter(null); setPicked(new Set()); setMsg(""); }}>
            {showOff ? "お知らせに戻る" : `解除したものを見る（${offCount}）`}
          </button>
        )}
      </div>

      {notices.loading ? <p className="text-sm text-muted">読み込み中…</p> : !rowIds.length && !filter ? (
        <p className={`${ui.card} flex items-center gap-2 text-sm`}><span className="text-ok"><Icon name="check" /></span>{showOff ? "解除したお知らせはありません。" : "未入力のあるレシピ・値上がりはありません。"}</p>
      ) : (
        <>
          <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
            <button type="button" className={chip(!filter)} onClick={() => pick(null)}>すべて</button>
            {!showOff && seeMoney && notices.alerts.length > 0 && <button type="button" className={chip(filter === "alert")} onClick={() => pick("alert")}>値上がり {notices.alerts.length}</button>}
            {counts.map(([k, c]) => <button key={k} type="button" className={chip(filter === k)} onClick={() => pick(k)}>{GAP_LABEL[k]}が空 {c}</button>)}
          </div>

          {canEdit && shown.length > 0 && (
            <div className="sticky top-16 z-10 flex items-center gap-2 rounded-xl border border-line bg-cream/95 px-3 py-2 backdrop-blur">
              <label className="flex flex-1 items-center gap-2 text-sm">
                <input type="checkbox" className="h-5 w-5 accent-clay" checked={allOn} onChange={() => setPicked(allOn ? new Set() : new Set(shown))} />
                すべて選ぶ{sel.length ? `（${sel.length}件）` : ""}
              </label>
              <button type="button" disabled={!sel.length || busy} onClick={run} className={`${ui.primary} px-3 py-2 text-sm`}>
                {busy ? "書いています…" : showOff ? "お知らせに戻す" : only ? `「${GAP_LABEL[only]}」をまとめて解除` : "まとめて解除"}
              </button>
            </div>
          )}
          {msg && <p className="text-xs text-muted">{msg}</p>}
          {!showOff && canEdit && <p className="text-[11px] text-muted">解除すると、そのレシピのその項目はお知らせに出なくなります（お店のみんなから消えます）。入れなくてよい項目に使ってください。</p>}

          <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-paper">
            {shown.map((id) => {
              const a = id.startsWith("a:") ? alertRows.find((x) => `a:${x.id}` === id) : null;
              const n = a ? null : gapRows.find((x) => `r:${x.recipe.id}` === id);
              if (!a && !n) return null;
              const to = a ? `/recipes/${a.recipeId}` : canEdit ? `/recipes/${n!.recipe.id}/edit` : `/recipes/${n!.recipe.id}`;
              return (
                <li key={id} className={`flex items-center gap-3 px-3 py-2.5 ${a ? "bg-ng-soft" : ""}`}>
                  {canEdit && <input type="checkbox" aria-label="選ぶ" className="h-5 w-5 shrink-0 accent-clay" checked={picked.has(id)} onChange={() => toggle(id)} />}
                  <Link to={to} className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{a ? a.recipeName : n!.recipe.name || "（名前なし）"}</span>
                    {a ? (
                      <span className="block text-xs text-ng-strong">値上がり：{a.ingredientName}　原価率 {percent(a.oldRate)} → <b>{percent(a.newRate)}</b>（目標 {percent(a.target)}）</span>
                    ) : (
                      <span className="mt-0.5 flex flex-wrap gap-1">
                        {kindsOf(n!).map((k) => <span key={k} className={`rounded-full px-2 py-0.5 text-[11px] ${showOff ? "bg-sand text-muted" : "bg-warn-soft text-warn-strong"}`}>{GAP_LABEL[k]}が空</span>)}
                      </span>
                    )}
                  </Link>
                  <Icon name="chevron" className="h-4 w-4 shrink-0 text-faint" />
                </li>
              );
            })}
            {!shown.length && <li className="p-4 text-center text-sm text-muted">この条件のお知らせはありません。</li>}
          </ul>
          {!more && rowIds.length > PAGE && <button type="button" className="w-full text-sm text-clay-strong underline" onClick={() => setMore(true)}>残り{rowIds.length - PAGE}件も見る</button>}
        </>
      )}
    </section>
  );
}
