# DayShirube の公式の置き場（packs）

DayShirube（AI 秘書と回す業務コックピット）に入れる**パック**（職種や仕事ごとの画面・スキル・AI へのルールのまとまり）の置き場です。

| 項目 | 内容 |
|---|---|
| 一覧 | [`catalog.json`](catalog.json)（CI が `packs/` と `developers/` から作る。手で書かない） |
| パック | `packs/<id>/` |
| 開発者ページ | `developers/<開発者 ID>.json`（名前・アイコン・ひとこと・リンク。パックは `author_id` で指す。任意） |
| 雛形 | [`packs/pack-template/`](packs/pack-template/) |
| 出し方 | [CONTRIBUTING.md](CONTRIBUTING.md) |

## 使い方（DayShirube の側）

DayShirube の画面の「パック」→「置き場」に、次の URL を足します（新しい版では既定で入ります）。

```
https://raw.githubusercontent.com/dayshirube/packs/main/catalog.json
```

一覧から「写す」→「ワークスペースのパック」で権限と中身を確かめて入れます。コマンドなら:

```bash
python3 tools/tasks.py pack catalog add https://raw.githubusercontent.com/dayshirube/packs/main/catalog.json
python3 tools/tasks.py pack add focus-timer     # 写す（まだ入れない）
python3 tools/tasks.py pack on focus-timer --yes # 確かめて入れる
```

## 置いてあるパック

| id | 名前 | 中身 | 権限 |
|---|---|---|---|
| `focus-timer` | 集中タイマー | タスクを選んで集中と休みをくり返す。画面を離れても続き、日・週・時間帯の記録と AI での作業ログ化 | tasks |
| `hello` | パックの作り方（見本） | 部品・タスク・保存・AI への依頼を動かし、横のコードを写せる見本 | tasks |

## パックにできること

パックは DayShirube の本体の外で作られるので、本体と同じ権限では動きません。

| | できる | できない |
|---|---|---|
| 画面 | 枠の中（sandbox の iframe）で動く HTML（`screens`） | 本体の画面・API・秘密・ファイルに触れる |
| 本体とのやりとり | 窓口（`/pack-sdk.js` の `DayShirube.call`）。下の表 | 窓口に無いことをする |
| 通信 | `network` の権限と、`network:` に書いた https の宛先だけ | それ以外への通信 |
| サーバー | - | Python のコード（`server.py`）を動かす |
| AI | スキル（`skills/<名前>/SKILL.md`）・ルール（`rules.md`）・文の約束（`harness.yaml` の `never`・`protect`） | コマンドを走らせる約束 |

| 窓口 | 要る権限 | 中身 |
|---|---|---|
| `tasks.list` | tasks | タスク（id・題・状態・優先度・期限・次の一手・大枠） |
| `projects.list` | tasks | 大枠（id・名前・色） |
| `ui.openTask` | tasks | タスクの詳細を開く `{id}` |
| `ui.toast` | - | 下に一言出す `{text}` |
| `ui.style` | - | 本体の色（`--ink`・`--surface`・`--accent` など） |
| `store.get` / `store.set` | - | パックごとの保存先（256KB まで） `{value}` |

- 一覧（`catalog.json`）の各パックには、`CHANGELOG.md` から作る `history`、派生の公開範囲 `sharing`、派生の元 `based_on` と種類 `kind` も載ります。DayShirube はこれでパックの説明の「版の履歴」と「派生」を出します。
- 画面は、開いている間だけ動きます（別の画面に移ると止まります）。

## 改ざんを見分ける

`catalog.json` の各パックには、取り込んだコミット（`ref`）と中身のハッシュ（`sha256`）が入ります。ハッシュは `tools/catalog.py` の `tree_hash` で作ります（パックのフォルダの中のファイルを、相対パスの順に「パス・中身」でつないだ SHA-256）。

## ライセンス

| 対象 | 条件 |
|---|---|
| 置き場の仕組み・雛形と、`sharing: open` のパック | MIT（[LICENSE](LICENSE)）。改造して公開できます |
| `sharing: personal` のパック（書いていないものを含む） | 自分用に使う・改造するところまで。改造した版の配布は作者の許可が要ります |

パックのフォルダに `LICENSE` があれば、そちらを優先します。同梱の写真やライブラリなど、個別にライセンスを示しているものは、その条件に従います。
