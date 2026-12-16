// 店頭のポップ（品名・英語の品名・説明・値段のカード）を作って印刷する（2026-12-16 MASA）。
// 名刺サイズ（91×55mm）が基本で、A4 に10枚並べて刷れる。ほかの大きさ（A6・はがき・A5・自由な大きさ）も選べる。
// 説明と英語の品名はレシピの pop に任意で持ち、AI が名前と材料から下書きできる（draftPops、5品で1クレジット）。
// 値段は売価（税抜）を税込に直して出す（お客さまに見せる値段は総額表示。shared/pop.ts の popPriceYen だけで決める）。
// 印刷はラベルと同じ部品（SheetPrint・テスト印刷・ずれ直し）
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { popDraftCredits, POP_DRAFT_MAX } from "@shared/credits";
import {
  DEFAULT_POP_STYLE, parsePopPrice, popPaperOf, popPriceText, popPriceYen, POP_BORDERS, POP_FONTS, POP_LIMITS, POP_PAPERS, POP_PRICE_FORMATS,
  sanitizePop, type PopStyle,
} from "@shared/pop";
import type { Recipe } from "@shared/types";
import { useOrgCtx } from "../contexts/OrgContext";
import { useCol } from "../hooks/useData";
import { call, newId, newRequestId, removeDoc, saveDoc } from "../lib/store";
import { toMatchKey } from "@shared/matchKey";
import { useConfirm } from "../components/common/ConfirmDialog";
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
/** よく使うポップのセット organizations/{orgId}/popSets/{id}（品・枚数・品名と値段を直した分・見た目・用紙） */
interface SetRow { recipeId: string; count: number; name?: string; price?: number | null }
interface PopSet { id: string; name: string; rows: SetRow[]; style?: Partial<PopStyle>; paper?: string }
/** この端末に残す作業中の内容（画面を離れても、次に開くと続きから） */
interface WorkState { added: string[]; edits: Record<string, Partial<Row>>; setId: string | null; setName: string }

