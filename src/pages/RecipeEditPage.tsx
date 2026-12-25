// レシピを作る・直す。新しく作るときはひな形を選んでから（白紙のフォームを最初に見せない）
// 保存は saveRecipe（Functions）だけ。前の版は自動で履歴に残る
import { ErrorNote } from "../components/common/Help";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { POP_LIMITS } from "@shared/pop";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { calcCost, costRate, yen } from "@shared/cost";
import { cleanSellRate, rateName, SELL_TAX_RATES, sellFromInput, sellRateOf, sellShown, sellTag } from "@shared/sellPrice";
import { calcPackaging } from "@shared/packaging";
import { RECIPE_TEMPLATES, type RecipeInput } from "@shared/recipe";
import { HOMEMADE_CATEGORY, madeFromPatch } from "@shared/madeFrom";
import { toMatchKey } from "@shared/matchKey";
import type { Ingredient, Recipe } from "@shared/types";
import { guessPieces, needsPieces } from "@shared/tidy";
import { useCol } from "../hooks/useData";
import { RecipePhotos } from "../components/recipe/edit/RecipePhotos";
import { NewRecipeStart } from "../components/recipe/edit/NewRecipeStart";
import { useOrgCtx } from "../contexts/OrgContext";
import { useIngredients } from "../hooks/useIngredients";
import { usePackaging } from "../hooks/usePackaging";
import { useRecipe } from "../hooks/useRecipe";
import { call, newId, saveDoc } from "../lib/store";
import { PageHead } from "../components/common/Layout";
import { ui } from "../components/common/ui";
import { RateBadge } from "../components/recipe/RateBadge";
import { ItemsEditor, rowKey, type Row } from "../components/recipe/edit/ItemsEditor";
import { PackagingEditor } from "../components/recipe/edit/PackagingEditor";
import { StepsEditor } from "../components/recipe/edit/StepsEditor";
import { numText } from "../lib/num";
import { NumInput } from "../components/common/NumInput";
import { IngredientSheet } from "../components/ingredient/IngredientSheet";
import { sameValue, useUnsaved } from "../components/common/Unsaved";
import { clearDraft, draftKey, loadDraft, resumeUrl, stashDraft } from "../lib/recipeDraft";

type Draft = Omit<RecipeInput, "items">;

function toRows(input: RecipeInput, own: Ingredient[]): Row[] {
  // ひな形の材料は名前だけなので、お店に同じ名前の材料があれば結んでおく
  return input.items.map((it) => ({
    ...it, _k: rowKey(),
    ingredientId: it.ingredientId ?? own.find((i) => toMatchKey(i.name) === toMatchKey(it.name))?.id ?? null,
  }));
}

/** 材料の重さと、量ったできあがりの重さの差（「材料は1個あたり52g。焼き上がりまでに13%減」） */
function lossText(raw: number, finished: number | null | undefined, unit: string): string {
  const head = `材料は${unit}${Math.round(raw)}g。`;
  if (!finished) return head;
  const pct = Math.round((1 - finished / raw) * 100);
  return `${head}${pct > 0 ? `できあがりまでに${pct}%減ります。` : pct < 0 ? `できあがりは${-pct}%重くなっています。` : ""}`;
}

export function RecipeEditPage() {
  // 寄り道（自家製の材料のレシピ）から戻ると、同じ画面のまま URL だけ変わる。画面を作り直して、書きかけを正しく読み込む
  const { id } = useParams();
  const { search } = useLocation();
  return <RecipeEditor key={`${id ?? "new"}|${search}`} />;
}

