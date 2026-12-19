// ナビ（/guide）の道すじ。AI経理のナビ（MASA 2026-12-12）と同じ形：何をしたいか → どこから → 手で・画像から → 行き先の画面へ。
// 行き先は今ある画面だけ（ナビは道案内だけで何も作らない）。機能を足したら、ここも見直してナビからたどり着けるようにする。
// 行き先が今ある画面・欄を指しているかは navTree.test.ts で確かめる（画面や id を変えたらナビも直す）
export type NavMethod = "manual" | "image";

export interface NavLeaf {
  /** 行き先（#… はその欄へ動く。hooks/useHashScroll.ts） */
  to: string;
  button: string;
  what: string; // 何が起きるか
  next: string[]; // このあとの流れ
  /** 編集できる人だけ（見るだけの人には出さない） */
  needEdit?: boolean;
  /** 経営の情報（仕入れ値・原価）を見られる人だけ */
  needMoney?: boolean;
  /** 管理者だけ（お店の設定） */
  needAdmin?: boolean;
}

export interface NavSource {
  key: string;
  label: string;
  hint: string;
  /** 手で・画像からを選ばずに、そのまま行き先へ */
  leaf?: NavLeaf;
  methods?: Partial<Record<NavMethod, NavLeaf>>;
  /** その入れ方が無いときの説明 */
  missing?: Partial<Record<NavMethod, string>>;
}

export interface NavKind {
  key: "recipe" | "price" | "material" | "make" | "check" | "setup";
  label: string;
  hint: string;
  sources: NavSource[];
}

