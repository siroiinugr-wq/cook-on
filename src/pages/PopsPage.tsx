// 店頭のポップ（品名・英語の品名・説明・値段のカード）を作って印刷する（2026-12-16 MASA）。
// 名刺サイズ（91×55mm）が基本で、A4 に10枚並べて刷れる。ほかの大きさ（A6・はがき・A5・自由な大きさ）も選べる。
// 説明と英語の品名はレシピの pop に任意で持ち、AI が名前と材料から下書きできる（draftPops、5品で1クレジット）。
// 値段は売価（税抜）を税込に直して出す（お客さまに見せる値段は総額表示。shared/pop.ts の popPriceYen だけで決める）。
// 印刷はラベルと同じ部品（SheetPrint・テスト印刷・ずれ直し）
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { popDraftCredits, POP_DRAFT_MAX } from "@shared/credits";
import {
  DEFAULT_POP_STYLE, parsePopPrice, popPaperOf, popPriceText, popPriceYen, POP_BORDERS, POP_FONTS, POP_LIMITS, POP_PAPERS, POP_PRICE_FORMATS,
  sanitizePop, type PopStyle,
} from "@shared/pop";
import type { Recipe } from "@shared/types";
import { useOrgCtx } from "../contexts/OrgContext";
import { useCol } from "../hooks/useData";
import { call, newRequestId } from "../lib/store";
import { popPng, popSvg, saveBlob, layoutPop, type PopData } from "../lib/popImage";
import { PageHead } from "../components/common/Layout";
import { Icon } from "../components/common/Icon";
import { ui } from "../components/common/ui";
import { NumInput } from "../components/common/NumInput";
import { CostTag } from "../components/common/CreditBadge";
import { useCreditAction } from "../components/common/useCreditAction";
import { PaperPicker, SheetPrint, sheetSlots, usePrintAdjust, usePrinting } from "../components/label/LabelSheet";
import { PrintHelp } from "../components/label/PrintHelp";
import { LabelItemPicker } from "../components/label/LabelItemPicker";
import { PopCard } from "../components/pop/PopCard";

/** 1品の行。name・nameEn・description・price は画面で直した値（price は税込の円） */
interface Row { recipeId: string; count: number; name: string; nameEn: string; description: string; price: number | null }
interface Draft { recipeId: string; nameEn: string; description: string }

