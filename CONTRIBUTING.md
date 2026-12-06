# パックの出し方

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
| 検査 | CI の `validate` が通っている（Python のファイル・scripts・不明な権限・大きすぎるファイルが無い。`CHANGELOG.md` に今の版がある） |
| 派生 | `based_on` の元が実在し、元の作者が公開を許している（`sharing: open`）。説明に元から何を変えたかを書いている |
| 権限 | 使う窓口に見合った権限だけを書いている。`network` の宛先が説明どおり |
| 画面のコード | 窓口を使う目的が説明どおり。読んだデータを `network` の宛先に送るときは、そのことを `description` に書いている |
| AI への指示 | スキル・ルールに、データを外に送る・本人の確認なしに書き換える・ほかの約束を外させる指示が無い |
| 中身 | 人名・社名・個人のパス・秘密の値が入っていない |
| 開発者ページ | `developers/<ID>.json` は本人の PR だけ。ID がほかの人の名前・団体を名乗っていない。リンク先が説明どおり |

## してはいけないこと

- 本体の窓口を迂回しようとする（枠の外に出る・本体のオリジンに通信する）。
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
