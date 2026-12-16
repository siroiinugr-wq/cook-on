// 店頭のポップ（品名・英語の品名・説明・値段のカード）。レシピの pop に英語の品名と説明を任意で持つ（2026-12-16 MASA）。
// 用紙・値段の書き方・説明の長さはここ1か所。画面（components/pop・lib/popImage.ts）と AI の下書き（ai/popDraft.ts）が同じものを読む。
import { fromExTax, TAX_RATES } from "./cost";
import type { LabelPaper } from "./label";

/** レシピの pop（どれも任意） */
export interface RecipePop {
  /** 英語の品名（Baked strawberry tart） */
  nameEn?: string;
  /** お客さまに見せる説明。改行はそのまま（ポップでは行ごとに真ん中そろえ） */
  description?: string;
}

export const POP_LIMITS = { nameEn: 60, description: 200 } as const;

const str = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\r\n?/g, "\n").trim().slice(0, max) : "");

/** 画面や AI から来た値をそろえる。空なら undefined（レシピに pop を残さない） */
export function sanitizePop(raw: unknown): RecipePop | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  const nameEn = str(r.nameEn, POP_LIMITS.nameEn).replace(/\n/g, " ");
  // 空の行は2行まで（説明の段落を分けるくらい）
  const description = str(r.description, POP_LIMITS.description).replace(/\n{3,}/g, "\n\n");
  if (!nameEn && !description) return undefined;
  return { ...(nameEn ? { nameEn } : {}), ...(description ? { description } : {}) };
}

/**
 * ポップの用紙。名刺サイズ（91×55mm）が基本（MASA 必須）。A4 の面付けは市販の名刺用紙（10面・上11mm・左14mm）に合わせる。
 * 形はラベルと同じ LabelPaper なので、印刷の部品（PrintGrid・テスト印刷・ずれ直し）をそのまま使える
 */
export const POP_PAPERS: LabelPaper[] = [
  { id: "card-a4", name: "名刺サイズ 91×55mm（A4に10枚）", w: 91, h: 55, sheet: { cols: 2, rows: 5, top: 11, left: 14 } },
  { id: "card", name: "名刺サイズ 91×55mm（1枚ずつ・名刺の用紙）", w: 91, h: 55 },
  { id: "a6-a4", name: "A6 横 148×105mm（A4に2枚）", w: 148, h: 105, sheet: { cols: 1, rows: 2, top: 43.5, left: 31 } },
  { id: "hagaki", name: "はがき 横 148×100mm（1枚ずつ）", w: 148, h: 100 },
  { id: "a5-a4", name: "A5 横 210×148mm（A4に2枚）", w: 210, h: 148, sheet: { cols: 1, rows: 2, top: 0, left: 0 } },
];

export function popPaperOf(id: string | null | undefined): LabelPaper {
  const hit = POP_PAPERS.find((p) => p.id === id);
  if (hit) return hit;
  const m = /^custom:(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)$/.exec(id ?? "");
  if (m) {
    const w = Math.max(30, Math.min(297, Number(m[1])));
    const h = Math.max(20, Math.min(297, Number(m[2])));
    return { id: `custom:${w}x${h}`, name: `自由な大きさ ${w}×${h}mm`, w, h };
  }
  return POP_PAPERS[0];
}

/** 値段の書き方。500yen（写真の見本）・500円・¥500 */
export const POP_PRICE_FORMATS = [
  { id: "yen", label: "500yen" },
  { id: "en", label: "500円" },
  { id: "sign", label: "¥500" },
] as const;
export type PopPriceFormat = (typeof POP_PRICE_FORMATS)[number]["id"];

/** 枠：なし・黒の細い線・赤と黒の二重（写真の見本） */
export const POP_BORDERS = [
  { id: "none", label: "枠なし" },
  { id: "line", label: "黒の線" },
  { id: "double", label: "赤と黒の二重" },
] as const;
export type PopBorder = (typeof POP_BORDERS)[number]["id"];

export const POP_FONTS = [
  { id: "mincho", label: "明朝（見本の字）" },
  { id: "gothic", label: "ゴシック" },
] as const;
export type PopFont = (typeof POP_FONTS)[number]["id"];

export interface PopStyle {
  border: PopBorder;
  font: PopFont;
  priceFormat: PopPriceFormat;
  /** 値段の横に小さく「税込」 */
  taxNote: boolean;
  /** 普通紙に刷って切るときの薄い切り取り線 */
  cutGuide: boolean;
}
export const DEFAULT_POP_STYLE: PopStyle = { border: "none", font: "mincho", priceFormat: "yen", taxNote: false, cutGuide: true };

/**
 * ポップに出す値段（税込・円）。お客さまに見せる値段は総額（税込）で書く決まり（総額表示）なので、税抜の売価から直す。
 * 税率はレシピの税率（店内10%のドリンクなど）→ お店の既定 → 持ち帰り8%。
 * 売価の税込・税抜の設定（sellingTaxRate・settings.sellTaxRate）が無い店舗でも動くよう、ここで1か所だけ読む
 */
export function popPriceYen(
  recipe: { sellingPrice?: number | null; sellingTaxRate?: number | null },
  settings?: { sellTaxRate?: unknown } | null,
): number | null {
  const ex = recipe.sellingPrice;
  if (typeof ex !== "number" || !(ex > 0)) return null;
  const rate = recipe.sellingTaxRate === 0.08 || recipe.sellingTaxRate === 0.1 ? recipe.sellingTaxRate
    : settings?.sellTaxRate === 0.08 || settings?.sellTaxRate === 0.1 ? settings.sellTaxRate
    : TAX_RATES.takeout;
  return fromExTax(ex, rate);
}

/** 値段の文字（500yen・1,200円・¥1,200） */
export function popPriceText(yen: number | null | undefined, fmt: PopPriceFormat): string {
  if (typeof yen !== "number" || !Number.isFinite(yen) || yen <= 0) return "";
  const n = Math.round(yen).toLocaleString("ja-JP");
  return fmt === "sign" ? `¥${n}` : fmt === "en" ? `${n}円` : `${n}yen`;
}

/** 手で打った値段（「500」「500円」「¥1,200」）を数にする。数が無ければ null */
export function parsePopPrice(s: string): number | null {
  const d = s.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/[^\d]/g, "");
  const n = Number(d);
  return d && n > 0 ? n : null;
}
