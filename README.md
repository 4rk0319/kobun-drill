# 古文基礎ドリル

古文の基礎（文法・単語・敬語・識別・短訳・主語判定）を、短い1問1判断の問題で高速反復するための静的 Web アプリです。  
外部 CDN・サーバー・ビルドツール不要（0ビルドの標準 ES Modules ＋ レイヤー分離 CSS ＋ `data/questions.json`）で動作し、GitHub Pages 上でそのまま使えます。

- **公開URL**: https://4rk0319.github.io/kobun-drill/
- **詳細仕様**: [SPEC.md](./SPEC.md)

## 主な特徴

- **起動から即1問目（0タップ開始）**: 問題データ読み込み完了後にメニューを挟まずそのままドリルを開始できます（2回目以降は `localStorage` キャッシュでオフライン時も動作）。
- **速度判定付き SRS**: 速い正解（初期閾値 `5.0秒` 以下）は `1 → 3 → 7 → 14 → 30 → 60日`、閾値超過の正解は間隔の延びを半分、不正解は `10分後` に再出題します。
- **弱点カテゴリの自動重み付け**: 期限到来復習を優先したうえで、正答率が低いカテゴリほど新規問題を多く出題します。
- **全9カテゴリ・207問収録**: 助動詞の意味 / 助動詞の識別 / 活用形（6択固定順切替可）/ 活用の種類 / 助詞の識別 / 敬語の種類 / 単語の意味（短文脈付き）/ 現代語訳（短）/ 主語の判定。
- **PCキーボード操作**: `1`〜`6` で回答、`Enter` / `Space` で次の問題へ進み、`Esc` で統計・設定画面からドリルへ戻れます。
- **端末内保存 & バックアップ**: 進捗・履歴・設定はブラウザの `localStorage` に保存され、JSON エクスポート / インポートで端末間移行できます。
- **CUD（1型3色覚対応）& 明暗テーマ**: 藍（`○` / 実線）と琥珀（時計 / `×` / 破線）の3要素表示で、赤・緑の色相差に依存しません。

## ディレクトリ構成

```text
kobun-drill/
├── index.html               # HTMLマークアップ＋テーマFOUC防止インラインscript
├── package.json             # ゼロ依存スクリプト定義
├── css/
│   ├── tokens.css           # CUDカラートークン（明/暗）・フォント・角丸
│   ├── base.css             # リセット・ヘッダー・ボタン・カード・通知・共通テーブル
│   └── views.css            # 各画面レイアウト・SVGチャート・モバイル360px調整
├── js/
│   ├── engine.js            # 純粋ロジック層（DOM非依存）
│   ├── dom.js               # 共通DOM補助・SVGアイコン・傍線描画・時間整形
│   ├── storage.js           # localStorage永続化・JSON入出力・questions.json読込/キャッシュ
│   ├── timer.js             # 回答時間計測タイマー（非表示時自動停止）
│   ├── views/
│   │   ├── drill-view.js    # ドリル画面
│   │   ├── result-view.js   # 結果画面・誤答/遅答アコーディオン・検収除外
│   │   ├── stats-view.js    # 統計画面・SVG推移グラフ
│   │   └── settings-view.js # 設定画面・フィルタ・バックアップ・初期化
│   └── app.js               # エントリポイント（初期化・状態統合・遷移・キー操作）
├── data/
│   ├── categories/*.json    # カテゴリ別問題ソース（編集用・9ファイル）
│   └── questions.json       # build で結合生成する配信用マスターJSON（207問）
├── scripts/
│   ├── build.mjs            # categories/*.json → data/questions.json 結合＋全検証
│   └── validate.mjs         # 問題JSON・HTML・CSS・JS構文・循環依存・ガード検証
└── tests/
    └── engine.test.mjs      # js/engine.js 単体テスト
```

## ローカル確認・検証・問題データ編集

ES Modules と `fetch('./data/questions.json')` を使うため、ローカル確認時は HTTP サーバー経由で開きます。

```bash
# ローカル配信例（Python 3）
python -m http.server 8000
# → http://localhost:8000/ を開く
```

`data/categories/*.json` を編集したあとは、以下で結合・検証・テストを実行します（`npm` / `node` どちらでも可）。

```bash
npm run build      # = node scripts/build.mjs
npm run validate   # = node scripts/validate.mjs
npm test           # = node --test tests/engine.test.mjs
```
