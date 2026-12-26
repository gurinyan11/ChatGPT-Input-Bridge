# Android 版の導入と復旧

ChatGPT Input Bridge v0.5.2 は、Android で共有した内容を Firefox の既存の ChatGPT 会話に下書きとして入れます。拡張 0.5.0 または 0.5.1、MacroDroid「統合共有 8-2」、Termux 8-4 fix1 が稼働中なら、同じ拡張 ID の署名済み XPI で Firefox 拡張だけを上書き更新してください。拡張の削除やマクロの再取り込みは不要です。

## 1. 必要なもの

- Android 端末。動作確認に使用したのは Lenovo TB320FC、Android 15、日本語表示です。
- 通常版 Firefox for Android（拡張の最低バージョン指定は 142.0）と本拡張の Mozilla 署名済み XPI。Android 用 ZIP に XPI は含まれません。AMO 用 ZIP は署名依頼用です。
- MacroDroid と Termux（パッケージ名 com.termux）。root、ADB、Shizuku は使いません。

Android 用 ZIP を展開し、端末で `Download/BridgeKit/setup.py` と `Download/BridgeKit/Termux/` が並ぶようにします。フォルダが二重になっていないか確認してください。ソースから作る場合は、リポジトリのルートで `python3 build.py` を実行して dist 内の Android 用 ZIP を使用します。

## 2. Firefox で会話を登録

1. 本拡張の署名済み XPI を Firefox に導入し、通常タブで ChatGPT にログインします。
2. 既存の会話を開き、拡張メニューの「ChatGPT Input Bridge」を選びます。
3. 会話 URL と表示名を確認し、「登録・更新」を押します。URL は https://chatgpt.com/c/ にハイフン付き UUID が続く形式に限ります。公開共有用リンクは使えません。
4. 最大 50 件まで登録できます。「解除」はこの端末の登録を外します。元の会話は残ります。拡張を削除する前に、必要な登録情報は控えてください。

## 3. Termux を準備

新規環境では Termux で次を順に実行し、共有ストレージの権限を許可します。

```sh
pkg install python
termux-setup-storage
```

Termux の `~/.termux/termux.properties` を開き、次の設定を有効にします。同じキーがある場合は既存行を編集します。

```properties
allow-external-apps=true
```

`termux-reload-settings` で反映します。Android の MacroDroid のアプリ権限で Termux のコマンド実行を許可します。この権限を持つアプリは Termux で他のコマンドも実行できるため、信頼できるアプリに限ってください。[Termux の RUN_COMMAND 設定](https://github.com/termux/termux-app/wiki/RUN_COMMAND-Intent)

新規導入時に次を実行します。

```sh
python -I /sdcard/Download/BridgeKit/setup.py --install
```

`Bridge 8-4 TERMUX READY 64 MiB` と表示されれば、端末内の実行ファイルと作業フォルダがそろっています。既存ファイルが異なると KEEP_DIFFERENT で停止します。点検のみなら --install の代わりに --check を指定します。Firefox と MacroDroid の設定は点検対象外です。

## 4. MacroDroid を設定

1. MacroDroid に共有ファイルの保存に必要なファイルアクセス権を付与します。マクロは全ファイルアクセスを利用する設定です。
2. 旧 Bridge の共有用マクロを無効化し、BridgeKit 内の Bridge85.macro を一度だけインポートします。「ChatGPT Bridge 統合共有 8-2」の動作と権限を確認し、有効にします。
3. Termux の前面起動と 2 秒待機を維持します。検証端末ではバックグラウンドからの Firefox 起動が制限されました。画面点灯・ロック解除中に使います。
4. 共有画面で MacroDroid を長押しし、「固定」があれば選ぶと見つけやすくなります。

## 5. 最初の共有

既存会話の入力欄と添付を空にします。外部アプリから短いテキストを共有し、MacroDroid と登録先を順に選択します。名前と会話 ID の末尾 8 文字を照合してください。対象タブを前面に保ち、正しい会話に未送信の下書きが 1 回だけ入ることを確認します。

ファイルを試すときは、外部にアップロードしてよいものを選びます。添付はメッセージ送信の前にアップロードが始まることがあります。既存の添付が画面に残っていても検出できない場合があります。

## 6. 止まった場合

Firefox の拡張メニューの「最終処理」と下書きを先に確認します。選択画面が開いていれば「キャンセル」で中継を終了できます。続けて共有する場合は先行処理の終了を待ちます。

```sh
tail -n 12 ~/bridge-test/file84.log
tail -n 12 ~/bridge-test/text85.log
```

| 表示 | 対応 |
|---|---|
| タイムアウト、期限経過 | 拡張の「最終処理」で停止した段階を確認します。部分的な下書きや添付がないか確認し、必要な場合だけ再共有します。 |
| BUSY / BUSY_CHECK_INBOX | 処理中です。後続の共有は待ち行列に入りません。中継は約 5 分で期限切れになります。 |
| CHECK_INBOX_CONTENTS / COPY_CHANGED_KEPT / INBOX_PENDING | 残留コピーがないか確認し、停止中に下の退避を行います。 |
| AM_START_ERROR / TIMEOUT_CHECK_FIREFOX | Termux の前面起動、通常版 Firefox、拡張の有効化を確認します。 |
| EMPTY_OR_OVER_64_MIB | 空ファイルと合計サイズを確認します。残留コピーも確認します。 |
| FINISH_RECEIVED | 中継が終了しました。添付結果は Firefox で確認します。 |
| 対象タブが複数 | 必要な下書きを保存し、同一会話の重複タブを整理します。 |

残留コピーの退避は全ての共有を止めてから実行します。

```sh
python -I ~/bridge-test/file84.py --recover
```

Download/ChatGPTBridgeTest/in84 の md84_ 付きコピーを隣の in84-recover-日時-識別子 フォルダに移します。想定外のファイルがあれば停止します。共有元の原本には触れません。退避後のコピーは自動削除されません。RECOVER_READY が出たら必要な共有だけをやり直します。

## Termux の旧 8-2 から更新する場合

8-2 のファイル用・テキスト用ランナーが両方導入済みの端末が対象です。Firefox を同じ拡張 ID の署名済み 0.5.2 に更新してから、別配布の Bridge86_fix1.py を Download に置きます。統合マクロは維持します。

```sh
python -I /sdcard/Download/Bridge86_fix1.py --upgrade
```

既知の旧版は ~/bridge-test/pre86/ に退避されます。更新を取り消す場合だけ --upgrade を --rollback に変更します。新規導入では旧版の退避は作りません。
