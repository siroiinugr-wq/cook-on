// 下から出るシート（スマホ）／中央のダイアログ（広い画面）。材料の編集などに使う
// dirty（保存していない変更がある）のときは、外を押す・Esc・×で閉じる前に確かめる（保存忘れ防止、2026-12-16）
import { useEffect, useRef, type ReactNode } from "react";
import { Icon } from "./Icon";
import { useConfirm } from "./ConfirmDialog";

export function Sheet({ title, onClose, children, dirty = false }: { title: string; onClose: () => void; children: ReactNode; dirty?: boolean }) {
  const confirm = useConfirm();
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const asking = useRef(false);
  const tryClose = useRef<() => void>(() => {});
  tryClose.current = async () => {
    if (!dirtyRef.current) return onClose();
    if (asking.current) return;
    asking.current = true;
    const ok = await confirm({ title: "保存していない変更があります", body: "閉じると、直した内容は消えます。戻って下の「保存する」を押してください。", ok: "保存せずに閉じる", cancel: "戻る" });
    asking.current = false;
    if (ok) onClose();
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && tryClose.current();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 sm:items-center" role="dialog" aria-modal="true" onClick={() => tryClose.current()}>
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-paper p-5 sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-bold">{title}</h2>
          <button type="button" onClick={() => tryClose.current()} className="rounded-lg p-1 text-muted" aria-label="閉じる"><Icon name="close" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}
