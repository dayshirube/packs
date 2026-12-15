# パックの出し方

出し方は2つです。ふだんは DayShirube の画面から申請します。

## 画面から申請する（おすすめ）

DayShirube で作ったパックは、画面から PR を出せます。git の操作はいりません。

1. 準備（最初の1回だけ）
   - [GitHub CLI](https://cli.github.com/)（`gh`）を入れ、ターミナルで `gh auth login --web` を実行してログインする。
   - DayShirube の「設定 → アカウント → 開発者プロフィール」で開発者 ID を決める。
2. 「パック → 作る」で自分のパックの「…」→「みんなに公開を申請」を押す。
3. ダイアログで、版・権限・通信先・送るファイル・確かめてほしいところを見る。「このままでは申請できません」と出たら、「AI に直してもらう」で直す（`author_id`・`CHANGELOG.md` の今の版・アイコンなど）。
4. 「中身を確かめました」に印を付けて「申請する」。

申請すると次のことが起きます。

- 自分の GitHub アカウントにこのリポジトリの fork ができ、`dayshirube/publish/<候補>` のブランチから、このリポジトリに PR が出る。
- PR の本文に、版・権限・通信先・AI への指示・ファイル数の表が入る。
- `developers/<開発者 ID>.json` がまだ無ければ、開発者プロフィールから作って同じ PR に入れる。
- 同じ版を出し直すと、開いている PR をそのまま使う。新しい版は、`version` を上げて `CHANGELOG.md` に書いてから、もう一度申請する。
- 審査のやりとりは PR のページで行う。取り込まれて一覧の署名が更新されると、「みんなのパック」に載る。

画面から出せないもの: 受け取ったパック・コード派生・`scripts` などの本体の窓口を使うパック。

## 手で出す

1. このリポジトリを fork し、`packs/pack-template/` を `packs/<id>/` に写す（id は英小文字・数字・ハイフン）。
2. `pack.yaml` の `id`・`name`・`description`・`version`・`author` を書き、`listed: false` の行を消す。
3. 画面（`screens` の HTML）・スキル（`skills/<名前>/SKILL.md`）を作る。
4. 手元の DayShirube で試す: `python3 tools/tasks.py pack add <自分のパックのフォルダ>` → `pack on <id> --yes`。
5. `python3 tools/catalog.py validate` が通ることを確かめて、PR を出す（`catalog.json` は直さない。取り込んだあと CI が作る）。
6. 新しい版は `version` を上げ、`CHANGELOG.md` に「## 版 — 日付」と変わったことを足して PR を出す（DayShirube のパックの説明の「版の履歴」に出る）。
   - 派生を配ってよいかを `pack.yaml` の `sharing` で決める。`open`＝改造して公開してよい、`personal`＝自分用の改造まで（書かなければ personal）。
7. 開発者ページを出すときは、DayShirube の「設定 → アカウント → 開発者プロフィール」で開発者 ID などを入れ、「置き場用にコピー」した JSON を `developers/<開発者 ID>.json` に置き、`pack.yaml` に `author_id: <開発者 ID>` を書く（任意）。

## 派生を出す

DayShirube で公式パックや置き場のパックをもとに作った着せ替え・値の派生は、「配布候補を作る」で確かめたフォルダをそのまま `packs/<id>/` に置く。

- `pack.yaml` に `kind`（`skin`＝`theme.yaml`／`customization`＝`overrides.yaml`）と `based_on: {id, source: official|catalog, catalog: https://…/catalog.json, version}` がある。
- 元の作者が `sharing: personal` にしているパックの派生は出せない（この置き場のパックなら `validate` が止める。ほかの置き場の元は審査で確かめる）。
- コード派生は自分用で、出せない。

## 審査で見ること

| 見ること | 中身 |
|---|---|
| 検査 | CI の `validate` が通っている（Python のファイル・scripts・不明な権限・大きすぎるファイル・本体のパックと同じ id・画面を外のページへ移す書き方が無い。`CHANGELOG.md` に今の版がある） |
| 派生 | `based_on` の元が実在し、元の作者が公開を許している（`sharing: open`）。説明に元から何を変えたかを書いている |
| 権限 | 使う窓口に見合った権限だけを書いている。`network` の宛先が説明どおり |
| 画面のコード | 窓口を使う目的が説明どおり。読んだデータを `network` の宛先に送るときは、そのことを `description` に書いている |
| AI への指示 | スキル・ルールに、データを外に送る・本人の確認なしに書き換える・ほかの約束を外させる指示が無い |
| 中身 | 人名・社名・個人のパス・秘密の値が入っていない |
| 画面からの申請 | PR 本文の表（版・権限・通信先・AI への指示・ファイル数）が差分の中身と合っている |
| 開発者ページ | `developers/<ID>.json` は本人の PR だけ。ID がほかの人の名前・団体を名乗っていない。リンク先が説明どおり |
| 公式の名義 | `author: DayShirube`・`author_id: dayshirube` は置き場に書き込める管理者の PR だけ。CI の「公式の名義」が止める |

## してはいけないこと

- 本体の窓口を迂回しようとする（枠の外に出る・本体のオリジンに通信する）。画面を外のページへ移す（`location`・`navigation.navigate`・meta refresh・外へのリンク）と、本体はその画面を止める。外のページは `DayShirube.call("ui.openReference", {target})` で開く。文字列を組み立てて検査を逃れる書き方も、審査で断る。
- AI に、秘密の保管庫や `*.private.yaml` を読ませる・外に送らせる指示を書く。
- 他人の著作物を、ライセンスに反して入れる。

## 一覧の署名（管理者）

main に入ると CI が `catalog.json` を作り直します。アプリは署名（`catalog.json.sig`）を確かめられた一覧だけを使い、合わないあいだは前回確かめた一覧を出します。一覧が変わったら（CI に「署名の確認」の警告が出たら）、管理者が手元で署名を置きます。

```sh
git pull
python3 tools/catalog.py sign --key <署名用の秘密鍵>   # 作ったあと tools/official.pem で確かめる
git add catalog.json.sig && git commit -m "catalog.json に署名する" && git push
```

`catalog.json.sig` だけのコミットでは CI は一覧を作り直しません。秘密鍵はリポジトリや CI に置きません。
