---
name: github-pulse
description: 「GitHub の動き」パックで、GitHub で伸びている新しいリポジトリと見張るリポジトリの新しい版・話題から週のまとめ（注目と取り入れる案）を作る、見張るリポジトリや分野・観点を直す。「今週の GitHub をまとめて」「GitHub の動きで今週のまとめを作って」「GitHub で何が流行ってる？」「〇〇を見張るリポジトリに足して」「GitHub の分野に〇〇を足して」などで使う。
---

# GitHub の動き

画面（情報 → GitHub の動き）は開くたびに GitHub から急上昇と見張るリポジトリを読む。AI は **週のまとめ** を書くのと、設定を直すのが仕事。

Node.js 18 以上を使う。以下のコマンドの pulse.js はこのファイルの絶対パスに置き換える。

スクリプト: `<ワークスペース>/packs/github-pulse/skills/github-pulse/pulse.js`（以下 `pulse.js`。ワークスペースは `python3 tools/tasks.py where` で分かる）。

## 週のまとめを作る（「今週の GitHub をまとめて」）

1. `node pulse.js collect > "$TMPDIR/gp.json"` で材料を集める（GitHub の検索の上限のため約1分かかる。`GITHUB_TOKEN` があれば速い）。中身は分野ごとの急上昇（`trending`）・見張るリポジトリの版と反応の多い話題（`watched`）・本人の観点（`focus`）・気になる印（`marks`）・過去4週の見出し（`past_digests`）。
2. 題材を選ぶ。
   - 気になる印（`marks`）のリポジトリは必ず扱う。
   - 急上昇は星の数だけで選ばない。分野をまたいで目立つ流れ（同じ種類の道具が続けて伸びている等）を探す。過去のまとめと同じ話は「続報」として扱う。
   - 名前が「〜crack」「〜keygen」「free 〜 download」のようなもの、説明が空で星だけ多いものは、宣伝・不正の疑いがあるので扱わない。
   - 注目の上位は README か版の説明を実際に開いて（WebFetch など）、何をするものかを確かめる。確かめていない機能を書かない。
3. 「取り入れるなら」を書く。`focus` に照らして（空なら本人に何の参考にしたいかを一言聞き、設定の `focus` に残す）、具体的に取り入れられる案を1〜3個。根拠のリポジトリを `repos` に入れる。
4. 下の形で下書きを `$TMPDIR/gp-digest.json` に書き、`node pulse.js save "$TMPDIR/gp-digest.json"` で保存する（✗ が出たら直してもう一度）。保存先は `data/pack-store/github-pulse/group-digests/<週>.json`。
5. 本人に、見出しと注目3つを1行ずつ伝え、「情報 → GitHub の動き → 週のまとめ」で読めること（開いていたら開き直すと出る）を添える。終わったら気になる印は残してよい（本人が画面で外す）。

```json
{
  "index": {"week": "2026-w52", "title": "ローカルで動く AI エージェントが続々", "period": "2026-12-21〜2026-12-27"},
  "summary": "今週を1〜2文で（120字まで）。",
  "numbers": [{"value": "37.3k", "label": "1位の★", "note": "12/15 公開"}],
  "highlights": [
    {"emoji": "🚀", "title": "注目1の見出し", "hook": "ひとことで何が起きたか（60字まで）", "body": "くわしく。何が・なぜ伸びているか。", "repos": ["owner/name"]}
  ],
  "ideas": [
    {"title": "取り入れる案", "hook": "ひとことで何をするか（60字まで）", "body": "どこに・どう使うか。小さく試す一歩。", "repos": ["owner/name"]}
  ],
  "sources": [{"label": "owner/name の README", "url": "https://github.com/owner/name"}]
}
```

- `index.week` と `period` は `collect` の `week`・`period` をそのまま使う（`node pulse.js week` でも分かる）。同じ週を作り直すと上書きになる。作った日（`made`）は `save` が入れるので書かない（「今日」のカードはその日だけ出る）。
- **読ませるより見せる。** 画面は `title`・`hook`・`numbers` を大きく出し、`body` は「くわしく」に畳む。`hook` だけで要点が伝わるように書き、`body` は3文まで。
- `numbers` は今週を表す数字を2〜4個（`value` は「37.3k」「3版」のように10字まで。collect の値か、開いて確かめた値だけ）。
- `highlights` は3つ（1〜5）。`emoji` は中身に合う絵文字1つ。`sources` は実際に開いたページだけ。
- 書いたあと `node pulse.js check` で全部の週を確かめられる。

## 設定を直す

設定は `data/pack-store/github-pulse.json`。画面の［設定］でも直せる。AI が直すときは、足す・消す内容を表で見せて OK をもらってから、ほかの項目を壊さずに書き、JSON として読み直す。

```json
{
  "v": 1,
  "focus": "まとめで参考にする観点（例: 自分が作っている業務アプリに取り入れられること）",
  "fields": [{"id": "all", "label": "総合", "topics": []}, {"id": "mcp", "label": "MCP", "topics": ["mcp", "mcp-server"]}],
  "watch": ["owner/name"],
  "marks": {"owner/name": {"at": "2026-12-21"}}
}
```

- `fields` の先頭は `all`（総合）のまま。`topics` は GitHub の topic（英小文字・数字・ハイフン）で、どれか1つが付いたリポジトリが出る。足す前に `https://api.github.com/search/repositories?q=topic:<名前>` で件数を確かめ、0件に近いものは別の topic を探す。`id` は英小文字・数字・ハイフンで24文字まで。
- `watch` は `owner/name`。足す前に `https://api.github.com/repos/<owner/name>` があるか確かめる。
- ファイルが無いときは画面の既定値（`pulse.js` の `DEFAULT_FIELDS`・`DEFAULT_WATCH`）で始める。