const PAPER_KEY = "cookon-popPaper";
const STYLE_KEY = "cookon-popStyle";
const read = <T,>(k: string, def: T): T => { try { const v = localStorage.getItem(k); return v ? { ...def, ...JSON.parse(v) } : def; } catch { return def; } };
const keep = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 覚えられなくても使える */ } };
const fileName = (s: string) => (s.replace(/[\\/:*?"<>|\s]+/g, "_").slice(0, 40) || "pop") + "_ポップ";
const inputSm = "rounded-lg border border-line-strong bg-paper px-2 py-1.5 text-sm";
const input = `w-full ${inputSm}`;

export function PopsPage() {
  const { orgId, org, canEdit, canRun, recipesPath } = useOrgCtx();
  const [params] = useSearchParams();
  const all = useCol<Recipe>(recipesPath);
  const recipes = useMemo(() => all.list.filter((r) => !(r as { archived?: boolean }).archived).map((r) => r as Recipe).sort((a, b) => a.name.localeCompare(b.name, "ja")), [all.list]);
  const byId = useMemo(() => new Map(all.list.map((r) => [r.id, r as Recipe])), [all.list]);
  const [added, setAdded] = useState<string[]>(() => (params.get("add") ? [params.get("add")!] : []));
  // 画面で直した値（レシピから読んだ値の上書き）。レシピが読み込まれる前に足した品もあるので、行は表示のときに作る
  const [edits, setEdits] = useState<Record<string, Partial<Row>>>({});
  const [paperId, setPaperId] = useState(() => { try { return localStorage.getItem(PAPER_KEY) ?? POP_PAPERS[0].id; } catch { return POP_PAPERS[0].id; } });
  const [style, setStyleState] = useState<PopStyle>(() => read(STYLE_KEY, DEFAULT_POP_STYLE));
  const [start, setStart] = useState(1);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const { printing, test, print, printTest } = usePrinting();
  const [adjust, setAdjust] = usePrintAdjust();
  const run = useCreditAction(org.credits);
  const paper = popPaperOf(paperId);
  const setStyle = (p: Partial<PopStyle>) => setStyleState((cur) => { const next = { ...cur, ...p }; keep(STYLE_KEY, next); return next; });
  const pickPaper = (id: string) => { setPaperId(id); try { localStorage.setItem(PAPER_KEY, id); } catch { /* 同上 */ } };

  const rows: (Row & { recipe: Recipe })[] = useMemo(() => added.flatMap((id) => {
    const r = byId.get(id);
    if (!r) return [];
    const base: Row = { recipeId: id, count: 1, name: r.name, nameEn: r.pop?.nameEn ?? "", description: r.pop?.description ?? "", price: popPriceYen(r, org.settings as { sellTaxRate?: unknown }) };
    return [{ ...base, ...edits[id], recipe: r }];
  }), [added, byId, edits, org.settings]);
  const setRow = (id: string, p: Partial<Row>) => setEdits((cur) => ({ ...cur, [id]: { ...cur[id], ...p } }));
  const dataOf = (r: Row): PopData => ({ name: r.name, nameEn: r.nameEn, description: r.description, price: popPriceText(r.price, style.priceFormat) + (style.taxNote && r.price ? "(税込)" : "") });
  // レシピに覚えた内容と違う品（「レシピに覚える」の対象）
  const changed = rows.filter((r) => {
    const now = sanitizePop({ nameEn: r.nameEn, description: r.description });
    const was = sanitizePop(r.recipe.pop);
    return (now?.nameEn ?? "") !== (was?.nameEn ?? "") || (now?.description ?? "") !== (was?.description ?? "");
  });
  const empty = rows.filter((r) => !r.description.trim() || !r.nameEn.trim());
  const aiOk = canRun("popDraft");

  async function draft(targets: (Row & { recipe: Recipe })[], overwrite: boolean) {
    const list = targets.slice(0, POP_DRAFT_MAX);
    if (!list.length) return;
    setBusy(true);
    setMsg("");
    try {
      const r = await run({
        title: list.length === 1 ? `「${list[0].name}」のポップをAIで下書き` : `${list.length}品のポップをAIで下書き`,
        credits: popDraftCredits(list.length),
        detail: "名前と材料から、説明（2〜3行）と英語の品名を考えます。",
        exec: () => call<{ drafts: Draft[] }>("draftPops", { orgId, recipeIds: list.map((x) => x.recipeId), requestId: newRequestId() }),
      });
      if (!r) return;
      setEdits((cur) => {
        const next = { ...cur };
        for (const d of r.drafts) {
          const row = rows.find((x) => x.recipeId === d.recipeId);
          if (!row) continue;
          next[d.recipeId] = {
            ...next[d.recipeId],
            ...(overwrite || !row.description.trim() ? { description: d.description } : {}),
            ...(overwrite || !row.nameEn.trim() ? { nameEn: d.nameEn } : {}),
          };
        }
        return next;
      });
      setMsg(`${r.drafts.length}品の下書きを入れました。言い回しを直してから「レシピに覚える」を押すと、次からこの文で始まります。`);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function remember() {
    setBusy(true);
    setMsg("");
    try {
      await call("setRecipePop", { orgId, rows: changed.map((r) => ({ recipeId: r.recipeId, pop: { nameEn: r.nameEn, description: r.description } })) });
      // 覚えた分は画面の上書きを外す（レシピの値がそのまま出る）
      setEdits((cur) => Object.fromEntries(Object.entries(cur).map(([id, e]) => {
        const { nameEn: _n, description: _d, ...rest } = e;
        return [id, rest];
      })));
      setMsg(`${changed.length}品の説明と英語の品名をレシピに覚えました。`);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function exportOne(r: Row, kind: "png" | "svg") {
    try {
      const d = dataOf(r);
      const blob = kind === "png" ? await popPng(d, paper.w, paper.h, style) : await popSvg(d, paper.w, paper.h, style);
      await saveBlob(blob, `${fileName(r.name)}.${kind}`);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "書き出せませんでした");
    }
  }

  const printItems = rows.flatMap((r) => Array.from({ length: Math.max(0, r.count) }, () => dataOf(r)));
  const unused = recipes.filter((r) => !added.includes(r.id));
  const priceUnit = style.priceFormat === "yen" ? "yen" : "円";

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4">
      <div className="no-print space-y-4">
        <PageHead title="ポップを作る" back={params.get("add") ? `/recipes/${params.get("add")}` : "/"} />
        <p className="text-xs text-muted">
          ショーケースや棚に置く、品名・英語の品名・説明・値段のカードです。名刺サイズなら A4 に10枚並べて刷れます（市販の名刺用紙か、普通紙に刷って切り取り線で切る）。
          説明と英語の品名は「レシピに覚える」を押すと、次からその文で始まります。
        </p>

        <section className={`${ui.card} space-y-3`}>
          {rows.length === 0 && <p className="text-sm text-muted">下の欄でレシピを探して足してください。</p>}
          {rows.map((r) => {
            const over = layoutPop(dataOf(r), paper.w, paper.h, style).overflow;
            return (
              <div key={r.recipeId} className="space-y-2 border-b border-line pb-3 last:border-0">
                <div className="flex items-center gap-2">
                  <input className={`${inputSm} min-w-0 flex-1 font-bold`} value={r.name} aria-label="品名" onChange={(e) => setRow(r.recipeId, { name: e.target.value })} />
                  <NumInput className={`${inputSm} w-14 text-right`} decimal={false} value={r.count} fallback={0} onValue={(n) => setRow(r.recipeId, { count: Math.min(100, n ?? 0) })} />
                  <span className="text-sm text-muted">枚</span>
                  <button className="rounded-lg p-1 text-muted" aria-label="外す" onClick={() => setAdded((cur) => cur.filter((x) => x !== r.recipeId))}><Icon name="close" className="h-4 w-4" /></button>
                </div>
                <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
                  <div className="space-y-2">
                    <label className="block space-y-1"><span className={ui.label}>説明（改行した所で行が分かれます）</span>
                      <textarea className={`${input} h-20`} maxLength={POP_LIMITS.description} value={r.description} placeholder="例：りんごの酸味とバターの香りが&#10;しっとりした生地に広がるケーキ" onChange={(e) => setRow(r.recipeId, { description: e.target.value })} /></label>
                    <div className="grid grid-cols-[1fr_8rem] gap-2">
                      <label className="space-y-1"><span className={ui.label}>英語の品名</span>
                        <input className={input} maxLength={POP_LIMITS.nameEn} value={r.nameEn} placeholder="Baked Apple Cake" onChange={(e) => setRow(r.recipeId, { nameEn: e.target.value })} /></label>
                      <label className="space-y-1"><span className={ui.label}>値段（税込・{priceUnit}）</span>
                        <input className={input} inputMode="numeric" value={r.price ?? ""} placeholder="未定" onChange={(e) => setRow(r.recipeId, { price: parsePopPrice(e.target.value) })} /></label>
                    </div>
                    {r.recipe.sellingPrice ? <p className="text-[11px] text-muted">値段は売価（税抜 {Math.round(r.recipe.sellingPrice).toLocaleString()}円）に消費税を足した税込です。お客さまに見せる値段は税込で書く決まり（総額表示）です。</p> : null}
                    <div className="flex flex-wrap items-center gap-1.5">
                      {aiOk && (
                        <button className="inline-flex items-center gap-1 rounded-lg border border-clay/40 bg-clay-soft px-2 py-1 text-xs text-clay-strong disabled:opacity-50" disabled={busy} onClick={() => draft([r], true)}>
                          <Icon name="sparkle" className="h-3.5 w-3.5" />AIで下書き<CostTag credits={popDraftCredits(1)} />
                        </button>
                      )}
                      <button className="inline-flex items-center gap-1 rounded-lg border border-line-strong bg-paper px-2 py-1 text-xs text-ink-soft" onClick={() => exportOne(r, "png")}><Icon name="download" className="h-3.5 w-3.5" />PNG</button>
                      <button className="inline-flex items-center gap-1 rounded-lg border border-line-strong bg-paper px-2 py-1 text-xs text-ink-soft" onClick={() => exportOne(r, "svg")}><Icon name="download" className="h-3.5 w-3.5" />SVG</button>
                    </div>
                    {over && <p className="text-xs text-ng">説明が長くて入りきりません。文を短くするか、大きい用紙にしてください。</p>}
                  </div>
                  <div className="flex items-start justify-center rounded-xl bg-sand p-3 sm:w-72">
                    <div className="w-full shadow-sm"><PopCard d={dataOf(r)} w={paper.w} h={paper.h} style={style} fluid /></div>
                  </div>
                </div>
              </div>
            );
          })}
          <LabelItemPicker recipes={unused} onRecipe={(r) => setAdded((cur) => [...cur, r.id])} />
          {rows.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {aiOk && empty.length > 0 && (
                <button className="inline-flex items-center gap-1 rounded-xl border border-clay/40 bg-clay-soft px-3 py-2 text-sm text-clay-strong disabled:opacity-50" disabled={busy} onClick={() => draft(empty, false)}>
                  <Icon name="sparkle" className="h-4 w-4" />空の欄をAIで下書き（{Math.min(empty.length, POP_DRAFT_MAX)}品）<CostTag credits={popDraftCredits(empty.length)} />
                </button>
              )}
              {canEdit && changed.length > 0 && (
                <button className={`${ui.secondary} !py-2 text-sm`} disabled={busy} onClick={remember}>説明と英語の品名をレシピに覚える（{changed.length}品）</button>
              )}
            </div>
          )}
          {msg && <p className="text-sm text-ink-soft">{msg}</p>}
        </section>

        <section className={`${ui.card} space-y-3`}>
          <p className="text-sm font-bold">見た目</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <label className="space-y-1"><span className={ui.label}>枠</span>
              <select className={input} value={style.border} onChange={(e) => setStyle({ border: e.target.value as PopStyle["border"] })}>{POP_BORDERS.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</select></label>
            <label className="space-y-1"><span className={ui.label}>字</span>
              <select className={input} value={style.font} onChange={(e) => setStyle({ font: e.target.value as PopStyle["font"] })}>{POP_FONTS.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</select></label>
            <label className="space-y-1"><span className={ui.label}>値段の書き方</span>
              <select className={input} value={style.priceFormat} onChange={(e) => setStyle({ priceFormat: e.target.value as PopStyle["priceFormat"] })}>{POP_PRICE_FORMATS.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</select></label>
          </div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-clay" checked={style.taxNote} onChange={(e) => setStyle({ taxNote: e.target.checked })} />値段のあとに「(税込)」と書く</label>
          <p className="text-xs text-muted">見た目はこの端末に覚えます。</p>
        </section>

        <section className={`${ui.card} space-y-2`}>
          <label className="block space-y-1"><span className={ui.label}>用紙</span>
            <PaperPicker paperId={paper.id} papers={POP_PAPERS} onChange={pickPaper} customSize={["91", "55"]} customHint="幅×高さを mm で" /></label>
          {paper.sheet && (
            <>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-clay" checked={style.cutGuide} onChange={(e) => setStyle({ cutGuide: e.target.checked })} />普通紙に刷って切るので、薄い切り取り線を入れる</label>
              <label className="flex items-center gap-2 text-sm">何枚目から
                <select className={`${inputSm} w-20`} value={start} onChange={(e) => setStart(Number(e.target.value))}>
                  {Array.from({ length: sheetSlots(paper) }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
                </select>
                <span className="text-xs text-muted">使いかけの名刺用紙の続きに刷るとき（左上から右へ数えます）</span>
              </label>
            </>
          )}
          <button disabled={!printItems.length} className={`w-full ${ui.primary} flex items-center justify-center gap-2`} onClick={print}>
            <Icon name="printer" />{printItems.length ? `${printItems.length}枚を印刷する` : "品を足すと印刷できます"}
          </button>
          <PrintHelp paper={paper} adjust={adjust} onAdjust={setAdjust} onTest={printTest} />
        </section>
      </div>

      {printing && (
        <SheetPrint items={printItems} paper={paper} start={start} adjust={adjust} test={test}
          render={(d) => <PopCard d={d} w={paper.w} h={paper.h} style={style} guide={!!paper.sheet && style.cutGuide} />} />
      )}
    </div>
  );
}
