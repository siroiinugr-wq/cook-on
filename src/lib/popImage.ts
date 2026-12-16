// 店頭のポップ1枚の組み立て（mm）。画面の見本・印刷・SVG・PNG が同じ並びを使う（ラベルの lib/labelImage.ts と同じ考え方）。
// 見本（MASA の写真）：白いカードに太い品名、真ん中そろえの説明2〜3行、左下に英語の品名、右下に値段。枠は無し／赤と黒の二重
import { LABEL_FONT, saveBlob, withDpi } from "./labelImage";
import type { PopStyle } from "@shared/pop";

export { saveBlob };

/** 1枚に出すもの（値段は書き方を決めたあとの文字） */
export interface PopData { name: string; nameEn: string; description: string; price: string }

export const POP_MINCHO = `"Hiragino Mincho ProN","Hiragino Mincho Pro","Yu Mincho","YuMincho","BIZ UDPMincho","Noto Serif JP",serif`;
export const popFont = (s: Pick<PopStyle, "font">) => (s.font === "gothic" ? LABEL_FONT : POP_MINCHO);
const POP_DPI = 600;

export interface PopText { x: number; y: number; s: string; size: number; bold: boolean; anchor: "start" | "middle" | "end" }
export interface PopRect { inset: number; stroke: number; color: string }
export interface PopLayout { w: number; h: number; texts: PopText[]; rects: PopRect[]; /** 説明が下限の字でも入りきらない */ overflow: boolean }

type Measure = (s: string, size: number, bold: boolean) => number;

const NO_START = /^[、。，．,.!?！？）」』】〕・ーぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ々]/u;