const workKey = (orgId: string) => `cookon-popDraft:${orgId}`;
function readWork(orgId: string, add: string | null): WorkState {
  let w: WorkState = { added: [], edits: {}, setId: null, setName: "" };
  try { const v = localStorage.getItem(workKey(orgId)); if (v) w = { ...w, ...JSON.parse(v) }; } catch { /* 読めなければ空から */ }
  if (add && !w.added.includes(add)) w = { ...w, added: [...w.added, add] };
  return w;
}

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
  const [work0] = useState(() => readWork(orgId, params.get("add")));
  const [added, setAdded] = useState<string[]>(work0.added);
  // 画面で直した値（レシピから読んだ値の上書き）。レシピが読み込まれる前に足した品もあるので、行は表示のときに作る
  const [edits, setEdits] = useState<Record<string, Partial<Row>>>(work0.edits);
  const [setId, setSetId] = useState<string | null>(work0.setId);
  const [setName, setSetName] = useState(work0.setName);
  const sets = useCol<Omit<PopSet, "id">>(`organizations/${orgId}/popSets`);
  const confirm = useConfirm();
  // 作業中の内容はこの端末に残す（選んだ品・枚数・直した品名と値段・呼び出したセット）
  useEffect(() => keep(workKey(orgId), { added, edits, setId, setName }), [orgId, added, edits, setId, setName]);
  const [saveState, setSaveState] = useState<"" | "saving" | "saved" | "error">("");
  const sent = useRef("");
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
    const base: Row = { recipeId: id, count: 1, name: r.name, nameEn: r.pop?.nameEn ?? "", description: r.pop?.description ?? "", price: popPriceYen(r, org.settings) };
    return [{ ...base, ...edits[id], recipe: r }];
  }), [added, byId, edits, org.settings]);
  const setRow = (id: string, p: Partial<Row>) => setEdits((cur) => ({ ...cur, [id]: { ...cur[id], ...p } }));
  const dataOf = (r: Row): PopData => ({ name: r.name, nameEn: r.nameEn, description: r.description, price: popPriceText(r.price, style.priceFormat) + (style.taxNote && r.price ? "(税込)" : "") });
  // レシピに保存した内容と違う品（自動で保存する）
  const changed = rows.filter((r) => {
    const now = sanitizePop({ nameEn: r.nameEn, description: r.description });
    const was = sanitizePop(r.recipe.pop);
    return (now?.nameEn ?? "") !== (was?.nameEn ?? "") || (now?.description ?? "") !== (was?.description ?? "");
  });
  // 説明と英語の品名は、打ち終わって少し待ったらレシピに保存する（setRecipePop。版は上げない）
  const pending = JSON.stringify(changed.map((r) => [r.recipeId, r.nameEn, r.description]));
  useEffect(() => {
    if (!canEdit || !changed.length || pending === sent.current) return;
    const t = setTimeout(async () => {
      sent.current = pending;
      setSaveState("saving");
      try {
        await call("setRecipePop", { orgId, rows: changed.map((r) => ({ recipeId: r.recipeId, pop: { nameEn: r.nameEn, description: r.description } })) });
        setSaveState("saved");
      } catch {
        sent.current = "";
        setSaveState("error");
      }
    }, 1200);
    return () => clearTimeout(t);
    // changed は pending と同じ中身なので、pending だけを見る
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, canEdit, orgId]);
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
      setMsg(`${r.drafts.length}品の下書きを入れました。直した文もそのままレシピに保存されます。`);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  /** 今の品・枚数・直した品名と値段・見た目・用紙を、よく使うセットとして保存する（同じ店のみんなが呼び出せる） */
  async function saveSet(asNew: boolean) {
    if (!rows.length) return;
    const name = setName.trim() || rows.map((r) => r.name).slice(0, 3).join("・").slice(0, 40);
    const id = !asNew && setId ? setId : newId(`organizations/${orgId}/popSets`);
    const setRows: SetRow[] = rows.slice(0, 60).map((r) => {
      const e = edits[r.recipeId] ?? {};
      return { recipeId: r.recipeId, count: r.count, ...(e.name !== undefined && e.name !== r.recipe.name ? { name: e.name.slice(0, 60) } : {}), ...("price" in e ? { price: e.price ?? null } : {}) };
    });
    try {
      await saveDoc(`organizations/${orgId}/popSets/${id}`, { name: name.slice(0, 40), rows: setRows, style, paper: paper.id }, { merge: false });
      setSetId(id);
      setSetName(name);
      setMsg(`「${name}」を保存しました。次から上の一覧で呼び出せます。`);
    } catch {
      setMsg("保存できませんでした。");
    }
  }
  function loadSet(s: PopSet) {
    setAdded(s.rows.map((r) => r.recipeId));
    setEdits(Object.fromEntries(s.rows.map((r) => [r.recipeId, { count: r.count, ...(r.name ? { name: r.name } : {}), ...("price" in r ? { price: r.price ?? null } : {}) }])));
    if (s.style) setStyle(s.style);
    if (s.paper) pickPaper(s.paper);
    setSetId(s.id);
    setSetName(s.name);
    setMsg("");
  }
  async function dropSet(s: PopSet) {
    if (!(await confirm({ title: `「${s.name}」を消しますか？`, body: "レシピと、レシピに保存した説明・英語の品名は消えません。", ok: "消す" }))) return;
    await removeDoc(`organizations/${orgId}/popSets/${s.id}`);
    if (setId === s.id) setSetId(null);
  }
  async function clearAll() {
    if (!(await confirm({ title: "並べた品をすべて外しますか？", body: "レシピに保存した説明・英語の品名は消えません。", ok: "すべて外す" }))) return;
    setAdded([]);
    setEdits({});
    setSetId(null);
    setSetName("");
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
          説明と英語の品名はレシピに自動で保存し、並べた品はこの端末に残ります。
        </p>

        {sets.list.length > 0 && <PopSetList sets={sets.list as PopSet[]} current={setId} canEdit={canEdit} onLoad={loadSet} onDrop={dropSet} nameOf={(id) => byId.get(id)?.name ?? "（消したレシピ）"} />}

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
              <button className="ml-auto text-xs text-muted underline" onClick={clearAll}>すべて外す</button>
            </div>
          )}
          {rows.length > 0 && (
            <p className="text-xs text-muted">
              {canEdit
                ? <>説明と英語の品名は、打つとレシピに自動で保存します{saveState === "saving" ? "（保存中…）" : saveState === "saved" && !changed.length ? "（保存しました）" : saveState === "error" ? "" : ""}。並べた品・枚数・品名と値段の直しはこの端末に残り、次に開くと続きから始まります。</>
                : "説明・品名・値段の直しはこの端末だけに残ります（レシピに保存するには編集できる役割が要ります）。"}
              {saveState === "error" && <span className="text-ng"> レシピに保存できませんでした。通信を確かめてください。</span>}
            </p>
          )}
          {msg && <p className="text-sm text-ink-soft">{msg}</p>}
        </section>

        {canEdit && rows.length > 0 && (
          <section className={`${ui.card} space-y-2`}>
            <p className="text-sm font-bold">よく使うセットとして保存</p>
            <p className="text-xs text-muted">「焼き菓子の棚」「冬のケーキ」のように、品・枚数・見た目・用紙をまとめて保存すると、お店のみんなが次から呼び出せます。</p>
            <input className={input} maxLength={40} placeholder={rows.map((r) => r.name).slice(0, 3).join("・")} value={setName} onChange={(e) => setSetName(e.target.value)} />
            <div className="flex flex-wrap gap-2">
              {setId && sets.list.some((x) => x.id === setId) && <button className={`${ui.primary} !py-2 text-sm`} onClick={() => saveSet(false)}>上書き保存</button>}
              <button className={`${setId ? ui.secondary : ui.primary} !py-2 text-sm`} onClick={() => saveSet(true)}>{setId ? "別のセットとして保存" : "保存する"}</button>
            </div>
          </section>
        )}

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

