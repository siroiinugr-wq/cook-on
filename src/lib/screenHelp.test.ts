// 画面ごとの使い方と、うまくいかなかったときの答え（画面を足したら screenHelp.ts にも足す）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { errorAnswer } from "./errorAnswer";
import { SCREEN_HELP, screenHelpOf } from "./screenHelp";

const app = readFileSync(join(__dirname, "..", "App.tsx"), "utf8");
const routes = [...app.matchAll(/path="([^"]+)"/g)].map((m) => m[1]).filter((p) => p !== "*" && !p.startsWith("/invite"));

describe("画面の使い方", () => {
  it.each(routes)("%s に使い方がある", (path) => {
    expect(SCREEN_HELP.some((h) => h.paths.includes(path))).toBe(true);
  });
  it("いまの URL から画面を決める", () => {
    expect(screenHelpOf("/")?.key).toBe("recipes");
    expect(screenHelpOf("/recipes/abc")?.key).toBe("recipe");
    expect(screenHelpOf("/recipes/abc/edit")?.key).toBe("recipeEdit");
    expect(screenHelpOf("/recipes/new")?.key).toBe("recipeEdit");
    expect(screenHelpOf("/recipes/abc/label")?.key).toBe("label");
    expect(screenHelpOf("/ingredients/invoices")?.key).toBe("invoices");
    expect(screenHelpOf("/import/photos")?.key).toBe("importPhotos");
    expect(screenHelpOf("/import/imp1")?.key).toBe("importPreview");
    expect(screenHelpOf("/settings/")?.key).toBe("settings");
  });
  it("key は重ならない", () => {
    expect(new Set(SCREEN_HELP.map((h) => h.key)).size).toBe(SCREEN_HELP.length);
  });
});

describe("うまくいかなかったときの答え", () => {
  it("クレジット不足はクレジットの画面へ", () => {
    expect(errorAnswer("クレジットが足りません（残り0 / 必要2）。").link?.to).toBe("/credits");
  });
  it("AIの失敗はクレジットが戻ったと言う", () => {
    expect(errorAnswer("AIが答えませんでした。クレジットは使われていません。").creditSafe).toBe(true);
  });
  it("メールの確認は権限より先に当てる", () => {
    expect(errorAnswer("メールアドレスの確認がまだです。").why).toContain("メールアドレス");
  });
  it("役割で断られたら役割の説明", () => {
    expect(errorAnswer("この操作は原価を扱える役割の人だけが使えます。").why).toContain("役割");
    expect(errorAnswer("この操作の権限がありません。 Missing or insufficient permissions.").why).toContain("役割");
  });
  it("どれにも当たらなくても答えがある", () => {
    const a = errorAnswer("うまくいきませんでした。");
    expect(a.why).toBeTruthy();
    expect(a.todo.length).toBeGreaterThan(0);
  });
});
