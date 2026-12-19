// レシピの詳細：表示の確認（足りないときだけ）→ 分量（材料の表。行ごとに足りないもの）→ ほかのレシピの材料にする → 次にやること（たたむ）
// → 単価（原価と売価）→ 作業モードの準備（倍率・作業モード・ラベル）→ 作り方（MASA 2026-11-15、2026-12-19 検証を受けて上を足した）。
// 試作の印と次の改善点のメモ・履歴・AI相談もここから
import { Link, useNavigate, useParams } from "react-router-dom";
import { allergenName } from "@shared/allergens";
import { calcCost, scaleFactor } from "@shared/cost";
import { formatQty } from "@shared/units";
import { needsPieces } from "@shared/tidy";
import { usePhotoUrl } from "../lib/photos";
import { useOrgCtx } from "../contexts/OrgContext";
import { useIngredients } from "../hooks/useIngredients";
import { usePackaging } from "../hooks/usePackaging";
import { useRecipe, useScale } from "../hooks/useRecipe";
import { call } from "../lib/store";
import { PageHead } from "../components/common/Layout";
import { Accordion } from "../components/common/Accordion";
import { useConfirm } from "../components/common/ConfirmDialog";
import { Icon } from "../components/common/Icon";
import { ui } from "../components/common/ui";
import { AiSuggest } from "../components/recipe/AiSuggest";
import { CostPanel } from "../components/recipe/CostPanel";
import { ItemsTable } from "../components/recipe/ItemsTable";
import { ScaleControl } from "../components/recipe/ScaleControl";
import { VersionHistory } from "../components/recipe/VersionHistory";
import { NutritionCard } from "../components/recipe/NutritionCard";
import { UseAsIngredient } from "../components/recipe/UseAsIngredient";
import { TrialCard } from "../components/recipe/TrialCard";
import { RecipeNext } from "../components/recipe/RecipeNext";
import { useNutritionOf } from "../hooks/useRecipeNutrition";
import { subRecipes, type NutritionOf } from "@shared/nutrition";
import type { Ingredient, Recipe } from "@shared/types";
import { useMemo } from "react";
import { useCol } from "../hooks/useData";
import { recipeLeafIssues } from "../lib/labelChecks";