export const NAV: NavKind[] = [
  {
    key: "recipe", label: "レシピを入れる", hint: "新しいレシピ・ノートや本・ほかのアプリの表",
    sources: [
      {
        key: "new", label: "1つずつ入れる", hint: "新しいレシピ・試作",
        methods: {
          manual: {
            to: "/recipes/new", button: "新しいレシピへ", needEdit: true,
            what: "名前・材料と分量・作り方を入れます。分類を選ぶと、似たレシピをコピーして始められます。",
            next: ["材料を選ぶ（無ければその場で登録）", "作り方を入れて「保存」", "レシピの画面の「次にやること」で、仕入れ値・アレルゲン・売価を埋める"],
          },
          image: {
            to: "/import/photos", button: "写真から取り込みへ", needEdit: true,
            what: "ノート・本・メモを撮ると、AIが材料と分量・作り方を読みます（手書きも読めます）。1枚1クレジットです。",
            next: ["撮る（何枚でも。続きのページもまとめて読みます）", "読んだ結果を見くらべて直す", "「保存」でレシピになる"],
          },
        },
      },
      {
        key: "file", label: "ほかのアプリ・表から", hint: "CSV・Excel・メモの文章をまとめて",
        leaf: {
          to: "/import", button: "ファイルの取り込みへ", needEdit: true,
          what: "ほかのアプリの書き出し（CSV・Excel）や文章を貼ると、AIがレシピごとに分けて読みます。材料はお店の材料と自動で結びます。",
          next: ["ファイルを選ぶか、文章を貼る", "取り込みの確認画面で直す", "「保存」でまとめてレシピになる"],
        },
      },
      {
        key: "homemade", label: "お店で作る材料のレシピ", hint: "タルト生地・カスタードなど",
        leaf: {
          to: "/tidy#homemade", button: "お店で作る材料へ", needMoney: true,
          what: "お店で作る材料をレシピに結ぶと、値段とアレルゲンがレシピの中身から入ります。レシピの画面の「このレシピを材料として使う」からも結べます。",
          next: ["材料ごとに、作るレシピを選ぶ", "レシピが無ければ「レシピを作る」"],
        },
      },
    ],
  },
  {
    key: "price", label: "仕入れ値を入れる", hint: "レシート・納品書・AI経理・ネットの値段",
    sources: [
      {
        key: "receipt", label: "レシート・納品書から", hint: "買ったときの明細",
        methods: {
          image: {
            to: "/ingredients/invoices", button: "レシートの読み込みへ", needMoney: true,
            what: "レシートや納品書を撮ると、AIが品名・量・値段を読み、お店の材料に結びます。1枚1クレジットです。",
            next: ["撮る（何枚でも）", "結び先と量を確かめる", "「反映」で材料の仕入れ値が最新になる"],
          },
          manual: {
            to: "/ingredients", button: "材料の一覧へ", needMoney: true,
            what: "材料を開いて、仕入れ値と量（税抜・税込を選べます）を入れます。",
            next: ["材料を探して開く", "仕入れ値と量を入れて「保存」", "使っているレシピの原価が計算し直される"],
          },
        },
      },
      {
        key: "keiri", label: "AI経理から届いた明細", hint: "AI経理で承認したレシート",
        leaf: {
          to: "/ingredients/invoices", button: "仕入れの画面へ", needMoney: true,
          what: "AI経理とつないでいると、承認したレシートの明細がここに届きます。読み込むと材料の仕入れ値が最新になります。",
          next: ["「AI経理から届いた明細」を開く", "結び先を確かめて反映"],
        },
      },
      {
        key: "web", label: "ネットの値段で埋める", hint: "仕入れ値が空・参考価格のままの材料",
        leaf: {
          to: "/tidy#price", button: "仕入れ値の整理へ", needMoney: true,
          what: "参考価格で入るものは無料で入れ、残りはAIがネットで今の値段を調べます（1品1クレジット）。",
          next: ["空の材料・参考価格のままの材料を見る", "「AIがネットで調べて入れる」", "お店の値段が分かったら直す"],
        },
      },
    ],
  },
  {
    key: "material", label: "材料・既製品・包装を登録する", hint: "材料・パッケージの商品・袋や脱酸素剤",
    sources: [
      {
        key: "ingredient", label: "材料", hint: "小麦粉・バターなど",
        leaf: {
          to: "/ingredients", button: "材料の一覧へ", needEdit: true,
          what: "材料を足す・直す・アレルゲンを確かめる画面です。成分表（共有の材料）に結ぶと、栄養成分・アレルゲンの目安・参考価格が入ります。",
          next: ["右上の「登録」か、材料を開く", "アレルゲンを確かめて「保存」"],
        },
      },
      {
        key: "product", label: "既製品（パッケージの商品）", hint: "チョコ・ジャムなど買ってそのまま使うもの",
        methods: {
          image: {
            to: "/products", button: "既製品の画面へ", needEdit: true,
            what: "パッケージの裏を撮ると、AIが原材料・アレルゲンを下書きします（1クレジット）。表の写真は商品の画像になります。",
            next: ["裏（と表）を撮る", "下書きを確かめて「登録」", "お店の材料に入る"],
          },
          manual: {
            to: "/products", button: "既製品の画面へ", needEdit: true,
            what: "メーカー・商品名・原材料・アレルゲンを手で入れて登録します。ほかのお店が登録した既製品も探せます。",
            next: ["探して、無ければ登録", "お店の材料に入る"],
          },
        },
      },
      {
        key: "packaging", label: "包装資材・包装セット", hint: "袋・脱酸素剤・箱",
        leaf: {
          to: "/packaging", button: "包装資材へ", needMoney: true,
          what: "袋・脱酸素剤などの値段を入れ、よく使う組み合わせをセットにします。レシピに付けると1個の原価に入ります。",
          next: ["資材を足して値段を入れる", "セットを作る", "レシピの編集で包装を付ける"],
        },
      },
    ],
  },
  {
    key: "make", label: "作る・印刷する", hint: "作業モード・食品表示ラベル・店頭のポップ",
    sources: [
      {
        key: "work", label: "作業モードで作る", hint: "大きな字で工程を見ながら・倍率を変えて",
        leaf: {
          to: "/", button: "レシピの一覧へ",
          what: "レシピを開いて、倍率（2.5ロットなど）を選んで「作業モード」を押すと、画面が消えないまま工程をチェックしながら作れます。",
          next: ["レシピを開く", "倍率を選ぶ", "「作業モード」"],
        },
      },
      {
        key: "label", label: "食品表示ラベル（1品）", hint: "原材料・アレルゲン・栄養成分",
        leaf: {
          to: "/", button: "レシピの一覧へ",
          what: "レシピを開いて「ラベル」を押すと、重い順の原材料・アレルゲン・栄養成分のラベルができます。用紙を選んで印刷か画像で保存します。",
          next: ["レシピを開く", "「ラベル」", "用紙を選んで印刷・画像で保存"],
        },
      },
      {
        key: "labels", label: "ラベルをまとめて印刷・詰め合わせ", hint: "何品かを1枚の用紙に・箱の外に貼るラベル",
        leaf: {
          to: "/labels", button: "まとめて印刷へ",
          what: "何品かのラベルを並べてまとめて印刷します。詰め合わせのラベル（品目ごとの原材料・内容量）もここで作れます。",
          next: ["品目を探して足す", "用紙と何面目からを選ぶ", "印刷"],
        },
      },
      {
        key: "pop", label: "店頭のポップ", hint: "名刺サイズ・品名・説明・値段（税込）",
        leaf: {
          to: "/pops", button: "ポップの画面へ",
          what: "レシピの説明と英語の品名、税込の値段でポップを作ります。説明はAIに下書きしてもらえます（5品で1クレジット）。",
          next: ["品を並べる", "説明を直す（自動で保存）", "見た目と用紙を選んで印刷"],
        },
      },
    ],
  },
  {
    key: "check", label: "確かめる・整える", hint: "お知らせ・未入力・原価・アレルゲン",
    sources: [
      {
        key: "notices", label: "お知らせ・未入力のあるレシピ", hint: "作り方・売価・分類などが空のもの、値上がり",
        leaf: {
          to: "/todo#notices", button: "お知らせへ",
          what: "作り方・売価・分類などが入っていないレシピと、値上がりで目標の原価率を超えたレシピが並びます。チェックを付けて、まとめて解除（確認済み）にできます。",
          next: ["レシピを開いて入れる", "入れないものはチェックして「まとめて解除」", "解除したものは「解除したものを見る」から戻せる"],
        },
      },
      {
        key: "todo", label: "いまやること", hint: "アレルゲン未確認・仕入れ値なし・届いた明細",
        leaf: {
          to: "/todo", button: "やることへ",
          what: "いま片付けたいことと、AIでできることを1か所にまとめた画面です。",
          next: ["上から順に開いて片付ける"],
        },
      },
      {
        key: "tidy", label: "データの整理", hint: "アレルゲン・仕入れ値・何個分・表記ゆれ・分類",
        leaf: {
          to: "/tidy", button: "データの整理へ", needMoney: true,
          what: "取り込んだあとのデータを上から順に整えます。AIを使わない分は無料です。",
          next: ["上のカードから順に開く", "確かめて確定する"],
        },
      },
      {
        key: "allergen", label: "アレルゲンを確かめる", hint: "確かめるまでラベルを印刷できません",
        leaf: {
          to: "/tidy#allergen", button: "アレルゲンの確認へ", needMoney: true,
          what: "名前から推定したアレルゲンを見て確定します。確定していない材料があるレシピは、ラベルを印刷できません。",
          next: ["候補を見て直す", "「確定」"],
        },
      },
      {
        key: "cost", label: "原価率の高いレシピを見る", hint: "一覧を原価率の順に",
        leaf: {
          to: "/", button: "レシピの一覧へ", needMoney: true,
          what: "レシピの一覧の並べ方で「原価率」を選ぶと、高い順に並びます。レシピを開くと材料ごとの原価と、目標の原価率からの売価の逆算が見られます。",
          next: ["並べ方で「原価率」", "レシピを開いて売価・材料を見直す"],
        },
      },
      {
        key: "credits", label: "クレジットの残りと記録", hint: "AIで使った分・まとめ買い",
        leaf: {
          to: "/credits", button: "クレジットへ", needMoney: true,
          what: "残りのクレジットと、何に使ったかの記録を見られます。まとめ買いもここからです。",
          next: ["残りと記録を見る", "必要ならまとめ買い"],
        },
      },
    ],
  },
  {
    key: "setup", label: "設定する", hint: "お店・ラベルの製造者・メンバー・AI経理",
    sources: [
      {
        key: "store", label: "お店の情報・ラベルの初期値", hint: "製造者の名前と住所・税込税抜・保存方法",
        leaf: {
          to: "/settings#store", button: "お店の設定へ", needAdmin: true,
          what: "ラベルの製造者（名前・住所）、売価を税込・税抜どちらで入れるか、ラベルの初期値などを決めます。製造者が空だとラベルを印刷できません。",
          next: ["入れて「保存」"],
        },
      },
      {
        key: "members", label: "いっしょに使う人を招く", hint: "スタッフ・役割・AIを使えるか",
        leaf: {
          to: "/settings#members", button: "メンバーの設定へ", needAdmin: true,
          what: "招待のリンクを作って送ります。役割（原価も見る・編集だけ・見るだけなど）と、AIを使えるかを選べます。",
          next: ["役割を選んでリンクを作る", "LINEやメールで送る"],
        },
      },
      {
        key: "keiri", label: "AI経理とつなぐ", hint: "レシートの明細が自動で届く",
        leaf: {
          to: "/settings#keiri", button: "AI経理の連携へ", needAdmin: true,
          what: "連携コードを作ってAI経理の設定に貼ると、AI経理で承認したレシートの明細が自動で届きます。",
          next: ["「連携コードを作る」", "AI経理の設定に貼る"],
        },
      },
      {
        key: "brand", label: "ロゴ・色・表示名", hint: "お店の見た目",
        leaf: {
          to: "/settings#brand", button: "ブランドの設定へ", needAdmin: true,
          what: "ロゴ・テーマの色・表示名を変えます。ログイン画面にも出ます。",
          next: ["ロゴを選ぶ・色を決める", "「保存」"],
        },
      },
      {
        key: "me", label: "自分のニックネーム", hint: "ほかのメンバーに見える名前",
        leaf: {
          to: "/settings#me", button: "ニックネームへ",
          what: "メンバーどうしに見えるのはニックネームだけです（メールアドレスは見せません）。",
          next: ["入れて「保存」"],
        },
      },
      {
        key: "new-store", label: "お店を追加する", hint: "もう1つのお店・ブランド",
        leaf: {
          to: "/new-store", button: "お店の追加へ",
          what: "新しいお店を作ります。レシピと材料はお店ごとに分かれます。設定から切り替えられます。",
          next: ["お店の名前を入れる"],
        },
      },
    ],
  },
];

