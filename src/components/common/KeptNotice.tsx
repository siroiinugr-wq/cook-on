// AIで作った案が端末に残っているときの知らせ（hooks/useKept.ts）。「捨てる」で消す
import { keptLabel } from "../../hooks/useKept";

export function KeptNotice({ at, onDrop, what = "AIの案" }: { at: number | null; onDrop: () => void; what?: string }) {
  if (!at) return null;
  return (
    <p className="flex flex-wrap items-center gap-x-2 rounded-lg bg-sand px-3 py-1.5 text-xs text-ink-soft">
      <span>{keptLabel(at)} に作った{what}が残っています（この端末に自動で保存。確定するまで消えません）。</span>
      <button className="text-muted underline" onClick={onDrop}>捨てる</button>
    </p>
  );
}
