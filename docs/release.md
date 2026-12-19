# 公開の手順（COOK ON）

2026-12-19 から、**PR をマージすると GitHub が本番へ出す**（`.github/workflows/deploy.yml`「本番に出す」）。
Mac で `git pull` → `npm run release` をしなくてよい。Mac から手で出す方法もそのまま使える。

```
PR をマージ（main に入る）
   ↓  自動
テスト → 組み立て（本番とお試し版）→ 本番へ（画面・関数・ルール・索引・Storage）
   ↓  5〜15分
https://cook.iwakuni-design.com に出る。開いたままの画面には「読み込み直す」が出る
```

- テストか組み立てが通らないと、本番へは何も出ずに止まる（GitHub からメールが届く）
- 説明だけの変更（`.md`・`docs/`）では動かない
- 出し直したいとき：GitHub の **Actions** タブ →「本番に出す」→ **Run workflow**
- 続けてマージしたときは、前の公開が終わってから順に出る

## 気をつけること

- **マージ＝公開**。Firestore・Storage のルールを変えた PR は、見られる時間（昼）にマージする。出たらオーナーで入って、レシピ・材料・仕入れ・設定が開けるか確かめる
- **関数を消す変更**は自動では消さずに止まる。Mac から `cd ~/cook-on && git pull && npx firebase deploy --only functions --project cook-on-plaz` を出して、聞かれたら答える
- Mac の `.env.local`・`functions/.env` を書き換えたら、下の 3 も貼り直す（古いままだと古い設定で出る）

## 初回だけの準備（MASA が自分でやる）

GitHub の機械が MASA の代わりに出すための鍵と、Mac にしかない接続設定を GitHub に預ける。
2026-11-07 に夜間の自動公開のために一度やっていれば、1〜3 は済んでいる（Secrets の画面に3つの名前があれば OK）。

### 1. サービスアカウントを作る

[Google Cloud のサービスアカウント](https://console.cloud.google.com/iam-admin/serviceaccounts?project=cook-on-plaz)を開く。
`github-deploy` が既にあれば 2 へ。

1. 「サービスアカウントを作成」→ 名前：`github-deploy` →「作成して続行」
2. ロールを足す（OMNI で最後まで通った10個）
   - Firebase 管理者（Firebase Admin）
   - Cloud Functions 管理者（Cloud Functions Admin）
   - サービス アカウント ユーザー（Service Account User）
   - Datastore インデックス管理者（Cloud Datastore Index Admin）
   - Secret Manager のシークレット アクセサー（Secret Manager Secret Accessor）
   - Secret Manager 管理者（Secret Manager Admin）
   - Artifact Registry 書き込み（Artifact Registry Writer）
   - Artifact Registry 管理者（Artifact Registry Administrator）
   - Cloud Scheduler 管理者（Cloud Scheduler Admin）
   - Cloud Run 管理者（Cloud Run Admin）
3. 「完了」

### 2. 鍵を GitHub に預ける（FIREBASE_SERVICE_ACCOUNT）

サービスアカウント `github-deploy` →「キー」→「鍵を追加」→「新しい鍵を作成」→ **JSON** →「作成」（ファイルが落ちてくる）。

[リポジトリの Secrets](https://github.com/siroiinugr-wq/cook-on/settings/secrets/actions) →「New repository secret」
→ Name：`FIREBASE_SERVICE_ACCOUNT` → Secret：JSON ファイルの**中身を全部**（`{` から `}` まで）→「Add secret」。

**この鍵は本番を操作できる。** メールやチャットに貼らない。貼り終わったら落ちてきたファイルは消す。

### 3. Mac にしかない接続設定を預ける（APP_ENV・FUNCTIONS_ENV）

Mac のターミナルで中身を表示する（どちらも1回でコピペ）：

```
cd ~/cook-on && cat .env.local
```
```
cd ~/cook-on && cat functions/.env
```

- 1つめの中身 → 「New repository secret」→ Name：`APP_ENV`（**必須**。画面に埋め込まれる公開の値で、秘密ではない）
- 2つめの中身 → Name：`FUNCTIONS_ENV`（`STAFF_EMAILS`＝運営スタッフ。ファイルが無ければ作らなくてよい）

### 4. 一度試す

Actions タブ →「本番に出す」→ Run workflow。緑のチェックが付けば通っている。
赤く止まったらログを開き、エラーの全文を Claude に渡せば直せる。

## 困ったとき

- **「Secrets に APP_ENV がありません」** … 3 がまだ
- **「公開を止めました：…設定が入っていません」** … APP_ENV の中身が違う。3 を貼り直す
- **「Permission denied」「caller does not have permission」「403」** … ロールが足りない。エラーに出た権限名で検索して 1 で足す（すぐ効く）
- **「credentials_json」「must specify exactly one of」** … 2 がまだ、または中身が欠けている
- **Stripe や Gemini の鍵（secret）が無いと言われる** … Mac から出しても同じく止まる。`firebase functions:secrets:set` で入れる（`docs/stripe.md`）
- **関数の削除が必要だと言われて止まる** … 上の「気をつけること」