export const METHOD_LABEL: Record<NavMethod, { label: string; hint: string }> = {
  manual: { label: "手で入れる", hint: "自分で入れる" },
  image: { label: "画像から", hint: "撮る・ファイルを選ぶ。AIが読みます" },
};

export interface NavHit { kind: NavKind; source: NavSource; method: NavMethod | null; leaf: NavLeaf }

/** ナビの行き先を全部並べる（言葉で探す・テストで行き先を確かめる用） */
export function allNavHits(): NavHit[] {
  return NAV.flatMap((kind) => kind.sources.flatMap((source): NavHit[] => source.leaf
    ? [{ kind, source, method: null, leaf: source.leaf }]
    : (Object.keys(source.methods ?? {}) as NavMethod[]).map((m) => ({ kind, source, method: m, leaf: source.methods![m]! }))));
}

const norm = (t: string) => t.normalize("NFKC").toLowerCase().replace(/\s+/g, "");

/** 言葉で探す：空白で区切った言葉が全部、見出し・説明・流れのどこかに入っているもの */
export function searchNav(query: string): NavHit[] {
  const words = query.normalize("NFKC").toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return allNavHits().filter((h) => {
    const text = norm([h.kind.label, h.source.label, h.source.hint, h.leaf.button, h.leaf.what, ...h.leaf.next].join(" "));
    return words.every((w) => text.includes(w));
  });
}

/** その人ができないときの理由（できるなら null） */
export function navBlocked(leaf: NavLeaf, can: { edit: boolean; money: boolean; admin: boolean }): string | null {
  if (leaf.needAdmin && !can.admin) return "これはお店の管理者ができます。";
  if (leaf.needMoney && !can.money) return "これは原価を見られる役割の人ができます。";
  if (leaf.needEdit && !can.edit) return "これは編集できる役割の人ができます。";
  return null;
}
