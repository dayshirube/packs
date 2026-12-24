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

画面から出せないもの: 受け取ったパックそのもの（改造版は出せる）・コード派生・`scripts` などの本体の窓口を使うパック。

## 手で出す

1. このリポジトリを fork し、`packs/pack-template/` を `packs/<id>/` に写す（id は英小文字・数字・ハイフン）。
2. `pack.yaml` の `id`・`name`・`description`・`version`・`author` を書き、`listed: false` の行を消す。
3. 画面（`screens` の HTML）・スキル（`skills/<名前>/SKILL.md`）を作る。
4. 手元の DayShirube で試す: `python3 tools/tasks.py pack add <自分のパックのフォルダ>` → `pack on <id> --yes`。
5. `python3 tools/catalog.py validate` が通ることを確かめて、PR を出す（`catalog.json` は直さない。取り込んだあと CI が作る）。
6. 新しい版は `version` を上げ、`CHANGELOG.md` に「## 版 — 日付」と変わったことを足して PR を出す（DayShirube のパックの説明の「版の履歴」に出る）。
   - 派生を配ってよいかを `pack.yaml` の `sharing` で決める。`open`＝改造して公開してよい、`personal`＝自分用の改造まで（書かなければ personal）。画面から申請するときは、どちらかを選ぶ。
7. 開発者ページを出すときは、DayShirube の「設定 → アカウント → 開発者プロフィール」で開発者 ID などを入れ、「置き場用にコピー」した JSON を `developers/<開発者 ID>.json` に置き、`pack.yaml` に `author_id: <開発者 ID>` を書く（任意）。

## 出典と利用条件

パックは仕事でも使われます。自分が作っていないものすべてについて、**商用でも使えることを提供元の利用条件で確かめ**、`pack.yaml` の `sources` に書きます。改造版も同じです。

```yaml
sources:
  - {name: Natural Earth, license: Public domain, terms: "https://www.naturalearthdata.com/about/terms-of-use/", commercial: true, files: [map.js]}
  - {name: Frankfurter, license: Free for commercial use, terms: "https://frankfurter.dev/", commercial: true, network: ["https://api.frankfurter.dev"]}
  - {name: 自作, own: true, files: [assets/]}
```

次のどれかがあると、`validate` がエラーにします。

- 出典の無い画像・フォント・大きな JSON、`vendor/` のファイル、先頭のコメントに出典がある生成データ（`docs/` の画面写真は除く）
- 利用条件の無い通信先（`network`）
- `name`・`license`・`terms`（https のページ）・`commercial: true` が欠けた項目（自作の `own: true` は `name` だけでよい）
- `license` に非商用（NC など）と書かれたもの

止まるのは、その PR で変えたパックだけです。前から置いてあるパックに出典が無いときは「注意」として出し、次に変えるときにエラーにします。

## 派生を出す

DayShirube で公式パックや置き場のパックをもとに作った着せ替え・値の派生は、「配布候補を作る」で確かめたフォルダをそのまま `packs/<id>/` に置く。

- `pack.yaml` に `kind`（`skin`＝`theme.yaml`／`customization`＝`overrides.yaml`）と `based_on: {id, source: official|catalog, catalog: https://…/catalog.json, version}` がある。
- 元の作者が `sharing: personal` にしているパックの派生は出せない（この置き場のパックなら `validate` が止める。ほかの置き場の元は審査で確かめる）。
- 画面のあるパックの改造版（「改造する」で作ったもの）は、`based_on` に `mode: remix` と元の `name`・`author` が入る。`kind` は書かない。元の作者の名前は消さない。
- コード派生は自分用で、出せない。

## 審査で見ること

| 見ること | 中身 |
|---|---|
| 検査 | CI の `validate` が通っている（`skills/` の外の Python・scripts・不明な権限・大きすぎるファイル・本体のパックと同じ id・画面を外のページへ移す書き方が無い。`CHANGELOG.md` に今の版がある・変えたパックに出典の記入漏れが無い） |
| 出典 | `sources` に書かれた利用条件のページを開き、名前・条件・商用で使えることが合っている（CI が見るのは記入の有無まで）。`own: true` が本当に自作か。スキルが取り込むデータなど、`network` に出ない取得元は README で確かめる |
| 派生 | `based_on` の元が実在し、元の作者が公開を許している（`sharing: open`）。説明に元から何を変えたかを書いている |
| 権限 | 使う窓口に見合った権限だけを書いている。`network` の宛先が説明どおり |
| 画面のコード | 窓口を使う目的が説明どおり。読んだデータを `network` の宛先に送るときは、そのことを `description` に書いている |
| AI への指示 | スキル・ルールに、データを外に送る・本人の確認なしに書き換える・ほかの約束を外させる指示が無い |
| 中身 | 人名・社名・個人のパス・秘密の値が入っていない |
| 画面からの申請 | PR 本文の表（版・権限・通信先・AI への指示・ファイル数）が差分の中身と合っている |
| 開発者ページ | `developers/<ID>.json` は本人の PR だけ。ID がほかの人の名前・団体を名乗っていない。リンク先が説明どおり |
| 公式の名義 | `author: DayShirube`・`author_id: dayshirube` は置き場に書き込める管理者の PR だけ。CI の「公式の名義」が止める |
| 言葉 | 名前・説明・作者・版の履歴・開発者ページに、禁止語（`tools/ng-words.txt`）とほかの会社・団体の名前（`tools/reserved-names.txt`）、パックの名前に「公式」が無い（CI がエラーにする）。README・スキル・画面の本文の禁止語は「注意」として出るので、審査で読む |
| 画像 | アイコン・README の画像に、不適切なもの・他人の権利のもの・個人の情報が写っていない（管理者がマージ前に AI と下読みする） |