/** 1文字ずつ折り返す。英字の単語は切らないようにする（入らない長い単語だけ切る） */
function wrap(text: string, max: number, m: (s: string) => number): string[] {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    const tokens = para.match(/[A-Za-z0-9'’\-.,!?&]+ ?|./gu) ?? [""];
    let cur = "";
    for (const t of tokens) {
      // 行の頭に来ない字（、。）ー ゃ など）は前の行に入れる（少しはみ出しても読みやすさを優先）
      if (cur && m((cur + t).trimEnd()) > max && !NO_START.test(t)) {
        out.push(cur.trimEnd());
        cur = t.trimStart();
        while (m(cur) > max && cur.length > 1) {
          // 1語が1行より長いとき
          let i = cur.length - 1;
          while (i > 1 && m(cur.slice(0, i)) > max) i--;
          out.push(cur.slice(0, i));
          cur = cur.slice(i);
        }
      } else cur += t;
    }
    out.push(cur.trimEnd());
  }
  return out;
}

export function popLayout(d: PopData, w: number, h: number, style: PopStyle, m: Measure): PopLayout {
  const u = Math.min(w / 91, h / 55);
  const rects: PopRect[] = style.border === "double"
    ? [{ inset: 2.4 * u, stroke: 0.9 * u, color: "#c8161d" }, { inset: 3.45 * u, stroke: 0.3 * u, color: "#111" }]
    : style.border === "line" ? [{ inset: 2.6 * u, stroke: 0.3 * u, color: "#111" }] : [];
  const pad = (style.border === "none" ? 5 : 6.2) * u;
  const cw = w - pad * 2;
  const texts: PopText[] = [];
  const name = d.name.trim();
  const en = d.nameEn.trim();
  const price = d.price.trim();
  const desc = d.description.trim();

  // 下の行：英語の品名（左）と値段（右）。値段が先に場所をとり、英語は残りに入るまで縮める
  const priceSize = 3.9 * u;
  const priceW = price ? m(price, priceSize, true) : 0;
  let enSize = 2.8 * u;
  const enMax = cw - (price ? priceW + 3 * u : 0);
  while (en && enSize > 1.5 * u && m(en, enSize, false) > enMax) enSize -= 0.1 * u;
  const hasBottom = !!(en || price);
  const bottomBase = h - pad - 0.6 * u;
  if (en) texts.push({ x: pad + (price ? 0 : cw / 2) , y: bottomBase, s: en, size: enSize, bold: false, anchor: price ? "start" : "middle" });
  if (price) texts.push({ x: en ? w - pad : w / 2, y: bottomBase, s: price, size: priceSize, bold: true, anchor: en ? "end" : "middle" });
  const top = pad;
  const bottom = hasBottom ? bottomBase - priceSize * 0.9 - 2.2 * u : h - pad;
  const room = bottom - top;

  // 品名：1行に入るまで縮める。下限でも入らなければ2行
  let nameSize = 4.6 * u;
  while (name && nameSize > 2.4 * u && m(name, nameSize, true) > cw) nameSize -= 0.1 * u;
  const nameLines = name ? wrap(name, cw, (s) => m(s, nameSize, true)) : [];
  const nameLH = nameSize * 1.25;
  const nameH = nameLines.length * nameLH;
  const gap = desc ? 2.2 * u : 0;

  // 説明：場所に入るまで縮める（下限 1.8u ≒ 5pt）
  let descSize = 3.4 * u;
  let lines: string[] = [];
  let overflow = false;
  for (;;) {
    lines = desc ? wrap(desc, cw, (s) => m(s, descSize, false)) : [];
    const need = nameH + gap + lines.length * descSize * 1.5;
    if (need <= room || !desc) break;
    if (descSize <= 1.8 * u) { overflow = true; break; }
    descSize = Math.max(1.8 * u, descSize - 0.1 * u);
  }
  const descLH = descSize * 1.5;
  const block = nameH + gap + lines.length * descLH;
  // 品名と説明のまとまりを、上と下の行のあいだの真ん中に（少し上寄り）
  let y = top + Math.max(0, (room - block) * 0.45);
  for (const s of nameLines) { texts.push({ x: w / 2, y: y + nameSize * 0.9, s, size: nameSize, bold: true, anchor: "middle" }); y += nameLH; }
  y += gap;
  for (const s of lines) { texts.push({ x: w / 2, y: y + descSize * 0.95, s, size: descSize, bold: false, anchor: "middle" }); y += descLH; }
  return { w, h, texts, rects, overflow };
}

let ctx: CanvasRenderingContext2D | null = null;
export function popMeasurer(font: string): Measure {
  ctx ??= typeof document !== "undefined" ? document.createElement("canvas").getContext("2d") : null;
  return (s, size, bold) => {
    if (!ctx) return Array.from(s).length * size;
    ctx.font = `${bold ? "bold " : ""}${size * 10}px ${font}`;
    return ctx.measureText(s).width / 10;
  };
}

export function layoutPop(d: PopData, w: number, h: number, style: PopStyle): PopLayout {
  return popLayout(d, w, h, style, popMeasurer(popFont(style)));
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const n = (v: number) => Math.round(v * 1000) / 1000;

/** SVG の中身（画面の見本と書き出しで共通）。guide＝普通紙で切るときの薄い線 */
export function popSvgInner(L: PopLayout, style: PopStyle, guide = false): string {
  const font = popFont(style);
  const rects = L.rects.map((r) => `<rect x="${n(r.inset)}" y="${n(r.inset)}" width="${n(L.w - r.inset * 2)}" height="${n(L.h - r.inset * 2)}" fill="none" stroke="${r.color}" stroke-width="${n(r.stroke)}"/>`).join("");
  const texts = L.texts.map((t) => `<text x="${n(t.x)}" y="${n(t.y)}" font-size="${n(t.size)}"${t.bold ? ' font-weight="bold"' : ""} text-anchor="${t.anchor}">${esc(t.s)}</text>`).join("");
  const g = guide ? `<rect x="0.05" y="0.05" width="${n(L.w - 0.1)}" height="${n(L.h - 0.1)}" fill="none" stroke="#bbb" stroke-width="0.1"/>` : "";
  return `<rect width="${L.w}" height="${L.h}" fill="#fff"/>${g}${rects}<g fill="#111" font-family='${font}' xml:space="preserve">${texts}</g>`;
}

async function fontsReady(): Promise<void> {
  try { await document.fonts?.ready; } catch { /* 字が読めなくても描ける */ }
}

export async function popSvg(d: PopData, w: number, h: number, style: PopStyle): Promise<Blob> {
  await fontsReady();
  const L = layoutPop(d, w, h, style);
  return new Blob([`<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${w}mm" height="${h}mm" viewBox="0 0 ${w} ${h}">${popSvgInner(L, style)}</svg>`], { type: "image/svg+xml" });
}

/** 600dpi の PNG（大きさ mm を画像に書くので、Word・Illustrator に実寸で入る） */
export async function popPng(d: PopData, w: number, h: number, style: PopStyle): Promise<Blob> {
  await fontsReady();
  const L = layoutPop(d, w, h, style);
  const k = POP_DPI / 25.4;
  const c = document.createElement("canvas");
  c.width = Math.round(w * k);
  c.height = Math.round(h * k);
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, c.width, c.height);
  for (const r of L.rects) {
    g.strokeStyle = r.color;
    g.lineWidth = r.stroke * k;
    g.strokeRect(r.inset * k, r.inset * k, (w - r.inset * 2) * k, (h - r.inset * 2) * k);
  }
  g.fillStyle = "#111";
  g.textBaseline = "alphabetic";
  const font = popFont(style);
  for (const t of L.texts) {
    g.font = `${t.bold ? "bold " : ""}${t.size * k}px ${font}`;
    g.textAlign = t.anchor === "middle" ? "center" : t.anchor === "end" ? "right" : "left";
    g.fillText(t.s, t.x * k, t.y * k);
  }
  const blob = await new Promise<Blob>((ok, ng) => c.toBlob((b) => (b ? ok(b) : ng(new Error("画像を作れませんでした"))), "image/png"));
  return withDpi(blob, POP_DPI);
}