/** よく使うポップのセットの一覧（名前・中の品で探せる） */
function PopSetList({ sets, current, canEdit, onLoad, onDrop, nameOf }: {
  sets: PopSet[]; current: string | null; canEdit: boolean;
  onLoad: (s: PopSet) => void; onDrop: (s: PopSet) => void; nameOf: (recipeId: string) => string;
}) {
  const [open, setOpen] = useState(current === null);
  const [q, setQ] = useState("");
  const sorted = useMemo(() => sets.slice().sort((a, b) => a.name.localeCompare(b.name, "ja")), [sets]);
  const k = toMatchKey(q);
  const label = (r: SetRow) => r.name || nameOf(r.recipeId);
  const shown = q.trim() ? sorted.filter((s) => [s.name, ...s.rows.map(label)].some((x) => toMatchKey(x).includes(k))) : sorted;
  const cur = sets.find((s) => s.id === current);
  return (
    <section className={`${ui.card} space-y-2`}>
      <button className="flex w-full items-center gap-2 text-left" onClick={() => setOpen(!open)}>
        <span className={`${ui.label} flex-1`}>よく使うポップのセット（{sets.length}件）{!open && cur && <span className="ml-2 font-bold text-ink">「{cur.name}」を呼び出し中</span>}</span>
        <span className="text-xs text-clay-strong underline">{open ? "閉じる" : "一覧を開く"}</span>
      </button>
      {open && (
        <>
          {sets.length > 5 && <input className={input} placeholder="名前・中の品で探す" value={q} onChange={(e) => setQ(e.target.value)} />}
          <ul className="max-h-80 divide-y divide-line overflow-y-auto rounded-xl border border-line">
            {shown.map((s) => (
              <li key={s.id} className={`flex items-center gap-2 px-3 py-2 ${current === s.id ? "bg-clay-soft" : ""}`}>
                <button className="min-w-0 flex-1 text-left" onClick={() => { onLoad(s); setOpen(false); }}>
                  <span className="block truncate text-sm font-medium">{s.name}</span>
                  <span className="block truncate text-xs text-muted">{s.rows.map((r) => `${label(r)}×${r.count}`).join("、")}</span>
                </button>
                <span className="shrink-0 text-xs text-clay-strong">呼び出す</span>
                {canEdit && <button aria-label="消す" className="shrink-0 p-1 text-faint" onClick={() => onDrop(s)}><Icon name="trash" className="h-4 w-4" /></button>}
              </li>
            ))}
            {!shown.length && <li className="px-3 py-2 text-sm text-muted">見つかりません。</li>}
          </ul>
        </>
      )}
    </section>
  );
}
