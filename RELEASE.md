# ChatGPT Input Bridge v0.5.0

Android から既存の ChatGPT 会話にテキスト、URL、画像、ファイルを渡せます。登録先を選んで下書きを確認し、送信は利用者が行います。

## 0.4.0 からの変更

- ファイルの合計上限を 8 MiB から 64 MiB に拡大。最大 5 件です。
- 合計 8 MiB を超えると 1 MiB ずつ転送します。ブロックを照合し、全件がそろった時点でまとめて添付します。
- 分割転送中に宛先や下書きの変化を検出した場合は添付を中止します。
- 8-2 用更新スクリプトの fix1 では、ハードリンクを使えない Termux 環境でも旧版を退避できるようにしました。

## ダウンロード

| ファイル | 用途 |
|---|---|
| [59307337008e43999992-0.5.0.xpi](https://github.com/gurinyan11/ChatGPT-Input-Bridge/raw/refs/heads/main/downloads/v0.5.0/59307337008e43999992-0.5.0.xpi) | Firefox に導入する署名済み拡張 |
| [ChatGPT-Input-Bridge-v0.5.0-Android.zip](https://github.com/gurinyan11/ChatGPT-Input-Bridge/raw/refs/heads/main/downloads/v0.5.0/ChatGPT-Input-Bridge-v0.5.0-Android.zip) | Termux のセットアップ、MacroDroid 統合マクロ、手順書 |
| [Bridge86_fix1.py](https://github.com/gurinyan11/ChatGPT-Input-Bridge/raw/refs/heads/main/downloads/v0.5.0/Bridge86_fix1.py) | 旧 8-2 環境の Termux 更新用 |
| [SHA256SUMS](downloads/v0.5.0/SHA256SUMS) | 配布ファイルの SHA-256 一覧 |
| [LICENSE](LICENSE) | MIT ライセンス |

新規導入では XPI と Android 用 ZIP の両方を使用してください。ZIP 内の BridgeKit/README.md に設定と復旧の手順があります。8-2 からの更新は Firefox 拡張を先に更新し、その後に Bridge86_fix1.py を使用します。統合マクロの再取り込みは不要です。

拡張 0.5.0、統合共有 8-2、Termux 8-4 fix1 が稼働している場合は更新不要です。

添付のアップロードはメッセージ送信前に始まる場合があります。日本語表示の Android 版 Firefox で使用します。画面の言語や構成によっては動作しません。

MIT License · Copyright (c) 2026 gurinyan11