## してはいけないこと

- 本体の窓口を迂回しようとする（枠の外に出る・本体のオリジンに通信する）。画面を外のページへ移す（`location`・`navigation.navigate`・meta refresh・外へのリンク）と、本体はその画面を止める。外のページは `DayShirube.call("ui.openReference", {target})` で開く。文字列を組み立てて検査を逃れる書き方も、審査で断る。
- AI に、秘密の保管庫や `*.private.yaml` を読ませる・外に送らせる指示を書く。
- 他人の著作物を、ライセンスに反して入れる。

## AI への指示の点検の例外（管理者）

安全を調べる道具が `.env` という名前を探すときなど、問題のない行が引っかかったときは、行を読んで確かめてから `tools/ai-allow.yaml` に足します。変えられるのは管理者の PR だけです（CI が止めます）。作者は、検査を避ける書き方に変えず、PR か issue で知らせてください。

```yaml
- target: my-pack
  file: skills/my-pack/check.py
  what: 秘密を読ませる        # validate のエラーに出る名前
  line: 'NAMES = [".env"]'   # その行の全部。1文字でも変わると外れる
  reason: 名前を探すだけで、中身は読まない
```

通した行も、審査では「確認済み」の注意として出ます。見えない文字は通せません。パックより先に、この一覧を取り込みます。

## 言葉の点検の例外（管理者）

言葉は合っていても誤って引っかかったときや、団体に頼まれてその名前を使うときは、`tools/ng-allow.yaml` に足します。変えられるのは管理者の PR だけです（CI が止めます）。

```yaml
- target: my-pack          # パックの id か developers/<id>
  word: Google             # ng-words.txt・reserved-names.txt に書いたとおり
  reason: 地図の説明に社名が要る
```

禁止語を足すときは、ふつうの言葉に含まれないか確かめ、含まれるなら「語 | 除外する言葉」の形で書きます。

## 一覧の署名（管理者）

main に入ると CI が `catalog.json` を作り直します。アプリは署名（`catalog.json.sig`）を確かめられた一覧だけを使い、合わないあいだは前回確かめた一覧を出します。一覧が変わったら（CI に「署名の確認」の警告が出たら）、管理者が手元で署名を置きます。

一覧が変わるのは、パック・取り下げ・開発者ページが変わったときだけです（各パックの `ref` はそのフォルダを最後に変えたコミット）。変わるたびに通し番号 `serial` が1つ上がり、アプリは前に確かめた番号より古い一覧を使いません。資料（README・CONTRIBUTING・tools）だけのコミットでは一覧が変わらないので、署名は要りません。

```sh
git pull
python3 tools/catalog.py sign --key <署名用の秘密鍵>   # 作ったあと tools/official.pem で確かめる
git add catalog.json.sig && git commit -m "catalog.json に署名する" && git push
```

`catalog.json.sig` だけのコミットでは CI は一覧を作り直しません。秘密鍵はリポジトリや CI に置きません。

## 取り下げ（管理者）

公開後に問題が見つかったパックは `revoked.yaml` に足します。CI が `catalog.json` の `revoked` に写し、署名した一覧が届いた利用者の手元で、`stop` は止めて入れ直せなくし、`warn` は知らせます（アプリは1日1回と「パック」の画面を開いたときに確かめます）。

```sh
python3 tools/catalog.py revoke <id> --reason data-exfiltration --note "画面に出す一言"   # 今の packs/<id>/ のハッシュで止める
python3 tools/catalog.py revoke <id> --versions 1.0.0,1.0.1 --action warn --reason license  # 版を指定して知らせるだけ
git add revoked.yaml && git commit -m "Revoke <id>" && git push   # CI が一覧を作り直したら、上の手順で署名する
```

| reason | 使うとき |
|---|---|
| `data-exfiltration` | データを外へ送っていた |
| `malicious-instruction` | AI に危ない指示をしていた |
| `inappropriate` | 不適切な内容があった |
| `license` | 権利に問題があった |
| `author-request` | 作者が取り下げを頼んだ |

- `revoked.yaml` を変えられるのは管理者の PR だけです（CI が止めます）。作者が自分のパックを取り下げたいときは、パックのフォルダを消す PR に「止めてほしい」と書きます。
- パックのフォルダを消すだけでは、入れた人の手元は止まりません（更新が届かなくなるだけ）。止めるなら `revoked.yaml` にも足します。
- ハッシュで止めると、同じ中身をファイルや GitHub から入れたものも止まります。

## 通報

使う人は、アプリのマイパックの「…」→［問題を知らせる］から通報します。GitHub の通報用のテンプレート（`.github/ISSUE_TEMPLATE/report.yml`）が、パックの id・版・ハッシュ・出どころを入れた状態で開きます。アプリを使わずに、[Issues](https://github.com/dayshirube/packs/issues/new?template=report.yml) から直接出すこともできます。

- 通報には `report` の札が付きます。管理者は中身を確かめ、止めると決めたら上の「取り下げ」の手順に進みます。
- 通報は公開されます。個人の情報が書かれていたら、管理者が伏せます。
