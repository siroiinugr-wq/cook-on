// ラベルの保存方法：常温・要冷蔵・要冷凍から選ぶか、自由に書く（2026-12-16 MASA）。
// 決まった文は shared/label.ts の STORAGE_PRESETS（食品表示基準でよく使う書き方。冷蔵は10℃以下、冷凍は-18℃以下）
import { useRef, useState } from "react";
import { DEFAULT_STORAGE, STORAGE_PRESETS, storageKind, storagePreset } from "@shared/label";
import { ui } from "../common/ui";

export function StorageField({ value, onChange, inputClass, label = "保存方法" }: { value: string; onChange: (text: string) => void; inputClass: string; label?: string }) {
  const preset = storagePreset(value || DEFAULT_STORAGE);
  const [free, setFree] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const isFree = free || preset === null;
  const chip = (on: boolean) => `rounded-full border px-3 py-1 text-sm ${on ? "border-clay bg-clay text-white" : "border-line-strong bg-paper text-ink-soft"}`;
  const kind = storageKind(value);
  return (
    <div className="space-y-1">
      <span className={ui.label}>{label}</span>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={label}>
        {STORAGE_PRESETS.map((p) => (
          <button key={p.kind} type="button" className={chip(!isFree && preset === p.kind)} onClick={() => { setFree(false); onChange(p.text); }}>{p.label}</button>
        ))}
        <button type="button" className={chip(isFree)} onClick={() => { setFree(true); setTimeout(() => ref.current?.focus(), 0); }}>自由に書く</button>
      </div>
      <input ref={ref} className={inputClass} value={value} maxLength={120} placeholder={DEFAULT_STORAGE}
        onChange={(e) => { setFree(true); onChange(e.target.value); }} />
      {isFree && (
        <span className="block text-xs text-muted">
          例：「開封後は冷蔵庫に入れ、お早めにお召し上がりください」「要冷蔵（10℃以下）解凍後は再冷凍しないでください」。
          {kind !== "ambient" && `（${kind === "frozen" ? "要冷凍" : "要冷蔵"}として扱います）`}
        </span>
      )}
    </div>
  );
}
