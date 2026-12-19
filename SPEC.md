# SPEC.md（仕様）

めったに変わらないことだけを書く。進み具合は書かない（PR の説明へ）。

## 目的
菓子・食品業向けの、レシピ管理と原価計算の SaaS。

## 基本情報・構成・コマンド
- 案件メモ `docs/PROJECT_MEMO.md` の「基本情報」「構成」「よく使うコマンド」が正本。ここには書き写さない
- Firebase プロジェクト ID：`cook-on-plaz`（コマンドには必ず `--project cook-on-plaz` を付ける）
- リポジトリ：`siroiinugr-wq/cook-on`

## 全アプリ共通の決まり
- ホーム画面に追加するボタン（PWA）を付ける
- 新しい版が出たら画面で知らせる
- 公開は毎回 MASA が手で行う（OMNI＝ig-saas だけは以前からの夜間公開を使う）
- 画面にはニックネームを出し、メールアドレスは出さない
- 作りは COOK ON（cook-on）の `public/a2hs.js`・`public/update-check.js`・`scripts/stamp-version.mjs` を手本にする（OMNI は「新しい版の知らせ」を画面の部品 `src/components/UpdateBanner.tsx` で出している）。細かい決まりの正本は Claude 側のスキル firebase-saas-dev。GPT はこの4行と手本のコードに合わせる

## 決定事項（日付つきで1行ずつ足す）
- 2026-12-16: Claude と GPT の共同作業のため AGENTS.md・SPEC.md・PR テンプレート・監査の依頼文を入れた
- 2026-12-16: 案件メモを CLAUDE.md から docs/PROJECT_MEMO.md に移した（CLAUDE.md は AGENTS.md と案件メモを読み込むだけ）
- 2026-12-16: 開発タスクは Linear に集約し、Claude が開発、GPT が検証・改善提案を担当する。運用手順は AGENTS.md に記載。
- 2026-12-19: AI経理と同じ「ナビ」（/guide）を入れた。未入力のあるレシピをお知らせに出し、チェックしてまとめて解除できる（解除はお店で共通）
- 2026-12-19: main へのマージで本番へ自動公開する（GitHub Actions「本番に出す」、手順は docs/release.md）。Mac からの手での公開も残す
- 2026-12-19: 栄養成分は5項目（熱量・たんぱく質・脂質・炭水化物・食塩相当量）がそろって初めて「分かる」。空欄は未入力で0とは別（明示した0は有効）。一部だけの入力も下書きとして保存できるが、ラベルには出さない。判定は shared/nutrition.ts の missingNutrients の1か所
- 2026-12-19: 材料のアレルゲンは「確かめた」のチェックを入れたときだけ確認済み（値段・成分だけ直して保存しても未確認のまま）
- 2026-12-19: 順番は「マージ → 本番に出す → Claude が公開を確かめて Linear を Done（【公開済み】）→ GPT が検証」。GPT は /version.json の版が合ってから始める（AGENTS.md「公開と検証の順番」）
- 2026-12-19: 栄養成分表示を「入れる」ラベル（お店の設定 labelNutrition が既定、商品ごとに外せる）は、5項目がそろうまで印刷・画像の書き出しをさせない。入れないラベルは止めず「省略できるのは小規模事業者などだけ」と注意を出す（MASA 質問2。判定は src/lib/labelBuild.ts の nutritionBlocked）
- 2026-12-19: ニックネームは、新しく店舗を作る・招待で入るときに、ほかの店舗で決めたもの（いちばん新しいもの）を写す（MASA 質問1。shared/nickname.ts の inheritNickname）
- 2026-12-19: 画面が中身を全部持っているマップ（材料の栄養成分・お店の設定の役割の呼び方）は saveDoc の replace（mergeFields）で丸ごと置き換える。ふつうの merge は中のキーを1つずつ足すので、消した項目が旧値のまま残った（GPT 本番再検証）。デモの保存も本番と同じ足し方にした
