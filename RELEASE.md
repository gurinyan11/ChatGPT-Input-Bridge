# ChatGPT Input Bridge v0.5.2

[署名済み XPI](downloads/v0.5.2/59307337008e43999992-0.5.2.xpi) ｜ [配布物](downloads/v0.5.2/)

Firefox で開いていない会話を選択したときの待機と確認を変更しました。

- タブの読み込みと入力欄の準備をそれぞれ最長 60 秒待ちます。入力欄が作り直された場合は、安定を確認する 1.5 秒を計り直します。
- 投入後も 1.5 秒間確認します。入力欄の再生成やテキストの消失を検出した場合はエラーを表示し、自動で再投入しません。
- すでに開いている会話にはこの待機を加えません。送信は引き続き手動です。

v0.5.0 または v0.5.1 からは同じ拡張 ID の署名済み XPI を上書き導入します。Termux 8-4 fix1 と MacroDroid の統合共有 8-2 はそのまま使用できます。

「最終処理」で確認が失敗した場合は、再共有する前に下書きと添付を確認してください。確認後の変更やアップロード完了は検出できません。[ビルドと試験](docs/BUILD.md)

## v0.5.1

[署名済み XPI](downloads/v0.5.1/59307337008e43999992-0.5.1.xpi) ｜ [配布物](downloads/v0.5.1/)

既存タブへの切り替えや入力の応答が止まったとき、後続の共有まで止まる問題を修正しました。

- タブ操作や投入の待ち時間に上限を設け、古い処理の終了が次の処理に影響しないようにしました。
- 入力、改行、添付の直前に、宛先、処理期限、端末内の中継が有効かを再確認します。自動再試行や自動送信は行いません。
- 拡張の「最終処理」に、直近の実行で通過した段階と時刻を表示します。

v0.5.0 からの更新は同じ拡張 ID の署名済み XPI を上書き導入します。Termux 8-4 fix1 と MacroDroid の統合共有 8-2 はそのまま使用できます。

タイムアウト時は下書きや添付が途中まで入っている場合があります。再共有の前に内容を確認してください。動作試験の範囲は [ビルドと試験](docs/BUILD.md) に記載しています。

## v0.5.0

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