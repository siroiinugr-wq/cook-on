// ポップ1枚の見た目。画面の見本と印刷で同じ部品（中身は lib/popImage.ts の SVG。書き出しと同じ並び）
import { useMemo } from "react";
import type { PopStyle } from "@shared/pop";
import { layoutPop, popSvgInner, type PopData } from "../../lib/popImage";

export function PopCard({ d, w, h, style, guide = false, fluid = false }: {
  d: PopData; w: number; h: number; style: PopStyle;
  /** 普通紙で切るときの薄い線（印刷のときだけ） */
  guide?: boolean;
  /** 画面では幅に合わせて縮める（大きい用紙でもはみ出さない） */
  fluid?: boolean;
}) {
  const html = useMemo(() => popSvgInner(layoutPop(d, w, h, style), style, guide), [d, w, h, style, guide]);
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox={`0 0 ${w} ${h}`}
      style={fluid ? { width: `${w}mm`, maxWidth: "100%", height: "auto", display: "block" } : { width: `${w}mm`, height: `${h}mm`, display: "block" }}
      dangerouslySetInnerHTML={{ __html: html }} />
  );
}
