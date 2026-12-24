// 既製品の登録。パッケージの裏を撮ると、AIが原材料名・アレルゲン・栄養成分を下書きする（1クレジット）。
// 表の写真は商品の画像として保存するだけ（AIに渡さないのでクレジットを使わない）。
// AIの下書きは「たたき台」で、パッケージと見比べて直してから登録する。
// 登録するとお店の材料に入る。お店の設定（shareProducts）がオンなら、みんなの既製品データベースにも入る（初めてのときに1回だけ聞く）
import { ErrorNote } from "../common/Help";
import { useState } from "react";
import { useKept } from "../../hooks/useKept";
import { KeptNotice } from "../common/KeptNotice";
import { ALLERGENS, type AllergenId } from "@shared/allergens";
import { CREDIT_COST } from "@shared/credits";
import { NUTRIENT_LABELS } from "@shared/mext";
import { NUTRITION_KEYS } from "@shared/ugc";
import type { Ingredient } from "@shared/types";
import { useOrgCtx } from "../../contexts/OrgContext";
import { createIngredient } from "../../lib/ingredientLink";
import { uploadUgcPhoto } from "../../lib/photos";
import { call, newRequestId, saveDoc } from "../../lib/store";
import { CostTag } from "../common/CreditBadge";
import { useConfirm } from "../common/ConfirmDialog";
import { Sheet } from "../common/Sheet";
import { useCreditAction } from "../common/useCreditAction";
import { ui } from "../common/ui";
import { PackagePhotos, type PackageShots } from "./PackagePhotos";
import { numText } from "../../lib/num";

interface ProductDraft { maker: string; productName: string; text: string; allergens: AllergenId[]; nutrition: Record<string, string>; note: string }
const EMPTY_DRAFT: ProductDraft = { maker: "", productName: "", text: "", allergens: [], nutrition: {}, note: "" };

interface Guess { maker?: string; productName?: string; ingredientsText: string; allergens: AllergenId[]; nutrition?: Record<string, number>; confidence: number; note: string }

