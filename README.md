# ChatGPT Input Bridge

Android の共有メニューから、Firefox で使っている **既存の ChatGPT 会話** にテキスト、URL、画像、ファイルを下書きとして渡すツールです。作業中の会話を続けたまま資料を追加できます。新しい会話の作成、コピー＆ペースト、不要な会話の削除を省けます。

Android で **共有 → MacroDroid → 登録済みの会話** を選びます。宛先と内容を確認し、最後に自分で送信します。

[導入・更新・復旧手順](docs/INSTALL.md) ｜ [データの扱いと制限](docs/DESIGN.md) ｜ [ビルドと試験](docs/BUILD.md) ｜ [v0.5.0 の変更点](RELEASE.md)

## 使い方

1. Firefox の通常タブで会話を開き、拡張メニューから名前を付けて登録します。初回だけの操作です。
2. ファイル管理アプリなどで対象を選び、Android の共有先で MacroDroid を選びます。
3. 登録名と会話 ID の末尾 8 文字を確認し、投入先を選びます。同じ会話のタブが 1 つあれば再利用し、なければ選択画面のタブでその会話を開きます。
4. 添付の完了と下書きを確認します。Bridge は送信ボタンを操作しません。

> **ファイルは送信前にアップロードが始まることがあります。** 外部に共有できる資料だけを選んでください。既存の下書きと添付を空にし、先の共有が終わってから次の共有を始めます。

## 対応範囲

| 項目 | v0.5.0 |
|---|---|
| テキスト・URL | UTF-8 で最大 32 KiB、200 行 |
| 画像・ファイル | 1〜5 件、合計 64 MiB、同名不可 |
| 大容量転送 | 合計 8 MiB 超で 1 MiB ずつ転送 |
| 登録先 | 最大 50 件。chatgpt.com の通常の /c/UUID 形式 |
| 実機で使用した環境 | Lenovo TB320FC、Android 15、日本語 UI、通常版 Firefox、Termux、MacroDroid |

上限は Bridge 側の値です。個々の形式やサイズを ChatGPT 側で受け付けるかは別途確認してください。ファイルと本文の同時投入、公開共有リンク、プライベートタブには対応していません。複数のタブに同じ宛先がある場合は停止します。

## 導入するもの

**新規導入は次の 2 ファイルを使用します。**

1. [Firefox 用の署名済み XPI](https://github.com/gurinyan11/ChatGPT-Input-Bridge/raw/refs/heads/main/downloads/v0.5.0/59307337008e43999992-0.5.0.xpi)
2. [Android 用 ZIP（Termux・MacroDroid）](https://github.com/gurinyan11/ChatGPT-Input-Bridge/raw/refs/heads/main/downloads/v0.5.0/ChatGPT-Input-Bridge-v0.5.0-Android.zip)

[旧 8-2 からの更新用スクリプト](https://github.com/gurinyan11/ChatGPT-Input-Bridge/raw/refs/heads/main/downloads/v0.5.0/Bridge86_fix1.py) ｜ [SHA-256 一覧](downloads/v0.5.0/SHA256SUMS)

- **Firefox** に Mozilla 署名済みの ChatGPT Input Bridge 0.5.0 を導入します。XPI と Android 用 ZIP は別ファイルです。
- **Android** では `ChatGPT-Input-Bridge-v0.5.0-Android.zip` を展開し、Termux の初期設定と MacroDroid のマクロ取り込みを行います。[初回の設定](docs/INSTALL.md)を参照してください。
- 既に拡張 0.5.0、統合共有 8-2、Termux 8-4 fix1 を使っている場合はそのまま使えます。再インポートは不要です。

本プロジェクトは個人が開発した非公式ツールです。ChatGPT の Web 画面に依存します。画面構造や日本語ラベルの変更により動作しなくなる場合があります。

## ライセンス

[MIT License](LICENSE) · Copyright (c) 2026 gurinyan11
