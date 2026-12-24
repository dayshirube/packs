# GitHub の動き（パックのルール）

週の初めに、GitHub の週のまとめを用意する。

- **朝の計画（「おはよう」・morning スキル）で、今週のまとめがまだ無いときだけ依頼カードを添える。** `node <ワークスペース>/packs/github-pulse/skills/github-pulse/pulse.js week` の `week` について、`data/pack-store/github-pulse/group-digests/<week>.json` が無いときだけ。あるときは何も言わない。
- `python3 tools/tasks.py routines` で `github-pulse/week` がオンなら自動で作られるので、依頼カードは出さない。
- まとめづくりは時間がかかるので、計画の確認を待たせない。画面のチャットでは返事の最後に依頼カード（```delegate）を出し、本人が押したら別のチャットで作る。依頼カードが使えない場所では、朝の確認を済ませてから同じ会話で github-pulse スキルを使う。
- 本人が押さなかった週・「今週はいらない」と言った週は催促しない。休みの日は頼まれたときだけ作る。
- 別のチャットから結果が届いたら、見出しと注目3つを1行ずつ伝える。

依頼カードの形（`<…>` は実際の値。パスは絶対パス）:

````
```delegate
to: claude
今週（<week>・<period>）の「GitHub の動き」の週のまとめを作ってください。
- 手順: <ワークスペース>/packs/github-pulse/skills/github-pulse/SKILL.md の「週のまとめを作る」に従う
- 保存: node pulse.js save で <ワークスペース>/data/pack-store/github-pulse/group-digests/<week>.json に保存する
- 完了の条件: node pulse.js check が ✓ になり、注目の上位は README か版の説明を実際に開いて確かめてある
- 終わったら、見出しと注目3つを1行ずつ報告する
```
````