function RecipeEditor() {
  const { id } = useParams();
  const loc = useLocation();
  const { orgId, uid, org, canEdit, recipesPath, seeMoney } = useOrgCtx();
  const { recipe, loading } = useRecipe(orgId, id);
  const ings = useIngredients(orgId);
  const pack = usePackaging(orgId);
  const nav = useNavigate();
  // 材料の編集の「この材料のレシピを作る」から来たとき：for＝その材料。保存したら材料をこのレシピに結ぶ（自家製の材料）
  const [sp] = useSearchParams();
  const forIng = !id && sp.get("for") ? ings.byId.get(sp.get("for")!) ?? null : null;
  const [trial, setTrial] = useState(() => (sp.get("resume") === "1" && loadDraft<Draft, Row>(draftKey(id, sp.get("for")))?.trial) || false);
  // 今までに使った分類とタグ（押すだけで入れられるように）
  const all = useCol<Recipe>(recipesPath);
  const usedCats = useMemo(() => countSort(all.list.map((r) => r.category)), [all.list]);
  const subsByCat = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const c of new Set(all.list.map((r) => r.category))) m.set(c, countSort(all.list.filter((r) => r.category === c).map((r) => r.subcategory ?? "")));
    return m;
  }, [all.list]);
  const usedTags = useMemo(() => countSort(all.list.flatMap((r) => r.tags ?? [])), [all.list]);
  // 書きかけ：寄り道から戻ったとき（resume=1）はしまった内容から始める。それ以外は「続ける」を出すだけ
  const dKey = draftKey(id, sp.get("for"));
  const [stashed, setStashed] = useState(() => loadDraft<Draft, Row>(dKey));
  const resume = sp.get("resume") === "1" ? stashed : null;
  const [draft, setDraft] = useState<Draft | null>(resume?.draft ?? null);
  const [rows, setRows] = useState<Row[]>(resume?.rows ?? []);
  const [tagText, setTagText] = useState(resume?.tagText ?? "");
  const [note, setNote] = useState(resume?.note ?? "");
  // この画面の上で開いている材料（仕入れ値・アレルゲン・自家製のレシピ）。その場で登録した材料は読み込めたら開く
  const [openIng, setOpenIng] = useState<string | null>(null);
  const [pendingIng, setPendingIng] = useState<string | null>(null);
  useEffect(() => {
    if (pendingIng && ings.byId.has(pendingIng)) { setOpenIng(pendingIng); setPendingIng(null); }
  }, [pendingIng, ings.byId]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  // 保存忘れの確認：読み込んだときの内容と比べる。新しいレシピ・寄り道から戻った書きかけは、保存するまでずっと「保存していない」
  const now = useMemo(() => (draft ? { draft, rows: rows.map(({ _k, ...r }) => r), tagText, trial } : null), [draft, rows, tagText, trial]);
  const [base, setBase] = useState<typeof now>(null);
  useEffect(() => { if (now && !base) setBase(now); }, [now, base]);
  const dirty = !!now && (!id || !!resume || (!!base && !sameValue(now, base)) || !!note.trim());
  const pass = useUnsaved(dirty);
  const photoDir = useMemo(() => `orgs/${orgId}/recipes/${id ?? newId(`organizations/${orgId}/recipes`)}`, [orgId, id]);

  function start(input: RecipeInput) {
    const { items, ...rest } = input;
    setDraft(rest);
    setRows(toRows({ ...input, items }, ings.list));
    setTagText(input.tags.join("、"));
  }
  // 直すとき：読み込めたら1回だけフォームに入れる（あとから届く更新でフォームを上書きしない）
  useEffect(() => {
    if (id && recipe && !draft && !ings.loading) start(recipe);
  }, [id, recipe, draft, ings.loading]);
  // 自家製の材料のレシピ：白紙に材料の名前と「自家製材料」の分類を入れて始める
  useEffect(() => {
    if (forIng && !draft) {
      const blank = RECIPE_TEMPLATES.find((t) => t.id === "blank")!.recipe;
      start({ ...blank, name: forIng.name, category: HOMEMADE_CATEGORY, subcategory: "", tags: [] });
    }
  }, [forIng, draft]);

  /** 書きかけをしまってから別の画面へ（保存したら resume=1 でここへ戻る） */
  function leave(to: string) {
    if (draft) stashDraft<Draft, Row>(dKey, { draft, rows, tagText, note, trial });
    pass();
    nav(to);
  }
  const here = resumeUrl(loc.pathname + loc.search.replace(/[?&]resume=1/, "").replace(/^&/, "?"));
  const makeRecipeFor = (ingId: string) => {
    setOpenIng(null);
    leave(`/recipes/new?for=${ingId}&from=${encodeURIComponent(here)}`);
  };
  function restore() {
    if (!stashed) return;
    setDraft(stashed.draft);
    setRows(stashed.rows);
    setTagText(stashed.tagText);
    setNote(stashed.note);
    setTrial(stashed.trial);
    clearDraft(dKey);
    setStashed(null);
  }
  const stashBanner = stashed && !resume && (
    <div className="flex flex-wrap items-center gap-2 rounded-xl bg-warn-soft p-3 text-sm text-warn-strong">
      <span className="flex-1">保存していない書きかけがあります。</span>
      <button className="font-bold underline" onClick={restore}>続ける</button>
      <button className="underline" onClick={() => { clearDraft(dKey); setStashed(null); }}>捨てる</button>
    </div>
  );

  if (!canEdit) return <p className="py-10 text-center text-muted">レシピを編集する権限がありません。</p>;
  if (id && (loading || !draft)) return <p className="py-10 text-center text-muted">{loading || ings.loading ? "読み込み中…" : "レシピが見つかりません。"}</p>;

  if (!draft && sp.get("for") && (ings.loading || forIng)) return <p className="py-10 text-center text-muted">読み込み中…</p>;
  if (!draft) {
    return (
      <div className="space-y-4">
        <PageHead title="新しいレシピ" back="/" />
        {stashBanner}
        <NewRecipeStart recipes={all.list.filter((r) => !(r as { archived?: boolean }).archived)} onStart={start} />
      </div>
    );
  }

  const d = draft;
  const sellMode = org.settings.sellPriceMode;
  const sellRate = sellRateOf(d, org.settings);
  // 「いまの下書き」に足す。写真を上げている間に打った字が、上げ終わったときに消えないように（2026-11-12）
  const set = (p: Partial<Draft>) => setDraft((cur) => (cur ? { ...cur, ...p } : cur));
  const setPhotos = (f: (cur: string[]) => string[]) => setDraft((cur) => (cur ? { ...cur, photos: f(cur.photos ?? []) } : cur));
  const setSteps = (f: (cur: Draft["steps"]) => Draft["steps"]) => setDraft((cur) => (cur ? { ...cur, steps: f(cur.steps) } : cur));
  const pieces = d.yield.pieces || 1;
  const cost = calcCost(rows, ings.byId);
  const packCost = calcPackaging(d.packaging, pack.ctx);
  const per = cost.total / pieces + packCost.perPiece;
  const missing = cost.missing + packCost.missing;
  // ほかのレシピの材料として使うレシピ（ジャム・生地など）だけ、できあがり全部の重さを聞く
  const isMaterial = !!forIng || !!d.yield.finishedGrams || (!!id && ings.list.some((i) => i.madeFrom === id));
  const numOrNull = (v: string) => (v.trim() === "" ? null : Number(numText(v)) || null);

  async function save() {
    setBusy(true);
    setErr("");
    try {
      const tags = tagText.split(/[、,，\s#＃]+/).map((t) => t.trim()).filter(Boolean);
      const items = rows.map(({ _k, ...it }) => it);
      const r = await call<{ recipeId: string }>("saveRecipe", { orgId, recipeId: id ?? null, recipe: { ...d, tags, items }, note, ...(!id && trial ? { trial: true } : {}) });
      if (forIng && !forIng.madeFrom && items.length > 0 && !items.some((it) => it.ingredientId === forIng.id)) {
        // 値段（材料の合計÷重さ）とアレルゲンはこの画面で入れ、成分はサーバーが入れる（UseAsIngredient と同じ）
        const { missing: _m, ...p } = madeFromPatch({ items, yield: d.yield }, ings.byId);
        await saveDoc(`organizations/${orgId}/ingredients/${forIng.id}`, { madeFrom: r.recipeId, ...p });
      }
      clearDraft(dKey);
      pass();
      // 書きかけのレシピから寄り道して来たときは、そのレシピへ戻る（材料の値段が入った状態で続けられる）
      const from = sp.get("from");
      if (forIng && from && from.startsWith("/recipes/")) nav(from, { replace: true });
      else nav(`/recipes/${r.recipeId}`, { replace: true });
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  const tagList = tagText.split(/[、,，\s#＃]+/).map((t) => t.trim()).filter(Boolean);
  const toggleTag = (t: string) => setTagText((tagList.includes(t) ? tagList.filter((x) => x !== t) : [...tagList, t]).join("、"));
  const piecesHint = pieces === 1 ? guessPieces([d.name, d.memo ?? "", ...d.steps.map((x) => x.text)]) : null;
  const field = (label: string, el: ReactNode, cls = "") => <label className={`block space-y-1 ${cls}`}><span className={ui.label}>{label}</span>{el}</label>;
  return (
    <div className="space-y-5 pb-24">
      <PageHead title={id ? "レシピを編集" : forIng ? "自家製の材料のレシピ" : "新しいレシピ"} back={id ? `/recipes/${id}` : sp.get("from") || "/"} />
      {stashBanner}
      {forIng && sp.get("from")?.includes("resume=1") && (
        <p className="text-xs text-muted">保存すると、書きかけのレシピに戻ります（打った内容はそのまま残っています）。</p>
      )}
      {forIng && (
        <p className="rounded-xl bg-clay-soft p-3 text-sm text-clay-strong">
          保存すると、材料「<Link to={`/ingredients?open=${forIng.id}`} className="underline">{forIng.name}</Link>」をこのレシピから作る材料にします。
          値段は「材料の合計÷できあがりの重さ（入れていなければ材料の合計g）」で入り、使っているレシピの原価も計算し直します。
          {rows.some((r) => r.ingredientId === forIng.id) && <b className="block text-ng">この材料自身がレシピの材料に入っているので、結べません。</b>}
        </p>
      )}
      <section className="space-y-3">
        {field("レシピ名", <input className={ui.input} value={d.name} maxLength={60} onChange={(e) => set({ name: e.target.value })} />)}
        <RecipePhotos photos={d.photos ?? []} set={setPhotos} photoDir={photoDir} />
        <div className="space-y-1">
          {field("分類（焼菓子・料理・ドリンクなど）", <input className={ui.input} value={d.category} placeholder="焼菓子" onChange={(e) => set({ category: e.target.value })} />)}
          <Chips items={usedCats} on={(c) => c === d.category} onTap={(c) => set({ category: c === d.category ? "" : c, subcategory: c === d.category ? d.subcategory : "" })} />
        </div>
        <div className="space-y-1">
          {field("種類（パウンドケーキ・クッキー・和食など）", <input className={ui.input} value={d.subcategory ?? ""} placeholder="クッキー" onChange={(e) => set({ subcategory: e.target.value })} />)}
          <Chips items={subsByCat.get(d.category) ?? []} on={(c) => c === d.subcategory} onTap={(c) => set({ subcategory: c === d.subcategory ? "" : c })} />
        </div>
        <div className="space-y-1">
          {field("タグ（定番・ギフトなど自由に。、で区切る）", <input className={ui.input} value={tagText} placeholder="定番、ギフト" onChange={(e) => setTagText(e.target.value)} />)}
          <Chips items={usedTags} on={(t) => tagList.includes(t)} onTap={toggleTag} prefix="#" />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            {field("1ロットで何個できる？", <NumInput className={ui.input} decimal={false} value={d.yield.pieces} fallback={1} onValue={(n) => setDraft((cur) => (cur ? { ...cur, yield: { ...cur.yield, pieces: n || 1 } } : cur))} />)}
            {piecesHint && <button className="text-xs text-clay-strong underline" onClick={() => set({ yield: { ...d.yield, pieces: piecesHint } })}>メモや工程に「{piecesHint}個分」とあります。入れる</button>}
            {needsPieces({ ...d, yield: { pieces } }, cost.lines.reduce((t, l) => t + (l.grams ?? 0), 0)) && !piecesHint && <p className="text-xs text-warn-strong">材料が多いのに1個のままです。何個分か入れてください。</p>}
          </div>
          <div className="space-y-1">
            {field("焼き上がり1個の重さ g（任意）", <NumInput className={ui.input} value={d.yield.gramsPerPiece} onValue={(n) => setDraft((cur) => (cur ? { ...cur, yield: { ...cur.yield, gramsPerPiece: n || null } } : cur))} />)}
            {cost.totalGrams > 0 && <p className="text-xs text-muted">{lossText(cost.totalGrams / pieces, d.yield.gramsPerPiece, "1個あたり")}</p>}
          </div>
        </div>
        <p className="text-xs text-muted">焼き上がりを量って入れると、ラベルの内容量と、栄養成分の「100gあたり」が焼いて減った水分に合います。</p>
        {isMaterial && (
          <div className="space-y-1">
            {field("できあがり全部の重さ g（任意）", <NumInput className={ui.input} value={d.yield.finishedGrams} onValue={(n) => setDraft((cur) => (cur ? { ...cur, yield: { ...cur.yield, finishedGrams: n || null } } : cur))} />)}
            <p className="text-xs text-muted">
              {cost.totalGrams > 0 && lossText(cost.totalGrams, d.yield.finishedGrams, "全部で")}
              ジャムやキャラメリゼなど、煮詰めて減ってから使うものだけ入れてください（この材料の{seeMoney ? "値段と" : ""}成分に反映します）。生のまま使う生地は空のままで合っています。
            </p>
          </div>
        )}
        {/* 売価・原価率・包装はオーナー・管理者・編集＋原価だけ（スタッフが保存しても、サーバーが今の値を引き継ぐ） */}
        {seeMoney && <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            {/* 税込のお店は税込で入れ、税率で割った税抜を保存する（原価率は税抜で計算。shared/sellPrice.ts） */}
            {field(`売価（${sellTag(sellMode, sellRate)}・円）`, <NumInput className={ui.input} decimal={false} value={sellShown(d.sellingPrice, sellMode, sellRate)} placeholder="未定"
              onValue={(n) => set({ sellingPrice: sellFromInput(n, sellMode, sellRate) })} />)}
            <select className="w-full rounded-lg border border-line bg-paper px-2 py-1 text-xs text-ink-soft" aria-label="売価の税率" value={d.sellingTaxRate ?? ""}
              onChange={(e) => {
                const next = cleanSellRate(Number(e.target.value));
                const nextRate = next ?? org.settings.sellTaxRate;
                // 税込で入れるお店は、見えている税込の値段のまま税率だけ変える（税抜を入れ直す）
                const shown = sellShown(d.sellingPrice, sellMode, sellRate);
                set({ sellingTaxRate: next, ...(sellMode === "in" && shown ? { sellingPrice: sellFromInput(shown, sellMode, nextRate) } : {}) });
              }}>
              <option value="">税率 お店の既定（{Math.round(org.settings.sellTaxRate * 100)}%）</option>
              {SELL_TAX_RATES.map((r) => <option key={r} value={r}>税率 {rateName(r)}</option>)}
            </select>
            {d.sellingPrice ? <p className="text-[11px] text-muted">{sellMode === "in" ? `税抜 ${yen(Math.round(d.sellingPrice))}で原価率を計算します` : `税込 ${yen(sellShown(d.sellingPrice, "in", sellRate))}（${rateName(sellRate)}）`}</p> : null}
          </div>
          {field(`目標の原価率 %（空ならお店の${Math.round(org.settings.targetCostRate * 100)}%）`, <input className={ui.input} inputMode="decimal"
            value={d.targetCostRate === null ? "" : Math.round(d.targetCostRate * 1000) / 10} onChange={(e) => { const v = numOrNull(e.target.value); set({ targetCostRate: v ? v / 100 : null }); }} />)}
        </div>}
      </section>

      <section className="space-y-2">
        <h2 className="font-bold">材料（1ロット分）</h2>
        <ItemsEditor rows={rows} set={setRows} own={ings.list} orgId={orgId} uid={uid} credits={org.credits}
          // このレシピから作る材料（自分自身）は、選ぶ候補に出さない（選んでも結べず、手戻りになるため）
          exclude={new Set(ings.list.filter((i) => i.id === forIng?.id || (!!id && i.madeFrom === id)).map((i) => i.id))}
          onOpenIngredient={(iid) => (ings.byId.has(iid) ? setOpenIng(iid) : setPendingIng(iid))} onMakeRecipe={makeRecipeFor} />
      </section>
      {seeMoney && <section className="space-y-2">
        <h2 className="font-bold">包装（1個あたり）</h2>
        <PackagingEditor lines={d.packaging ?? []} set={(packaging) => set({ packaging })} materials={pack.materials} sets={pack.sets} ctx={pack.ctx} />
      </section>}
      <section className="space-y-2">
        <h2 className="font-bold">作り方</h2>
        <StepsEditor steps={d.steps} set={setSteps} photoDir={photoDir} orgId={orgId} uid={uid} recipeId={id ?? null} />
      </section>
      <section className="space-y-2">
        <h2 className="font-bold">お客さまへの説明（任意）</h2>
        <p className="text-xs text-muted">店頭のポップに使います。レシピの画面の「店頭のポップを作る」で、AIに下書きしてもらうこともできます。</p>
        {field("説明（改行した所で行が分かれます）", <textarea className={`${ui.input} h-20`} maxLength={POP_LIMITS.description} value={d.pop?.description ?? ""} placeholder="例：りんごの酸味とバターの香りが&#10;しっとりした生地に広がるケーキ" onChange={(e) => set({ pop: { ...d.pop, description: e.target.value } })} />)}
        {field("英語の品名", <input className={ui.input} maxLength={POP_LIMITS.nameEn} value={d.pop?.nameEn ?? ""} placeholder="Baked Apple Cake" onChange={(e) => set({ pop: { ...d.pop, nameEn: e.target.value } })} />)}
      </section>
      {field("メモ（お店の中だけ）", <textarea className={`${ui.input} h-20`} value={d.memo ?? ""} onChange={(e) => set({ memo: e.target.value })} />)}
      {!id && (
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-clay" checked={trial} onChange={(e) => setTrial(e.target.checked)} />
          試作として保存する（一覧の「試作」にまとまり、次の改善点をメモできます）</label>
      )}
      {id && field("何を変えたか（履歴に残ります・任意）", <input className={ui.input} value={note} maxLength={100} placeholder="例：砂糖を10g減らした" onChange={(e) => setNote(e.target.value)} />)}

      {openIng && ings.byId.get(openIng) && (
        <IngredientSheet orgId={orgId} uid={uid} ing={ings.byId.get(openIng)!} recipes={all.list} ingById={ings.byId}
          usedIn={all.list.filter((r) => (r.ingredientIds ?? []).includes(openIng)).length}
          onClose={() => setOpenIng(null)} makeRecipe={(i) => makeRecipeFor(i.id)} />
      )}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-paper/95 px-4 py-3 backdrop-blur">
        <div className="mx-auto flex max-w-3xl items-center gap-3">
          {seeMoney ? <div className="min-w-0 flex-1 text-sm">
            <p>1個 <b>{yen(per)}</b>{missing > 0 && <span className="ml-1 text-xs text-warn-strong">（{missing}件 未計算）</span>}</p>
            <RateBadge rate={costRate(per, d.sellingPrice)} target={d.targetCostRate ?? org.settings.targetCostRate} />
          </div> : <div className="flex-1 text-sm font-bold text-warn-strong">{dirty ? "まだ保存していません" : ""}</div>}
          {seeMoney && dirty && <span className="text-xs font-bold text-warn-strong">未保存</span>}
          <button onClick={save} disabled={busy || !d.name.trim()} className={ui.primary}>{busy ? "保存しています…" : "保存する"}</button>
        </div>
        <ErrorNote err={err} />
      </div>
    </div>
  );
}

/** 多く使っている順に（同じ数なら五十音順）。空は除く */
function countSort(xs: string[]): string[] {
  const m = new Map<string, number>();
  for (const x of xs) if (x?.trim()) m.set(x.trim(), (m.get(x.trim()) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ja")).map(([k]) => k).slice(0, 30);
}

/** 今までに使ったもの。押すと入る・もう一度押すと外れる */
function Chips({ items, on, onTap, prefix = "" }: { items: string[]; on: (x: string) => boolean; onTap: (x: string) => void; prefix?: string }) {
  if (!items.length) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {items.map((x) => (
        <button key={x} type="button" onClick={() => onTap(x)}
          className={`rounded-full border px-2.5 py-1 text-xs ${on(x) ? "border-clay bg-clay-soft font-bold text-clay-strong" : "border-line text-muted"}`}>{prefix}{x}</button>
      ))}
    </div>
  );
}