export function RecipeDetailPage() {
  const { id } = useParams();
  const { orgId, uid, org, canEdit, seeMoney, canRun, recipesPath } = useOrgCtx();
  const { recipe, loading } = useRecipe(orgId, id);
  const ings = useIngredients(orgId);
  const pack = usePackaging(orgId);
  const [mode, setMode] = useScale();
  const confirm = useConfirm();
  const nav = useNavigate();
  // 自家製の材料を使うときだけ、中身のレシピを読む（中の材料のアレルゲン・成分まで「表示の確認」と行の印に出す。ラベルと同じたどり方）
  const homemade = !!recipe?.items.some((it) => it.ingredientId && ings.byId.get(it.ingredientId)?.madeFrom);
  const all = useCol<Recipe>(homemade ? recipesPath : null);
  const recipeById = useMemo(() => new Map(all.list.map((r) => [r.id, r as Recipe])), [all.list]);
  const subs = useMemo(() => (recipe ? subRecipes(recipe.items, ings.byId, recipeById) : []), [recipe, ings.byId, recipeById]);
  const { nutOf, ready: nutReady } = useNutritionOf(useMemo(() => [recipe, ...subs], [recipe, subs]), ings.byId);
  // 材料・中身のレシピ・成分を読み終わるまで、「材料の一覧に無い」「0円」などを確定の表示にしない
  const ready = !ings.loading && (!homemade || !all.loading) && nutReady;

  if (loading) return <p className="py-10 text-center text-muted">読み込み中…</p>;
  if (!recipe) return <div className="space-y-3 py-10 text-center"><p>レシピが見つかりません。</p><Link to="/" className={ui.quiet}>一覧へ</Link></div>;

  const archived = (recipe as { archived?: boolean }).archived === true;
  const pieces = recipe.yield.pieces || 1;
  const factor = scaleFactor(mode, pieces);
  const q = window.location.search;
  const totalGrams = calcCost(recipe.items, ings.byId).lines.reduce((t, l) => t + (l.grams ?? 0), 0);
  const noPieces = needsPieces(recipe, totalGrams);

  async function toggleArchive() {
    const ok = await confirm(archived
      ? { title: "一覧に戻しますか？", body: "いつものレシピの一覧に表示されます。", ok: "戻す" }
      : { title: "しまいますか？", body: "一覧から外れます（消えません）。「しまったレシピを見る」からいつでも戻せます。", ok: "しまう" });
    if (!ok) return;
    await call("archiveRecipe", { orgId, recipeId: recipe!.id, archived: !archived });
    if (!archived) nav("/");
  }

  return (
    <div className="space-y-4">
      <PageHead title={recipe.name} back="/" right={canEdit && <Link to={`/recipes/${recipe.id}/edit`} className={`${ui.secondary} py-2 text-sm`}>編集</Link>} />
      {(recipe.photos?.length ?? 0) > 0 && <PhotoStrip paths={recipe.photos!} />}
      <div className="flex flex-wrap gap-1.5 text-xs">
        {recipe.trial && <span className="rounded-full bg-warn-soft px-2 py-0.5 font-bold text-warn-strong">試作</span>}
        {recipe.category && <span className={ui.chip}>{recipe.category}</span>}
        {recipe.subcategory && <span className={ui.chip}>{recipe.subcategory}</span>}
        {recipe.tags.map((t) => <span key={t} className={ui.chip}>#{t}</span>)}
        <span className="text-muted">第{recipe.version}版</span>
      </div>
      {recipe.trial && <TrialCard orgId={orgId} recipe={recipe} canEdit={canEdit} />}
      {ready && <LabelChecks recipe={recipe} byId={ings.byId} recipeById={recipeById} nutOf={nutOf} />}

      {noPieces && (
        <p className="rounded-xl bg-warn-soft p-3 text-sm text-warn-strong">
          材料が合計{Math.round(totalGrams)}gあるのに「1ロット＝1個」になっています。何個分のレシピかを入れると、1個あたりの{seeMoney ? "原価" : "重さ"}が正しく出ます。
          {canEdit && <> <Link to={`/recipes/${recipe.id}/edit`} className="underline">編集で入れる</Link></>}
        </p>
      )}

      <section id="items" className="scroll-mt-20 space-y-2">
        <div className="flex items-baseline gap-2">
          <h2 className="font-bold">分量</h2>
          <span className="text-xs text-muted">{factor === 1 ? `1ロット（${pieces}個分）` : `×${formatQty(Math.round(factor * 1000) / 1000)}（${formatQty(Math.round(pieces * factor * 10) / 10)}個分）`}</span>
          <a href="#prep" className="ml-auto text-xs text-clay-strong underline">倍率を変える</a>
        </div>
        {ready
          ? <ItemsTable items={recipe.items} byId={ings.byId} factor={factor} nutOf={nutOf} canEdit={canEdit} recipeById={recipeById} />
          : <p className="rounded-2xl border border-line bg-paper px-3 py-6 text-center text-sm text-muted">材料を読み込んでいます…</p>}
      </section>

      {!archived && <UseAsIngredient orgId={orgId} uid={uid} recipe={recipe} ings={ings} canEdit={canEdit} />}
      {canEdit && !archived && !ings.loading && <RecipeNext recipe={recipe} byId={ings.byId} money={seeMoney} />}

      {seeMoney && ready && (
        <section className="space-y-2">
          <h2 className="font-bold">単価</h2>
          <CostPanel recipe={recipe} byId={ings.byId} pack={pack.ctx} defaultTarget={org.settings.targetCostRate} sell={org.settings} />
        </section>
      )}

      <section id="prep" className="scroll-mt-20 space-y-2">
        <h2 className="font-bold">作業モードの準備</h2>
        <ScaleControl mode={mode} set={setMode} pieces={pieces} />
        <div className="grid grid-cols-2 gap-2">
          <Link to={`/recipes/${recipe.id}/work${q}`} className={`${ui.primary} flex items-center justify-center gap-1.5`}><Icon name="play" />作業モード</Link>
          <Link to={`/recipes/${recipe.id}/label${q}`} className={`${ui.secondary} flex items-center justify-center gap-1.5`}><Icon name="printer" />ラベルを作る</Link>
        </div>
        {(recipe.pop?.description || recipe.pop?.nameEn) && (
          <Link to={`/pops?add=${recipe.id}`} className={`${ui.card} block space-y-1 text-center`}>
            <span className="block text-[11px] text-muted">お客さまへの説明（ポップ）</span>
            {recipe.pop?.description && <span className="block whitespace-pre-line text-sm">{recipe.pop.description}</span>}
            {recipe.pop?.nameEn && <span className="block text-xs text-ink-soft">{recipe.pop.nameEn}</span>}
          </Link>
        )}
        <Link to={`/pops?add=${recipe.id}`} className={`${ui.secondary} flex items-center justify-center gap-1.5`}><Icon name="tag" />店頭のポップを作る{recipe.pop?.description ? "" : "（説明はAIで下書きできます）"}</Link>
      </section>

      <section className={ui.card}>
        <p className="mb-1 text-sm font-bold">アレルゲン（材料の一覧から）</p>
        <p className="text-sm">{recipe.allergens.length ? recipe.allergens.map(allergenName).join("・") : "登録された材料には含まれていません"}</p>
      </section>

      <NutritionCard recipe={recipe} byId={ings.byId} canEdit={canEdit} />

      {recipe.steps.length > 0 && (
        <section className={`${ui.card} space-y-2`}>
          <p className="text-sm font-bold">作り方</p>
          <ol className="space-y-2">
            {recipe.steps.map((s, i) => (
              <li key={i} className="flex gap-2 text-sm">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-clay-soft text-xs font-bold text-clay-strong">{i + 1}</span>
                <span className="min-w-0 flex-1 space-y-1.5 pt-0.5"><span className="block">{s.text}</span>{s.photoPath && <StepPhoto path={s.photoPath} />}</span>
              </li>
            ))}
          </ol>
        </section>
      )}
      {recipe.memo && <p className={`${ui.card} whitespace-pre-wrap text-sm text-ink-soft`}>{recipe.memo}</p>}

      {!recipe.trial && canEdit && !archived && <TrialCard orgId={orgId} recipe={recipe} canEdit={canEdit} />}

      {canRun("aiSuggest") && (
        <Accordion title="AIに相談" summary="原価を下げる案・新しい商品の案">
          <AiSuggest orgId={orgId} recipeId={recipe.id} credits={org.credits} />
        </Accordion>
      )}
      {/* 前の版には売価・原価が入っているので、オーナー・管理者だけ */}
      {seeMoney && <Accordion title="変更履歴" summary={`第${recipe.version}版。前の版に戻せます`}>
        <VersionHistory orgId={orgId} recipe={recipe} canEdit={canEdit} />
      </Accordion>}
      {canEdit && <button className={ui.quiet} onClick={toggleArchive}>{archived ? "一覧に戻す" : "このレシピをしまう"}</button>}
    </div>
  );
}

/** レシピの写真・イラスト（横に並べ、押すと大きく） */
function PhotoStrip({ paths }: { paths: string[] }) {
  return (
    <div className="-mx-4 flex snap-x gap-2 overflow-x-auto px-4">
      {paths.map((p) => <Photo key={p.slice(-40)} path={p} className={paths.length === 1 ? "aspect-[4/3] w-full" : "aspect-[4/3] w-4/5 shrink-0 snap-start"} />)}
    </div>
  );
}

function StepPhoto({ path }: { path: string }) {
  return <Photo path={path} className="aspect-[4/3] w-full max-w-xs" />;
}

function Photo({ path, className }: { path: string; className: string }) {
  const url = usePhotoUrl(path);
  if (!url) return <span className={`block rounded-xl bg-sand ${className}`} />;
  return <a href={url} target="_blank" rel="noreferrer" className={`block overflow-hidden rounded-xl bg-sand ${className}`}><img src={url} alt="" className="h-full w-full object-cover" /></a>;
}

/**
 * 「表示の確認」：ラベルに要るもの（栄養成分・アレルゲン）が足りない材料の数。足りないときだけ出し、押すと分量の表へ。
 * 自家製の材料は中身までたどって仕入れる材料で数え、同じ材料は（2つの経路で使っても）1件。ラベルの画面と同じ判定
 */
function LabelChecks({ recipe, byId, recipeById, nutOf }: { recipe: Recipe; byId: Map<string, Ingredient>; recipeById: Map<string, Recipe>; nutOf: NutritionOf }) {
  const rows = recipe.items.filter((it) => it.name.trim() && it.unit !== "適量");
  const issues = recipeLeafIssues(recipe.items, byId, recipeById, nutOf);
  const unlinked = new Set(rows.filter((it) => !it.ingredientId || !byId.has(it.ingredientId)).map((it) => it.name.trim())).size;
  const nut = issues.filter((x) => x.nutrition).length;
  const allergen = issues.filter((x) => x.allergen).length;
  const parts = [nut && `栄養未入力 ${nut}件`, allergen && `アレルゲン未確認 ${allergen}件`, unlinked && `未登録 ${unlinked}件`].filter(Boolean);
  if (!parts.length) return null;
  return (
    <a href="#items" className="flex items-center gap-2 rounded-xl bg-warn-soft px-3 py-2 text-sm text-warn-strong">
      <span className="font-bold">表示の確認</span>
      <span className="flex-1">{parts.join("・")}</span>
      <span className="text-xs underline">材料の表へ</span>
    </a>
  );
}