/** from を渡すと、そのお店の材料を既製品にする（新しい材料は作らず、原材料・アレルゲン・写真をその材料に入れる） */
export function ProductForm({ onClose, onDone, from }: { onClose: () => void; onDone: (msg: string) => void; from?: Ingredient }) {
  const { orgId, uid, org, isAdmin } = useOrgCtx();
  // 下書き（AIが読んだ内容と手で直した分）は登録するまで端末に残す。閉じても、次に開くと続きから（写真は残さない）
  const [draft, setDraft, dropDraft, keptAt] = useKept<ProductDraft>(`${orgId}:product:${from?.id ?? "new"}`, { ...EMPTY_DRAFT, productName: from?.name ?? "" });
  const { maker, productName, text, allergens, nutrition, note } = draft;
  const setMaker = (v: string) => setDraft((c) => ({ ...c, maker: v }));
  const setProductName = (v: string) => setDraft((c) => ({ ...c, productName: v }));
  const setText = (v: string) => setDraft((c) => ({ ...c, text: v }));
  const setAllergens = (v: AllergenId[]) => setDraft((c) => ({ ...c, allergens: v }));
  const setNutrition = (v: Record<string, string>) => setDraft((c) => ({ ...c, nutrition: v }));
  const [shots, setShots] = useState<PackageShots>({ front: null, back: null });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const run = useCreditAction(org.credits);
  const confirm = useConfirm();
  const toggle = (a: AllergenId) => setAllergens(allergens.includes(a) ? allergens.filter((x) => x !== a) : [...allergens, a]);

  function apply(r: Guess) {
    setDraft((c) => ({
      ...c,
      ...(r.maker ? { maker: r.maker } : {}),
      ...(r.productName ? { productName: r.productName } : {}),
      text: r.ingredientsText,
      allergens: r.allergens,
      nutrition: Object.fromEntries(Object.entries(r.nutrition ?? {}).map(([k, v]) => [k, String(v)])),
      note: `${r.confidence < 0.6 ? "自信が低い下書きです。" : ""}${r.note}`,
    }));
  }

  async function go(title: string, credits: number, exec: () => Promise<Guess>) {
    setBusy(true);
    setErr("");
    try {
      const r = await run({ title, credits, exec });
      if (r) apply(r);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const readBack = () => go("パッケージの裏をAIで読み取る", CREDIT_COST.productPhoto, async () => {
    const draftId = newRequestId();
    const path = await uploadUgcPhoto(orgId, draftId, "back", shots.back!);
    return call<Guess>("readProductPhoto", { orgId, draftId, paths: [path], requestId: newRequestId() });
  });
  const guessByName = () => go("既製品の情報をAIで下書き", CREDIT_COST.productGuess,
    () => call<Guess>("guessProduct", { orgId, maker, productName, requestId: newRequestId() }));

  /** みんなのデータベースにも入れるか。まだ決めていなければ1回だけ聞き、管理者なら設定に覚える */
  async function shouldShare(): Promise<boolean> {
    if (org.settings.shareProducts !== null) return org.settings.shareProducts;
    const yes = await confirm({
      title: "みんなの既製品データベースにも入れますか？",
      body: "ほかのお店の確認が集まると、どのお店でも材料の候補に出ます。お店の名前は出ません。この答えはお店の設定に覚えて、次からは聞きません（設定の画面で変えられます）。",
      ok: "入れる", cancel: "お店の材料だけ",
    });
    if (isAdmin) await saveDoc(`organizations/${orgId}`, { settings: { ...org.settings, shareProducts: yes } }).catch(() => undefined);
    return yes;
  }

  async function submit() {
    setErr("");
    const share = await shouldShare();
    setBusy(true);
    try {
      // 表の写真は登録するときに上げて、商品の画像にする
      const photoPath = shots.front ? await uploadUgcPhoto(orgId, newRequestId(), "front", shots.front, 800) : null;
      const n = Object.fromEntries(NUTRITION_KEYS.flatMap((k) => (nutrition[k]?.trim() && Number.isFinite(Number(nutrition[k])) ? [[k, Number(nutrition[k])]] : [])));
      let existed = false;
      if (share) existed = (await call<{ existed: boolean }>("submitUgcProduct", { orgId, maker, productName, ingredientsText: text, allergens, nutrition: n, photoPath })).existed;
      const labelName = `${productName.trim()}（${text.trim()}）`.slice(0, 300);
      const shared = share ? (existed ? "みんなの一覧には同じ商品がもうありました。" : "みんなの一覧にも登録しました。") : "";
      if (from) {
        // 材料はそのまま（名前・仕入れ値・使っているレシピも）。ラベルの名前・アレルゲン（確認済み）・写真を既製品の表示に合わせる
        await saveDoc(`organizations/${orgId}/ingredients/${from.id}`, { labelName, allergens, allergensConfirmed: true, photoPath: photoPath ?? from.photoPath ?? null });
        onDone(`「${from.name}」を既製品の表示（原材料・アレルゲン）にしました。${shared}`);
      } else {
        await createIngredient(orgId, uid, { name: productName.trim(), labelName, allergens, photoPath });
        onDone(`「${productName.trim()}」をお店の材料に加えました。${shared}仕入れ値は「材料」の画面で入れてください。`);
      }
      dropDraft();
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  return (
    <Sheet title={from ? `「${from.name}」を既製品として登録` : "既製品を登録"} onClose={onClose}>
      <div className="space-y-3">
        <KeptNotice at={keptAt} onDrop={dropDraft} what="下書き" />
        <PackagePhotos shots={shots} onChange={setShots} />
        <button disabled={busy || !shots.back} onClick={readBack} className={`w-full ${ui.primary} text-sm`}>
          {busy ? "読み取っています…" : "裏の写真からAIで読み取る"}<CostTag credits={CREDIT_COST.productPhoto} />
        </button>
        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1"><span className={ui.label}>メーカー</span><input className={ui.input} value={maker} maxLength={40} onChange={(e) => setMaker(e.target.value)} /></label>
          <label className="space-y-1"><span className={ui.label}>商品名</span><input className={ui.input} value={productName} maxLength={60} onChange={(e) => setProductName(e.target.value)} /></label>
        </div>
        {!shots.back && (
          <button disabled={busy || !maker.trim() || !productName.trim()} onClick={guessByName} className={`w-full ${ui.secondary} text-sm`}>
            写真が無いとき：名前からAIで下書き<CostTag credits={CREDIT_COST.productGuess} />
          </button>
        )}
        {note && <p className="rounded-xl bg-warn-soft p-2 text-xs text-warn-strong">{note} 必ずパッケージの表示と見比べてください。</p>}
        <label className="block space-y-1"><span className={ui.label}>原材料名（パッケージのとおりに）</span>
          <textarea className={`${ui.input} h-24`} value={text} maxLength={1000} onChange={(e) => setText(e.target.value)} placeholder="砂糖、カカオマス、全粉乳、ココアバター／乳化剤（大豆由来）、香料" /></label>
        <div className="space-y-1">
          <p className={ui.label}>アレルゲン</p>
          <div className="flex flex-wrap gap-1.5">
            {ALLERGENS.map((a) => (
              <button key={a.id} onClick={() => toggle(a.id)} className={`rounded-full border px-2.5 py-1 text-xs ${allergens.includes(a.id) ? "border-clay bg-clay-soft font-bold text-clay-strong" : "border-line text-muted"}`}>{a.name}</button>
            ))}
          </div>
        </div>
        <div className="space-y-1">
          <p className={ui.label}>栄養成分（100gあたり。分からなければ空のまま）</p>
          <div className="grid grid-cols-3 gap-2">
            {NUTRITION_KEYS.map((k) => (
              <label key={k} className="space-y-0.5"><span className="text-[11px] text-muted">{NUTRIENT_LABELS[k]}（{k === "kcal" ? "kcal" : "g"}）</span>
                <input className={ui.input} inputMode="decimal" value={nutrition[k] ?? ""} onChange={(e) => setNutrition({ ...nutrition, [k]: numText(e.target.value) })} /></label>
            ))}
          </div>
        </div>
        <ErrorNote err={err} />
        <button disabled={busy || !maker.trim() || !productName.trim() || !text.trim()} onClick={submit} className={`w-full ${ui.primary}`}>登録する</button>
        <p className="text-xs text-muted">{org.settings.shareProducts === false ? "お店の材料にだけ入ります（設定の画面で、みんなの一覧にも入れるようにできます）。" : "みんなの一覧に入れた内容は、ほかのお店も見られます。お店の名前は出ません。"}</p>
      </div>
    </Sheet>
  );
}
