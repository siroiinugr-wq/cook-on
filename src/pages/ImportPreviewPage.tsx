// 取り込みのプレビュー：読み取った結果を確かめ、材料の結びつきを直してから保存する（保存前は何も変わらない）
import { ErrorNote } from "../components/common/Help";
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { matchLevel, SAVING_STUCK_MS, type ImportDoc, type ParsedRecipe } from "@shared/importTypes";
import { useOrgCtx } from "../contexts/OrgContext";
import { useDoc } from "../hooks/useData";
import { call } from "../lib/store";
import { PageHead } from "../components/common/Layout";
import { ui } from "../components/common/ui";
import { ImportRecipeCard } from "../components/import/ImportRecipeCard";
import { sameValue, useUnsaved } from "../components/common/Unsaved";
import { useConfirm } from "../components/common/ConfirmDialog";

export function ImportPreviewPage() {
  const { importId } = useParams();
  const { orgId, canEdit } = useOrgCtx();
  const { data, loading } = useDoc<ImportDoc>(`organizations/${orgId}/imports/${importId}`);
  const [recipes, setRecipes] = useState<ParsedRecipe[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const nav = useNavigate();
  // 結び先を選び直した・外したあと、保存せずに移ると消えるので確かめる
  const pass = useUnsaved(!!recipes && !!data && data.status === "preview" && canEdit && !sameValue(recipes, data.recipes ?? []));

  useEffect(() => {
    if (data && !recipes) setRecipes(data.recipes ?? []);
  }, [data, recipes]);

  if (loading || (data && !recipes)) return <p className="py-10 text-center text-muted">読み込み中…</p>;
  if (!data || !recipes) return <p className="py-10 text-center">取り込みが見つかりません。<Link to="/import" className="underline">戻る</Link></p>;

  const saved = data.status === "saved";
  // 保存の途中で止まったもの（時間切れなど）は、もう一度保存できる
  const stuck = data.status === "saving" && Date.now() - (data.savingAt ?? 0) > SAVING_STUCK_MS;
  const readOnly = saved || !canEdit || (data.status === "saving" && !stuck);
  const active = recipes.filter((r) => !r.skip);
  const items = active.flatMap((r) => r.items);
  const count = { ok: 0, check: 0, new: 0 };
  items.forEach((it) => count[matchLevel(it.match)]++);

  async function commit() {
    setBusy(true);
    setErr("");
    try {
      await call("commitImport", { orgId, importId, recipes });
      pass();
      nav("/", { replace: true });
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4 pb-24">
      <PageHead title="取り込みの確認" back="/import" />
      <p className="text-sm text-muted">{data.fileName || "貼り付け"}・{recipes.length}件のレシピを読み取りました</p>
      {data.failedChunks?.length > 0 && (
        <p className="rounded-xl bg-warn-soft p-3 text-sm text-warn-strong">
          {data.photos
            ? `${data.failedChunks.map((n) => n + 1).join("・")}枚目の写真が読み取れませんでした。その分のクレジットは使われていません。「写真から取り込む」の一覧に残してあるので、そのままもう一度読むか、撮り直してください。`
            : `一部（${data.failedChunks.length}か所）が読み取れませんでした。その分のクレジットは使われていません。足りないレシピは、その部分だけ貼り付けてもう一度読み取ってください。`}
        </p>
      )}
      {saved ? (
        <>
          <p className="rounded-xl bg-ok-soft p-3 text-sm text-ok-strong">保存済みです（{data.savedRecipeIds?.length ?? 0}件）。<Link to="/" className="underline">レシピの一覧へ</Link></p>
          {canEdit && (data.savedRecipeIds?.length ?? 0) > 0 && <ArchiveImport orgId={orgId} importId={importId!} n={data.savedRecipeIds!.length} />}
        </>
      ) : (
        <div className="grid grid-cols-3 gap-2 text-center text-xs">
          <div className="rounded-xl bg-ok-soft p-2 text-ok-strong"><b className="block text-lg">{count.ok}</b>一致</div>
          <div className="rounded-xl bg-warn-soft p-2 text-warn-strong"><b className="block text-lg">{count.check}</b>確かめて</div>
          <div className="rounded-xl bg-sand p-2 text-muted"><b className="block text-lg">{count.new}</b>新しく作る</div>
        </div>
      )}
      {stuck && <p className="rounded-xl bg-warn-soft p-3 text-sm text-warn-strong">前の保存が途中で止まっています。もう一度「この内容で保存」を押してください（同じレシピが二重にはなりません）。</p>}
      {!saved && <p className="text-xs text-muted">黄色の行は、右の欄で正しい材料を選び直せます。チェックを外したレシピは取り込みません。新しく作る材料は、あとで仕入れ値を入れてください。</p>}
      <div className="space-y-2">
        {recipes.map((r, i) => (
          <ImportRecipeCard key={i} r={r} readOnly={readOnly} set={(nr) => setRecipes(recipes.map((x, j) => (j === i ? nr : x)))} />
        ))}
      </div>
      {!readOnly && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-paper/95 px-4 py-3 backdrop-blur">
          <ErrorNote err={err} className="mx-auto mb-2 max-w-3xl" />
          <div className="mx-auto flex max-w-3xl items-center gap-3">
            <p className="flex-1 text-sm">{active.length}件を保存します</p>
            <button disabled={busy || !active.length} onClick={commit} className={ui.primary}>{busy ? "保存しています…" : "この内容で保存"}</button>
          </div>
        </div>
      )}
    </div>
  );
}

/** 取り込みのやり直し用：この取り込みで作ったレシピをまとめてしまう（消さない）。材料の値段・アレルゲンはレシピとは別なので残る */
function ArchiveImport({ orgId, importId, n }: { orgId: string; importId: string; n: number }) {
  const confirm = useConfirm();
  const [keepEdited, setKeepEdited] = useState(true);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  async function go() {
    const ok = await confirm({
      title: `この取り込みのレシピ${n}件をしまいますか？`,
      body: `一覧から外れます（消えません。「しまったレシピを見る」から1件ずつ戻せます）。${keepEdited ? "取り込んだあとに手で直したレシピは残します。" : "手で直したレシピもしまいます。"}材料の仕入れ値・アレルゲン・別名はそのまま残ります。`,
      ok: "しまう",
    });
    if (!ok) return;
    setBusy(true);
    try {
      const r = await call<{ archived: number; kept: number }>("archiveImport", { orgId, importId, keepEdited });
      setMsg(`${r.archived}件をしまいました${r.kept ? `（手で直した${r.kept}件は残しました）` : ""}。`);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className={`${ui.card} space-y-2 text-sm`}>
      <p className="font-bold">この取り込みをやり直すとき</p>
      <p className="text-xs text-muted">読み取り直して保存したあと、こちらで古いレシピをまとめてしまえます。</p>
      <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={keepEdited} onChange={(e) => setKeepEdited(e.target.checked)} />取り込んだあとに手で直したレシピは残す</label>
      <button disabled={busy} onClick={go} className={`w-full ${ui.secondary}`}>{busy ? "しまっています…" : `この取り込みのレシピ${n}件をしまう`}</button>
      {msg && <p className="text-xs text-ink-soft">{msg}</p>}
    </section>
  );
}
