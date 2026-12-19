// ナビの行き先が、今ある画面・欄を指しているか（画面や id を変えたらナビも直す。AI経理と同じ確かめ方）
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { allNavHits, navBlocked, searchNav } from "./navTree";

const root = join(__dirname, "..");
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) && !f.includes(".test.") ? [p] : [];
});
const source = files(root).map((f) => readFileSync(f, "utf8")).join("\n");
const app = readFileSync(join(root, "App.tsx"), "utf8");
const routes = new Set([...app.matchAll(/path="([^"]+)"/g)].map((m) => m[1]));

describe("ナビ", () => {
  const hits = allNavHits();
  it.each(hits.map((h) => [`${h.kind.label} > ${h.source.label}`, h.leaf.to]))("%s → %s は今ある画面", (_, to) => {
    const [path, hash] = to.split("#");
    expect(routes.has(path)).toBe(true);
    if (hash) expect(source).toMatch(new RegExp(`id="${hash}"|id: "${hash}"`));
  });
  it("言葉で探せる", () => {
    expect(searchNav("ラベル").some((h) => h.source.key === "label")).toBe(true);
    expect(searchNav("ﾚｼｰﾄ").some((h) => h.source.key === "receipt")).toBe(true);
    expect(searchNav("作り方 解除").some((h) => h.source.key === "notices")).toBe(true);
    expect(searchNav("")).toEqual([]);
  });
  it("役割でできないものは理由を出す", () => {
    const leaf = hits.find((h) => h.source.key === "tidy")!.leaf;
    expect(navBlocked(leaf, { edit: true, money: false, admin: false })).toContain("原価");
    expect(navBlocked(leaf, { edit: true, money: true, admin: false })).toBeNull();
  });
});
