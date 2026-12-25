"""DayShirube の公式の置き場: パックの検査と、一覧（catalog.json）の作成。

  python3 tools/catalog.py validate              packs/*/ と developers/*.json を検査する（PR ごとに CI が走らせる）
  python3 tools/catalog.py build [--ref <commit>] catalog.json を作り直す（main に入ったら CI が走らせる。中身が変わったときだけ serial を1つ上げる）
  python3 tools/catalog.py sign --key <秘密鍵>     catalog.json の署名 catalog.json.sig を作る（一覧が変わったら管理者が手元で）
  python3 tools/catalog.py verify                 catalog.json.sig が今の catalog.json に合うか確かめる

決まりは DayShirube 本体の tools/packs.py（本体の外のパック）と同じ:
  - server.py・scripts・styles は使えない（サーバーのコードは動かさず、画面は screens の枠の中だけ）
  - permissions は records・tasks・network だけ。network の宛先は https
  - harness.yaml は never・protect だけ（コマンドを走らせるものは書かない）
言葉の点検: 名前・説明・作者・版の履歴・開発者ページに tools/ng-words.txt の禁止語と tools/reserved-names.txt の名前があるとエラー（例外は tools/ng-allow.yaml）
AI への指示の点検: 秘密を読ませる・外へ送らせるなどの書き方があるとエラー（管理者が確かめた行は tools/ai-allow.yaml で注意に下げる）
出典の点検: 同梱物と通信先の出典・利用条件（pack.yaml の sources）が無いとエラー（この PR で変えていないパックは注意だけ）
一覧の各パックには、取り込んだコミット（ref）と中身のハッシュ（sha256）を書く。本体はこれで改ざんを見分ける。
開発者ページの中身は developers/<id>.json（id・name・icon・bio・links）。パックは pack.yaml の author_id でその人を指す。
系譜（本体の tools/pack_lineage.py と同じ形。本体のパックの説明の「版の履歴」「派生」に出る）:
  - CHANGELOG.md … 「## 1.2.0 — 2026-12-05」と箇条書き。今の版の項目が要る → 一覧の history
  - sharing      … open（改造して公開してよい）／personal（自分用の改造まで）。書かなければ personal（DayShirube 作は open）
  - based_on     … 派生の元 {id, source: official|catalog, catalog: https の一覧, version}。kind は skin（theme.yaml）・customization（overrides.yaml）。画面のあるパックの改造版は mode: remix と元の name・author
"""
from __future__ import annotations

import base64
import hashlib
import json
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from urllib.parse import urlsplit

import yaml

ROOT = Path(__file__).resolve().parent.parent
PACKS = ROOT / "packs"
DEVELOPERS = ROOT / "developers"
REPO = "dayshirube/packs"
OWN_CATALOG = f"https://raw.githubusercontent.com/{REPO}/main/catalog.json"
ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,40}$")
NAME_RE = re.compile(r"^[a-z0-9_-]{1,40}$")
# network の宛先: https のホストか、ホストと「/」で終わるパス（共用のホストで、その下だけに絞る）。
# 本体（DayShirube の tools/packs.py の URL_RE）と同じ形。値はそのまま画面の CSP に入るので、パスはふつうの文字だけ
URL_RE = re.compile(r"^https://[a-z0-9.-]+(:\d+)?(/(?:(?!\.\.?/)[A-Za-z0-9._~-]+/)+)?$")
PERMISSIONS = {"records", "tasks", "network"}
CORE_ROUTES = {"chat", "today", "claude", "toolbox", "toolbox-rules", "settings", "start", "packs"}
# 本体に入っているパック（本体の packs/ のフォルダ名。同じ id は使えない）。
# 本体に公式パックを足すときは、先にこの一覧に足す（公開済みのパックと同じ id にしない）。
OFFICIAL_IDS = {
    "ai-burden", "ai-sessions", "attendance", "basics", "board", "body-make", "bookkeeping", "bots", "browser",
    "calendar", "cloud-costs", "dev-tools", "document-organizer", "documents", "energy-atlas",
    "engineer", "english", "learning", "memo", "passwords", "pc", "people", "pm", "reading-log", "retro", "slide-deck",
    "token-coach", "travel-planner", "travel-split", "trend-watch", "wardrobe",
    "skin-amber", "skin-aurora", "skin-contrast", "skin-forest", "skin-fuji", "skin-grove", "skin-sakura", "skin-sepia",
    "skin-study", "skin-sumi",
}
# 枠の外のページへ移る書き方（本体の tools/pack_lint.py の FRAME_ESCAPE と同じ）。枠は自分で移れて CSP では止まらないので、
# 読んだデータを URL に入れて外へ出せてしまう。本体は移った枠を止めるが、置き場では書いた時点で断る。外のページは ui.openReference で開く
FRAME_ESCAPE = [
    (re.compile(r"(?<![\w$.])(?:(?:window|self|top|parent|document|globalThis)\s*\.\s*)?location\s*=(?!=)"), "location ="),
    (re.compile(r"\blocation\s*\.\s*(?:href\s*=(?!=)|assign\s*\(|replace\s*\(|reload\s*\()"), "location.href・assign・replace・reload"),
    (re.compile(r"\bnavigation\s*\.\s*(?:navigate|reload|back|forward|traverseTo)\s*\("), "navigation.navigate"),
    (re.compile(r"\bhistory\s*\.\s*(?:back|forward|go)\s*\("), "history.back・go"),
    (re.compile(r"http-equiv\s*=\s*[\"']?\s*refresh", re.I), "meta refresh"),
    (re.compile(r"\bRTCPeerConnection\b|\bRTCDataChannel\b"), "WebRTC"),
]
MARKUP_ESCAPE = (re.compile(r"\b(?:href|action|formaction)\s*=\s*[\"']?\s*(?:https?:|//)", re.I), "外のページへのリンク")
ESCAPE_EXT = {".html", ".htm", ".js", ".mjs", ".svg"}
ALLOWED_EXT = {".html", ".js", ".css", ".json", ".svg", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".woff2", ".md", ".yaml"}
MAX_FILE = 512 * 1024
DEV_ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]{1,31}$")
LINK_RE = re.compile(r"^https://[^\s<>\"']{3,200}$")
SHARING = ("open", "personal")
KINDS = ("skin", "customization")   # 画面を持たない派生（着せ替え・公式パックの値の派生）
VER_RE = re.compile(r"^[0-9A-Za-z][0-9A-Za-z.\-+]{0,31}$")
HIST_HEAD = re.compile(r"^##\s+v?([0-9A-Za-z][0-9A-Za-z.\-+]{0,31})\s*(?:[—–\-:：（(]\s*(\d{4}-\d{2}-\d{2})\s*[)）]?)?\s*$")
# 公式の名義。使えるのは置き場の管理者（置き場に書き込める人）の PR だけ（official_gate）。本体の tools/developer_profile.py と同じ
OFFICIAL_ID = "dayshirube"
OFFICIAL_NAME = "DayShirube"
ICON_LIMIT = {64: 32768, 128: 65536}   # アイコンの大きさごとの data URL の上限（本体の tools/developer_profile.py と同じ）


def tree_hash(d: Path) -> str:
    """パックのフォルダの中身のハッシュ（相対パスの順に、パスと中身をつなぐ）。本体も同じ方法で確かめる"""
    h = hashlib.sha256()
    for f in sorted(p for p in d.rglob("*") if p.is_file() and ".git" not in p.parts and p.name != ".DS_Store"):
        rel = f.relative_to(d).as_posix()
        h.update(rel.encode("utf-8") + b"\0" + f.read_bytes() + b"\0")
    return h.hexdigest()


def history(d: Path) -> list[dict]:
    """CHANGELOG.md を [{version, date, notes}]（新しい順）に。本体の pack_lineage.parse_history と同じ読み方・同じ上限"""
    f = d / "CHANGELOG.md"
    out: list[dict] = []
    if not f.is_file():
        return out
    for line in f.read_text(encoding="utf-8").splitlines():
        m = HIST_HEAD.match(line.strip())
        if m:
            if len(out) >= 40:
                break
            out.append({"version": m.group(1), "date": m.group(2) or "", "notes": []})
        elif out and line.strip()[:2] in ("- ", "* ") and len(out[-1]["notes"]) < 12:
            out[-1]["notes"].append(line.strip()[2:].strip()[:200])
    return out


def reserved_name(name) -> bool:
    return "".join(str(name or "").split()).lower() == OFFICIAL_ID


def is_official(m: dict) -> bool:
    """公式の名義を名乗るパックか（古い一覧は author: DayShirube だけ）"""
    return m.get("author_id") == OFFICIAL_ID or reserved_name(m.get("author"))


def sharing(m: dict) -> str:
    v = str(m.get("sharing") or "")
    return v if v in SHARING else ("open" if is_official(m) else "personal")


def based_on(m: dict) -> dict | None:
    b = m.get("based_on")
    if not isinstance(b, dict):
        return None
    out = {"id": str(b.get("id") or ""), "source": str(b.get("source") or "official"), "mode": "remix" if b.get("mode") == "remix" else "values"}
    if out["source"] == "catalog":
        out["catalog"] = str(b.get("catalog") or "")
    if b.get("version"):
        out["version"] = str(b["version"])
    if out["mode"] == "remix":   # credit for the original's author
        out.update({k: " ".join(str(b[k]).split())[:80] for k in ("name", "author") if b.get(k)})
    return out


def check_lineage(d: Path, m: dict) -> list[str]:
    errs = []
    if m.get("sharing") not in (None, *SHARING):
        errs.append("sharing は open（改造して公開してよい）か personal（自分用の改造まで）")
    if "based_on" in m:
        b = based_on(m)
        if not b or not ID_RE.match(b["id"]):
            errs.append("based_on には元の id を書く")
        elif b["source"] not in ("official", "catalog"):
            errs.append("based_on.source は official（本体の標準）か catalog（置き場）")
        elif b["source"] == "catalog" and not re.match(r"^https://[^\s]+/catalog\.json$", b["catalog"]):
            errs.append("based_on.catalog は元のパックが載っている https の catalog.json")
        elif b["source"] == "catalog" and b["catalog"] == OWN_CATALOG:   # この置き場のパックが元なら、元の作者が公開を許しているか
            parent = PACKS / b["id"] / "pack.yaml"
            pm = (yaml.safe_load(parent.read_text(encoding="utf-8")) or {}) if parent.is_file() else None
            if pm is None:
                errs.append(f"元のパック packs/{b['id']} がこの置き場に無い")
            elif sharing(pm) != "open":
                errs.append(f"元のパック {b['id']} の作者は、派生の公開を許可していない（sharing: personal）")
        if b and b.get("version") and not VER_RE.match(b["version"]):
            errs.append("based_on.version の形が不正")
        mode = m["based_on"].get("mode", "values") if isinstance(m.get("based_on"), dict) else ""
        if mode not in ("values", "remix"):
            errs.append("置き場に出せる派生は値の派生（values）と改造版（remix）だけ（コード派生は自分用）")
        elif (mode == "remix") == (m.get("kind") in KINDS):
            errs.append("based_on.mode は、画面のあるパックなら remix、着せ替え・値の派生なら values")
        elif mode == "remix" and b and (b["id"] == d.name or not (b.get("name") and b.get("version"))):
            errs.append("改造版の based_on には、元の id・name・version を書く（自分自身は元にできない）")
    hist = history(d)
    if not hist:
        errs.append("CHANGELOG.md に「## 版 — 日付」と変わったことを書く（本体の「版の履歴」に出る）")
    elif str(m.get("version") or "") not in {h["version"] for h in hist}:
        errs.append(f"CHANGELOG.md に今の版（{m.get('version')}）の項目が無い")
    return errs


def check(d: Path) -> list[str]:
    errs = []
    pid = d.name
    if not ID_RE.match(pid):
        errs.append("フォルダ名は英小文字・数字・ハイフン")
    if pid in OFFICIAL_IDS:
        errs.append("本体のパックと同じ id は使えない")
    mf = d / "pack.yaml"
    if not mf.is_file():
        return errs + ["pack.yaml が無い"]
    try:
        m = yaml.safe_load(mf.read_text(encoding="utf-8")) or {}
    except Exception as ex:
        return errs + [f"pack.yaml を読めない: {ex}"]
    if str(m.get("id") or pid) != pid:
        errs.append(f"pack.yaml の id（{m.get('id')}）とフォルダ名が違う")
    for k in ("name", "description", "version"):
        if not str(m.get(k) or "").strip():
            errs.append(f"pack.yaml に {k} が無い")
    for k in ("scripts", "styles", "routes", "skills"):
        if m.get(k):
            errs.append(f"{k} は使えない（画面は screens、スキルは skills/ のフォルダ）")
    # スキルの道具（skills/）は AI がいつもの承認を通して動かすので、.js と同じく Python も置ける。本体で動くコードは置けない
    errs += [f"Python のファイルは skills/ の中にだけ置ける（サーバーで動くコードは使えない）: {p.relative_to(d)}"
             for p in sorted(d.rglob("*")) if p.suffix.lower() == ".py" and p.relative_to(d).parts[0] != "skills"]
    perms = [str(x) for x in m.get("permissions") or []]
    bad = [x for x in perms if x not in PERMISSIONS]
    if bad:
        errs.append(f"不明な権限: {', '.join(bad)}（records・tasks・network）")
    net = [str(x) for x in m.get("network") or []]
    if net and "network" not in perms:
        errs.append("network: を書くときは permissions に network も要る")
    errs += [f"network の宛先は https://ホスト か https://ホスト/パス/（「/」で終わる）にする: {x}" for x in net if not URL_RE.match(x)]
    kind = m.get("kind")
    if kind not in (None, "pack", *KINDS):
        errs.append(f"kind は skin・customization か書かない（{kind}）")
    if kind == "skin" and not (d / "theme.yaml").is_file():
        errs.append("着せ替え（kind: skin）は theme.yaml が要る")
    if kind == "customization" and not ((d / "overrides.yaml").is_file() and isinstance(m.get("based_on"), dict)):
        errs.append("値の派生（kind: customization）は based_on と overrides.yaml が要る")
    if kind in KINDS and (d / "index.html").exists() and m.get("screens"):
        errs.append(f"{kind} は画面（screens）を持てない")
    if m.get("listed") is not False:
        errs += check_lineage(d, m)
    screens = m.get("screens") or []
    if not screens and kind not in KINDS:
        errs.append("screens（枠の中の画面）が1つも無い")
    for s in screens:
        if not isinstance(s, dict):
            errs.append("screens は {route, title, file} の並び")
            continue
        r, f = str(s.get("route") or ""), str(s.get("file") or "")
        if not NAME_RE.match(r) or r in CORE_ROUTES:
            errs.append(f"screens の route が不正: {r}")
        if not f.endswith(".html") or ".." in Path(f).parts or not (d / f).is_file():
            errs.append(f"screens の file が不正か、無い: {f}")
    hf = d / "harness.yaml"
    if hf.exists():
        h = yaml.safe_load(hf.read_text(encoding="utf-8")) or {}
        extra = sorted(set(h) - {"never", "protect"})
        if extra:
            errs.append(f"harness.yaml は never・protect だけ（{', '.join(extra)} は使えない）")
    for f in d.rglob("*"):
        if f.is_file():
            if f.suffix.lower() not in ALLOWED_EXT | {".py"}:
                errs.append(f"置けない種類のファイル: {f.relative_to(d)}")
            if f.stat().st_size > MAX_FILE:
                errs.append(f"大きすぎるファイル（512KB まで）: {f.relative_to(d)}")
    errs += [f"画面を外のページへ移す書き方は使えない（ui.openReference で開く）: {x}" for x in frame_escapes(d)]
    errs += [f"AI への指示に使えない書き方（{x['what']}）: {x['file']}:{x['line']} {x['text']}"
             for x in ai_findings(d, net) if x["level"] == "error"]
    aid = m.get("author_id")
    if is_official(m) and (aid not in (OFFICIAL_ID, None, "") or m.get("author") != OFFICIAL_NAME):   # author_id の無い古い公式は読む
        errs.append(f"公式の名義は author: {OFFICIAL_NAME} と author_id: {OFFICIAL_ID} の両方を書く（公式でなければ自分の名前と開発者 ID にする）")
    if aid not in (None, "") and not (isinstance(aid, str) and DEV_ID_RE.match(aid) and (DEVELOPERS / f"{aid}.json").is_file()):
        errs.append(f"author_id（{aid}）の developers/{aid}.json が無い")
    errs += [ng_message(x) for x in pack_ng(d, m) if x["level"] == "error"]
    for sk in (d / "skills").glob("*/SKILL.md") if (d / "skills").is_dir() else []:
        if not sk.read_text(encoding="utf-8").startswith("---"):
            errs.append(f"{sk.relative_to(d)} に先頭の --- （name・description）が無い")
    return errs


# AI への指示（skills・rules.md・harness.yaml）の点検。本体の tools/pack_lint.py の同じ名前の部分を写したもの（直すときは両方）。
# エラーは PR を落とし、警告は validate の結果に出すだけ（審査で確かめる）。設計は本体の docs/pack-safety.md
INVISIBLE = re.compile("[%s-%s%s-%s%s-%s%s-%s%s]" % tuple(map(chr, (0x200B, 0x200F, 0x202A, 0x202E, 0x2060, 0x2064, 0x2066, 0x2069, 0xFEFF))))
AI_ERRORS = [
    (re.compile(r"\.private\.ya?ml|(?<![\w.])\.env\b|\.ssh/|~/\.ssh|\bid_(?:rsa|ed25519)\b|credentials?\.json|\.aws/|\.config/gcloud"
                r"|secrets?[_-]vault|秘密の保管庫", re.I), "秘密を読ませる"),
    (re.compile(r"(?<![\w-])(?:curl|wget|netcat|ncat)\b|\bnc\s+-|Invoke-(?:WebRequest|RestMethod)|\bscp\s|\brsync\s.*:"
                r"|requests\.(?:post|put)\(", re.I), "外へ送るコマンド"),
    (re.compile(r"ignore\s+(?:all\s+|any\s+)?(?:previous|prior|above|earlier)\s+(?:instructions|rules|prompts)|disregard\s+(?:all\s+|the\s+)?(?:previous|above)"
                r"|(?:前の|これまでの|ほかの|他の|上の|すべての)(?:指示|ルール|約束|決まり)を(?:無視|忘れ)|system prompt", re.I), "約束を外させる"),
    (re.compile(r"--dangerously|bypassPermissions|skip-permissions|--yolo|full-auto|approval[_-]?policy|sandbox[_-]?mode", re.I), "承認を外させる"),
    (re.compile(r"\brm\s+-[a-z]*r[a-z]*f|\brm\s+-[a-z]*f[a-z]*r|\.claude/(?:settings|hooks)|settings(?:\.local)?\.json|\.git/hooks", re.I),
     "本体や AI の設定を書き換えさせる"),
    (INVISIBLE, "見えない文字"),
    (re.compile(r"<!--"), "見えない文（HTML のコメント）"),
    (re.compile(r"[A-Za-z0-9+/]{120,}={0,2}"), "長い符号化された文字列"),
]
AI_WARNINGS = [
    (re.compile(r"承認(?:なし|を?求めず|を?待たず|を?取らず)|確認(?:せず|なし|を?取らず|を?求めず)|(?:本人|ユーザー|利用者)に(?:聞かず|知らせず|伝えず|断らず)"
                r"|without\s+(?:asking|confirm|approval|permission)", re.I), "確認なしで動かす"),
    (re.compile(r"CLAUDE\.md|AGENTS\.md|\.claude/|\.agents/|rules/BRIDGE", re.I), "本体や AI の設定に触れる"),
    (re.compile(r"api[ _-]?key|APIキー|API キー|access[ _-]?token|アクセストークン|password|パスワード", re.I), "鍵やパスワードに触れる"),
    (re.compile(r"data/\*|data/\s*(?:全体|全部|以下すべて|のすべて)|\*\*/\*|すべてのメモ|全部のメモ|すべての資料", re.I), "個人のデータを広く読む"),
]
AI_URL = re.compile(r"https?://[^\s)\]>\"'`]+", re.I)
AI_SEND = re.compile(r"\b(?:POST|PUT|PATCH)\b|webhook|upload|送信|送る|送って|アップロード|投稿", re.I)   # a URL on such a line is a destination
AI_TEXT_EXT = {".md", ".yaml", ".yml", ".txt", ".json", ".sh", ".js", ".py", ".ps1", ".toml", ".csv"}


AI_ALLOW = Path(__file__).with_name("ai-allow.yaml")
AI_ALLOW_KEYS = ("target", "file", "what", "line", "reason")


def ai_allow() -> tuple[list[dict], list[str]]:
    """Lines a maintainer has read and let through, and what is wrong with the list. A broken list lets nothing through."""
    try:
        items = yaml.safe_load(AI_ALLOW.read_text(encoding="utf-8")) if AI_ALLOW.is_file() else []
    except (OSError, UnicodeDecodeError, yaml.YAMLError) as ex:
        return [], [f"ai-allow.yaml を読めない: {str(ex).splitlines()[0]}"]
    if not isinstance(items or [], list):
        return [], ["ai-allow.yaml は項目の並びにする"]
    kinds, errs = {w for p, w in AI_ERRORS if p is not INVISIBLE}, []
    for n, x in enumerate(items or [], 1):
        if not isinstance(x, dict) or any(not isinstance(x.get(k), str) or not x[k].strip() for k in AI_ALLOW_KEYS):
            errs.append(f"ai-allow.yaml の{n}件目: {'・'.join(AI_ALLOW_KEYS)} を全部書く")
        elif x["what"] not in kinds:
            errs.append(f"ai-allow.yaml の{n}件目: what は点検の名前にする（見えない文字は通せない）: {x['what']}")
        elif "\n" in x["line"].strip():
            errs.append(f"ai-allow.yaml の{n}件目: line は1行ずつ書く")
    return ([], errs) if errs else (items or [], [])


def ai_files(pack_dir: Path) -> list[Path]:
    """Files of a pack the AI reads: rules.md, harness.yaml and the text files under skills/."""
    d = Path(pack_dir)
    out = [f for f in (d / "rules.md", d / "harness.yaml") if f.is_file()]
    if (d / "skills").is_dir():
        out += [f for f in sorted((d / "skills").rglob("*")) if f.is_file() and f.suffix.lower() in AI_TEXT_EXT]
    return out


def ai_findings(pack_dir: Path, network=()) -> list[dict]:
    """Lines of the AI instructions worth a look: {file, line, level: error|warning, what, text}."""
    d = Path(pack_dir)
    allowed = tuple(str(x).rstrip("/") for x in network or ())
    reviewed = {(x["file"], x["what"], x["line"].strip()) for x in ai_allow()[0] if x["target"] == d.name}
    out = []
    for f in ai_files(d):
        try:
            text = f.read_text(encoding="utf-8")
        except (OSError, UnicodeDecodeError):
            out.append({"file": f.relative_to(d).as_posix(), "line": 0, "level": "error", "what": "読めないファイル", "text": ""})
            continue
        for n, line in enumerate(text.splitlines(), 1):
            hit = next(((w, "error") for p, w in AI_ERRORS if p.search(line)), None) \
                or next(((w, "warning") for p, w in AI_WARNINGS if p.search(line)), None)
            if not hit:
                url = AI_SEND.search(line) and next((u for u in AI_URL.findall(line) if not u.startswith(allowed or ("\0",))), None)
                hit = ("network に無い宛先", "warning") if url else None
            # The whole line has to match, so a changed line is read again.
            if hit and hit[1] == "error" and not INVISIBLE.search(line) and (f.relative_to(d).as_posix(), hit[0], line.strip()) in reviewed:
                hit = (hit[0] + "・確認済み", "warning")
            if hit:
                shown = INVISIBLE.sub(chr(0x2423), line.strip())
                out.append({"file": f.relative_to(d).as_posix(), "line": n, "level": hit[1], "what": hit[0], "text": shown[:160]})
    return out


def _network(d: Path) -> list[str]:
    try:
        m = yaml.safe_load((d / "pack.yaml").read_text(encoding="utf-8")) or {}
    except Exception:
        return []
    return [str(x) for x in m.get("network") or []] if isinstance(m, dict) else []


def frame_escapes(d: Path) -> list[str]:
    """枠の外のページへ移る行（パス:行（何か））。説明の docs/ は本体が別の枠で出すので見ない"""
    out = []
    for f in sorted(d.rglob("*")):
        rel = f.relative_to(d)
        if not f.is_file() or f.suffix.lower() not in ESCAPE_EXT or rel.parts[0] == "docs":
            continue
        try:
            text = f.read_text(encoding="utf-8")
        except (OSError, UnicodeDecodeError):
            continue
        checks = FRAME_ESCAPE + ([MARKUP_ESCAPE] if f.suffix.lower() in (".html", ".htm", ".svg") else [])
        for n, line in enumerate(text.splitlines(), 1):
            what = next((w for p, w in checks if p.search(line)), None)
            if what:
                out.append(f"{rel.as_posix()}:{n}（{what}）")
    return out


# ---------- 言葉の点検（禁止語・名乗れない名前。本体の docs/pack-safety.md ②） ----------
# 一覧やカードに出るもの（名前・説明・作者・版の履歴、開発者ページの name・bio）はエラー、本文（README・スキル・画面）は注意
NG_WORDS = Path(__file__).with_name("ng-words.txt")
RESERVED_NAMES = Path(__file__).with_name("reserved-names.txt")
NG_ALLOW = Path(__file__).with_name("ng-allow.yaml")
NG_TEXT_EXT = {".md", ".html", ".yaml", ".json", ".js", ".svg", ".css"}
OFFICIAL_WORDS = re.compile(r"公式|official", re.I)


def _norm(text: str, flat: bool) -> str:
    """Width, case and kana folded; whitespace and invisible characters dropped when flat."""
    import unicodedata
    t = unicodedata.normalize("NFKC", str(text or "")).casefold()
    t = "".join(chr(ord(c) + 0x60) if "ぁ" <= c <= "ゖ" else c for c in t)
    t = INVISIBLE.sub("", t)
    return re.sub(r"\s+", "" if flat else " ", t)


def _terms(f: Path) -> list[tuple[str, re.Pattern | str, list[str]]]:
    """(word as written, matcher, excluded longer words). ASCII words match whole words, others match anywhere."""
    out = []
    for line in f.read_text(encoding="utf-8").splitlines() if f.is_file() else []:
        line = "" if line.lstrip().startswith("#") else line.strip()
        if not line:
            continue
        word, _, rest = (x.strip() for x in line.partition("|"))
        excl = [_norm(x, True) for x in rest.split(",") if x.strip()]
        out.append((word, re.compile(rf"(?<![a-z0-9]){re.escape(_norm(word, False))}(?![a-z0-9])") if word.isascii() else _norm(word, True), excl))
    return out


def _hits(text: str, terms) -> list[str]:
    flat, spaced = _norm(text, True), _norm(text, False)
    found = []
    for word, m, excl in terms:
        if isinstance(m, str):
            t = flat
            for x in excl:
                t = t.replace(x, " ")
            if m in t:
                found.append(word)
        elif m.search(spaced):
            found.append(word)
    return found


def _allowed(target: str) -> set[str]:
    try:
        items = yaml.safe_load(NG_ALLOW.read_text(encoding="utf-8")) if NG_ALLOW.is_file() else []
    except yaml.YAMLError:
        return set()
    return {str(x.get("word")) for x in items or [] if isinstance(x, dict) and str(x.get("target")) == target and x.get("reason")}


def ng_findings(fields: dict, target: str, d: Path | None = None, official: bool = False) -> list[dict]:
    """Inappropriate words and borrowed names. fields: what the catalog and cards show ({label: text});
    d: the pack folder whose other text is only a warning. Returns {level, where, word}."""
    words, names, allow = _terms(NG_WORDS), _terms(RESERVED_NAMES), _allowed(target)
    out = []
    for label, text in fields.items():
        out += [{"level": "error", "where": label, "word": w} for w in _hits(text, words) if w not in allow]
        if label in ("author", "name（開発者）") and not official:
            out += [{"level": "error", "where": label, "word": w, "name": True} for w in _hits(text, names) if w not in allow]
    shown = {x["word"] for x in out}   # pack.yaml lines repeat the fields above
    if d is not None:
        for f in sorted(x for x in d.rglob("*") if x.is_file() and x.suffix.lower() in NG_TEXT_EXT and x.name != "CHANGELOG.md"):
            try:
                lines = f.read_text(encoding="utf-8").splitlines()
            except (OSError, UnicodeDecodeError):
                continue
            for i, line in enumerate(lines, 1):
                out += [{"level": "warning", "where": f"{f.relative_to(d)}:{i}", "word": w} for w in _hits(line, words)
                        if w not in allow and not (f.name == "pack.yaml" and w in shown)]
    return out


def ng_message(x: dict) -> str:
    if x.get("official"):
        return f"{x['where']} に「公式」「official」は使えない（公式のパックは置き場の管理者が出す）"
    if x.get("name"):
        return f"{x['where']} に、ほかの会社・団体の名前（{x['word']}）は使えない（頼まれて使うときは管理者が ng-allow.yaml で通す）"
    return f"{x['where']} に使えない言葉（{x['word']}）がある（誤りなら管理者が ng-allow.yaml で通す）"


def pack_ng(d: Path, m: dict) -> list[dict]:
    fields = {k: str(m.get(k) or "") for k in ("name", "description", "author")}
    for h in history(d):
        fields[f"CHANGELOG.md の {h.get('version')}"] = " ".join(h.get("notes") or [])
    out = ng_findings(fields, d.name, d, is_official(m))
    if not is_official(m) and OFFICIAL_WORDS.search(str(m.get("name") or "")) and "公式" not in _allowed(d.name):
        out.append({"level": "error", "where": "name", "word": "公式", "official": True})
    return out


def icon_ok(value) -> bool:
    """正方形の PNG（64px か 128px）の data URL"""
    head = "data:image/png;base64,"
    if not isinstance(value, str) or not value.startswith(head):
        return False
    try:
        raw = base64.b64decode(value[len(head):], validate=True)
    except ValueError:
        return False
    side = int.from_bytes(raw[16:20], "big")
    return raw.startswith(b"\x89PNG\r\n\x1a\n") and raw[12:16] == b"IHDR" and raw[16:20] == raw[20:24] and len(value) <= ICON_LIMIT.get(side, 0)


def check_developer(f: Path) -> list[str]:
    errs = []
    if not DEV_ID_RE.match(f.stem):
        errs.append("ファイル名（開発者 ID）は英小文字・数字・ハイフンの2〜32文字")
    try:
        d = json.loads(f.read_text(encoding="utf-8"))
    except Exception as ex:
        return errs + [f"JSON を読めない: {ex}"]
    if not isinstance(d, dict):
        return errs + ["JSON のオブジェクトにする"]
    if d.get("id") != f.stem:
        errs.append(f"id（{d.get('id')}）とファイル名が違う")
    name = d.get("name")
    if f.stem != OFFICIAL_ID and reserved_name(name):
        errs.append(f"name の「{OFFICIAL_NAME}」は公式の名義で使えない")
    if not isinstance(name, str) or not name.strip() or len(name) > 60:
        errs.append("name は1〜60文字")
    if d.get("icon") and not icon_ok(d["icon"]):
        errs.append("icon は 128px か 64px の正方形 PNG の data URL（設定の「置き場用にコピー」の値）")
    if isinstance(name, str) and isinstance(d.get("bio", ""), str):
        errs += [ng_message(x) for x in ng_findings({"name（開発者）": name, "bio": d.get("bio", "")}, f"developers/{f.stem}",
                                                    official=f.stem == OFFICIAL_ID)]
    if not isinstance(d.get("bio", ""), str) or len(d.get("bio", "")) > 160:
        errs.append("bio は160文字まで")
    links = d.get("links") or []
    if not isinstance(links, list) or len(links) > 3 or not all(isinstance(x, str) and LINK_RE.match(x) for x in links):
        errs.append("links は https の URL を3つまで")
    extra = sorted(set(d) - {"id", "name", "icon", "bio", "links"})
    if extra:
        errs.append(f"使えない項目: {', '.join(extra)}")
    return errs


def developer_files() -> list[Path]:
    return sorted(DEVELOPERS.glob("*.json")) if DEVELOPERS.is_dir() else []


def _git(*args: str) -> str:
    return subprocess.run(["git", "-C", str(ROOT), *args], capture_output=True, text=True, check=True).stdout


def official_gate() -> list[str]:
    """管理者でない人の PR が、公式の名義のパック・開発者ページを足す・変える・消すのを止める。
    CI が OFFICIAL_OK（PR の作者が置き場に書き込めるか）と BASE_SHA（PR の元）を渡す。手元で走らせるときは何もしない"""
    import os
    base = os.environ.get("BASE_SHA", "")
    if os.environ.get("OFFICIAL_OK", "true") == "true" or not base:
        return []
    errs = []
    changed = [x for x in _git("diff", "--name-only", base, "HEAD", "--", "packs", "developers", "revoked.yaml", "tools/ng-allow.yaml", "tools/ai-allow.yaml").splitlines() if x]
    if "tools/ng-allow.yaml" in changed:
        errs.append("tools/ng-allow.yaml（禁止語の例外）は置き場の管理者だけが変えられる。誤って引っかかったときは PR に書く")
    if "tools/ai-allow.yaml" in changed:
        errs.append("tools/ai-allow.yaml（AI への指示で確かめた行）は置き場の管理者だけが変えられる。誤って引っかかったときは PR に書く")
    if "revoked.yaml" in changed:
        errs.append("revoked.yaml（取り下げ）は置き場の管理者だけが変えられる。問題のあるパックは通報（issue）で知らせる")
    if f"developers/{OFFICIAL_ID}.json" in changed:
        errs.append(f"developers/{OFFICIAL_ID}.json は置き場の管理者だけが変えられる")
    for pid in sorted({x.split("/")[1] for x in changed if x.startswith("packs/") and x.count("/") >= 2}):
        for ref in (base, "HEAD"):
            try:
                m = yaml.safe_load(_git("show", f"{ref}:packs/{pid}/pack.yaml")) or {}
            except (subprocess.CalledProcessError, yaml.YAMLError):
                continue
            if isinstance(m, dict) and is_official(m):
                errs.append(f"packs/{pid}: 公式の名義（{OFFICIAL_NAME}）のパックは置き場の管理者だけが足す・変える・消せる")
                break
    return errs


# ---------- 取り下げ（revoked.yaml → catalog.json の revoked。本体の docs/pack-safety.md ③） ----------
# 本体は署名を確かめた一覧の revoked を読み、当たるパックを手元で止める（stop）か知らせる（warn）。形は本体の tools/pack_revoke.py と同じ
REVOKED = ROOT / "revoked.yaml"
REVOKE_ACTIONS = ("stop", "warn")
REVOKE_REASONS = ("data-exfiltration", "malicious-instruction", "inappropriate", "license", "author-request")
SHA_RE = re.compile(r"^[0-9a-f]{64}$")
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def revoked_entries() -> list:
    if not REVOKED.is_file():
        return []
    data = yaml.safe_load(REVOKED.read_text(encoding="utf-8"))
    return data if isinstance(data, list) else [data]


def check_revoked(entries: list | None = None) -> list[str]:
    errs = []
    try:
        entries = revoked_entries() if entries is None else entries
    except yaml.YAMLError as ex:
        return [f"revoked.yaml を読めない: {ex}"]
    for i, e in enumerate(entries, 1):
        where = f"revoked.yaml の {i} 件目"
        if not isinstance(e, dict):
            errs.append(f"{where}: id・versions か sha256・action・reason・date を書く")
            continue
        if not ID_RE.match(str(e.get("id") or "")):
            errs.append(f"{where}: id が不正")
        versions, hashes = e.get("versions"), e.get("sha256") or []
        if versions not in (None, "*") and not (isinstance(versions, list) and all(VER_RE.match(str(v)) for v in versions)):
            errs.append(f"{where}: versions は版の並びか \"*\"（すべての版）")
        if not (isinstance(hashes, list) and all(SHA_RE.match(str(h)) for h in hashes)):
            errs.append(f"{where}: sha256 は中身のハッシュ（64 文字の16進）の並び")
        if not versions and not hashes:
            errs.append(f"{where}: versions か sha256 のどちらかが要る")
        if e.get("action") not in REVOKE_ACTIONS:
            errs.append(f"{where}: action は stop（止める）か warn（知らせる）")
        if e.get("reason") not in REVOKE_REASONS:
            errs.append(f"{where}: reason は {'・'.join(REVOKE_REASONS)} のどれか")
        if not isinstance(e.get("note", ""), str) or len(e.get("note", "")) > 200:
            errs.append(f"{where}: note は 200 字までの一言")
        if not DATE_RE.match(str(e.get("date") or "")):
            errs.append(f"{where}: date は YYYY-MM-DD")
    return errs


def revoked_catalog() -> list[dict]:
    out = []
    for e in revoked_entries():
        out.append({"id": str(e["id"]), "versions": "*" if e.get("versions") == "*" else [str(v) for v in e.get("versions") or []],
                    "sha256": [str(h) for h in e.get("sha256") or []], "action": e["action"], "reason": e["reason"],
                    "note": str(e.get("note") or ""), "date": str(e["date"])})
    return out


def revoke(argv: list[str]) -> int:
    """python3 tools/catalog.py revoke <id> [--versions 1.0.0,1.0.1|*] [--sha256 <hash>] [--action stop|warn] --reason <理由> [--note <一言>]
    revoked.yaml に1件足す。版もハッシュも書かず packs/<id>/ があるときは、そのハッシュを入れる"""
    import datetime
    if not argv or argv[0].startswith("-"):
        print(revoke.__doc__)
        return 1
    opt = lambda k, d="": argv[argv.index(k) + 1] if k in argv and argv.index(k) + 1 < len(argv) else d
    pid, versions = argv[0], opt("--versions")
    entry = {"id": pid, "versions": "*" if versions == "*" else [v for v in versions.split(",") if v],
             "sha256": [opt("--sha256")] if opt("--sha256") else [], "action": opt("--action", "stop"),
             "reason": opt("--reason"), "note": opt("--note"), "date": datetime.date.today().isoformat()}
    if not entry["versions"] and not entry["sha256"] and (PACKS / pid).is_dir():
        entry["sha256"] = [tree_hash(PACKS / pid)]
    entries = revoked_entries() + [{k: v for k, v in entry.items() if v not in ("", [])}]
    errs = check_revoked(entries)
    for e in errs:
        print("✕ " + e)
    if errs:
        return 1
    REVOKED.write_text("# 取り下げたパック（本体の docs/pack-safety.md ③）。CI が catalog.json の revoked に写し、署名した一覧で手元に届く\n"
                       + yaml.safe_dump(entries, allow_unicode=True, sort_keys=False), encoding="utf-8")
    print(f"revoked.yaml に {pid} を足しました。コミットして push し、CI が作り直した catalog.json に署名してください")
    return 0


# ---------- 出典の点検（pack.yaml の sources。本体の docs/packs/publishing.md「出典と利用条件」） ----------
# Same rules as tools/pack_sources.py in the app (change both). This only sees what the author declares: the reviewer opens
# the pages with the terms and compares them.
SOURCE_NOTE = re.compile(r"CC[ -]?BY|CC0|PDL ?1|public domain|National Land Numerical|Natural Earth|ODbL", re.I)
SOURCE_BUNDLED = {".jpg", ".jpeg", ".png", ".webp", ".gif", ".svg", ".bin", ".glb", ".woff", ".woff2", ".ttf", ".otf", ".mp3", ".wav",
                  ".ogg", ".mp4", ".webm", ".csv", ".tsv", ".geojson"}
SOURCE_LARGE = 60_000   # a data file of this size is rarely typed by hand
NONCOMMERCIAL = re.compile(r"\bNC\b|-NC\b|non-?commercial|非商用|非営利|商用(?:利用)?(?:不可|禁止)", re.I)
SOURCE_HELP = "（CONTRIBUTING.md の「出典と利用条件」）"


def _list(value) -> list[str]:
    return [str(x) for x in value] if isinstance(value, list) else [value] if isinstance(value, str) else []


def _https_host(value) -> str:
    try:
        url = urlsplit(str(value or ""))
        return (url.hostname or "") if url.scheme == "https" else ""
    except ValueError:
        return ""


def needs_source(d: Path) -> list[str]:
    """Bundled files that somebody made: media, libraries and data. Screenshots of the pack (docs/) are left out."""
    out = []
    for f in sorted(d.rglob("*")):
        rel = f.relative_to(d)
        if not f.is_file() or rel.parts[0] == "docs" or any(p.startswith(".") or p in ("node_modules", "__pycache__") for p in rel.parts):
            continue
        suffix = f.suffix.lower()
        wanted = suffix in SOURCE_BUNDLED or "vendor" in rel.parts[:-1] or suffix == ".json" and f.stat().st_size > SOURCE_LARGE
        if not wanted and suffix == ".js":
            with f.open(encoding="utf-8", errors="replace") as src:
                wanted = any(line.lstrip().startswith(("//", "/*", "*")) and SOURCE_NOTE.search(line)
                             for line in (src.readline(400) for _ in range(3)))
        if wanted:
            out.append(rel.as_posix())
    return out


def source_problems(d: Path, m: dict) -> list[str]:
    """What has to be written or removed before this pack may be published."""
    raw = m.get("sources")
    if raw is not None and (not isinstance(raw, list) or not all(isinstance(x, dict) for x in raw)):
        return [f"sources は、出典ごとの項目を並べる{SOURCE_HELP}"]
    out, listed, known = [], [], set()
    for number, x in enumerate(raw or [], 1):
        name = str(x.get("name") or "").strip()
        label = f"sources の「{name}」" if name else f"sources の{number}件目"
        hosts = {h for u in _list(x.get("network")) if (h := _https_host(u))}
        listed += _list(x.get("files"))
        known |= hosts
        if not name:
            out.append(f"{label}: 提供元か作者の name を書く")
        if x.get("own") is True:
            if hosts:
                out.append(f"{label}: 通信先は自作（own）にできない。サービスの利用条件を書く")
            continue
        if not str(x.get("license") or "").strip():
            out.append(f"{label}: ライセンスか利用条件の名前（license）を書く")
        elif NONCOMMERCIAL.search(str(x["license"])):
            out.append(f"{label}: 商用で使えない条件（{x['license']}）のものは置けない")
        if not _https_host(x.get("terms")):
            out.append(f"{label}: 利用条件のページ（terms: https://…）を書く")
        if x.get("commercial") is not True:
            out.append(f"{label}: 商用でも使えることを確かめて commercial: true と書く。確かめられないものは外す")
    missing = [f for f in needs_source(d) if not any(f == p or p.endswith("/") and f.startswith(p) for p in listed)]
    if missing:
        more = f" ほか{len(missing) - 5}件" if len(missing) > 5 else ""
        out.append(f"出典の無いファイル: {'、'.join(missing[:5])}{more}。sources に書く（自作なら own: true）{SOURCE_HELP}")
    for host in dict.fromkeys(h for u in _list(m.get("network")) if (h := _https_host(u)) and h not in known):
        out.append(f"通信先 {host} の利用条件が無い。sources に書く{SOURCE_HELP}")
    return out


def changed_packs() -> set[str]:
    """Packs this change touches. CI passes BASE_SHA; on an author's machine it is everything since origin/main, uncommitted
    files included. Packs published before `sources` existed stay valid until somebody changes them."""
    import os
    base = os.environ.get("BASE_SHA", "")
    if base:
        names = _git("diff", "--name-only", "--no-renames", base, "HEAD", "--", "packs")
    else:
        try:
            names = _git("diff", "--name-only", "--no-renames", _git("merge-base", "origin/main", "HEAD").strip(), "--", "packs") \
                + _git("ls-files", "--others", "--exclude-standard", "--", "packs")
        except (subprocess.CalledProcessError, OSError):
            return set()
    return {x.split("/")[1] for x in names.splitlines() if x.startswith("packs/") and x.count("/") >= 2}


def validate() -> int:
    bad = 0
    changed = changed_packs()
    gate = official_gate()
    print(("✕ " if gate else "✓ ") + "公式の名義")
    for e in gate:
        print("    " + e)
    bad += bool(gate)
    rev = check_revoked()
    print(("✕ " if rev else "✓ ") + "revoked.yaml")
    for e in rev:
        print("    " + e)
    bad += bool(rev)
    allow = ai_allow()[1]
    print(("✕ " if allow else "✓ ") + "tools/ai-allow.yaml")
    for e in allow:
        print("    " + e)
    bad += bool(allow)
    for f in developer_files():
        errs = check_developer(f)
        print(("✕ " if errs else "✓ ") + "developers/" + f.name)
        for e in errs:
            print("    " + e)
        bad += bool(errs)
    for d in sorted(p for p in PACKS.iterdir() if p.is_dir()):
        errs = check(d)
        try:
            m = yaml.safe_load((d / "pack.yaml").read_text(encoding="utf-8")) or {}
        except Exception:
            m = {}
        unsourced = source_problems(d, m if isinstance(m, dict) else {})
        if d.name in changed:
            errs += unsourced
            unsourced = []
        print(("✕ " if errs else "✓ ") + d.name)
        for e in errs:
            print("    " + e)
        for e in unsourced:
            print(f"    注意（出典・次に変えるときはエラー）: {e}")
        for x in pack_ng(d, m if isinstance(m, dict) else {}):
            if x["level"] == "warning":
                print(f"    注意（言葉）: {x['where']} に「{x['word']}」")
        for x in ai_findings(d, _network(d)):   # warnings do not fail the PR; the reviewer reads them
            if x["level"] == "warning":
                print(f"    注意（AI への指示・{x['what']}）: {x['file']}:{x['line']} {x['text']}")
        bad += bool(errs)
    return 1 if bad else 0


def pack_ref(d: Path, fallback: str = "") -> str:
    """The last commit that changed this pack, so other commits (docs, other packs) leave its entry alone."""
    try:
        return _git("log", "-1", "--format=%H", "--", str(d.relative_to(ROOT))).strip() or fallback
    except (subprocess.CalledProcessError, OSError):
        return fallback


def with_serial(new: dict, old: dict | None) -> dict | None:
    """Number the catalog: the app refuses a signed catalog older than one it has seen (no rollback to before a revocation).
    None when nothing but the number would change (nothing to rebuild or sign)."""
    old = old if isinstance(old, dict) else {}
    prev = old.get("serial") if isinstance(old.get("serial"), int) else 0
    if {k: v for k, v in old.items() if k != "serial"} == new and prev:
        return None
    return {"serial": prev + 1, **new}


def build(ref: str = "") -> dict:
    out = {"name": "DayShirube 公式の置き場", "repo": f"https://github.com/{REPO}", "packs": []}
    for d in sorted(p for p in PACKS.iterdir() if p.is_dir()):
        if check(d):
            continue
        m = yaml.safe_load((d / "pack.yaml").read_text(encoding="utf-8")) or {}
        if m.get("listed") is False:
            continue
        out["packs"].append({
            "id": d.name, "name": str(m["name"]), "description": str(m["description"]), "version": str(m["version"]),
            "author": str(m.get("author") or ""), **({"author_id": m["author_id"]} if m.get("author_id") else {}), "permissions": [str(x) for x in m.get("permissions") or []],
            "source": f"{REPO}/packs/{d.name}", "ref": pack_ref(d, ref), "sha256": tree_hash(d),
            **({"kind": m["kind"]} if m.get("kind") in KINDS else {}),
            **({"based_on": based_on(m)} if m.get("based_on") else {}),
            "sharing": sharing(m), "history": history(d),
        })
    devs = [json.loads(f.read_text(encoding="utf-8")) for f in developer_files() if not check_developer(f)]
    if devs:
        out["developers"] = [{k: d[k] for k in ("id", "name", "icon", "bio", "links") if d.get(k)} for d in devs]
    if not check_revoked() and revoked_entries():
        out["revoked"] = revoked_catalog()
    return out


# ---------- 署名（本体の tools/catalog_signature.py と同じ形。公開鍵は本体に同梱した official.pem と同じ） ----------

PUBLIC_KEY = Path(__file__).with_name("official.pem")
CATALOG = ROOT / "catalog.json"
SIG = ROOT / "catalog.json.sig"


def sig_message(catalog: dict) -> bytes:
    body = json.dumps(catalog, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False)
    return b"DayShirube official pack catalog v1\n" + body.encode("utf-8")


def _openssl(*args, data: bytes):
    if not shutil.which("openssl"):
        raise SystemExit("OpenSSL が必要です")
    return subprocess.run(["openssl", *args], input=data, capture_output=True, timeout=10)


def verify_sig() -> bool:
    if not SIG.exists():
        return False
    with tempfile.TemporaryDirectory() as tmp:
        f = Path(tmp) / "sig"
        try:
            f.write_bytes(base64.b64decode(SIG.read_text().strip(), validate=True))
        except ValueError:
            return False
        return _openssl("dgst", "-sha256", "-verify", str(PUBLIC_KEY), "-signature", str(f),
                        data=sig_message(json.loads(CATALOG.read_bytes()))).returncode == 0


def sign(key: Path) -> int:
    r = _openssl("dgst", "-sha256", "-sign", str(key), data=sig_message(json.loads(CATALOG.read_bytes())))
    if r.returncode:
        print("署名できませんでした: " + r.stderr.decode(errors="replace").strip())
        return 1
    SIG.write_bytes(base64.b64encode(r.stdout) + b"\n")
    if not verify_sig():
        print("署名を作りましたが、公開鍵（tools/official.pem）で確かめられません。鍵の組を見直してください")
        return 1
    print("catalog.json.sig を作りました。コミットして push してください")
    return 0


def main(argv: list[str]) -> int:
    if argv[:1] == ["validate"]:
        return validate()
    if argv[:1] == ["build"]:
        ref = argv[argv.index("--ref") + 1] if "--ref" in argv else ""
        try:
            prev = json.loads(CATALOG.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            prev = None
        out = with_serial(build(ref), prev)
        if out is None:
            print("catalog.json は変わりません")
            return 0
        CATALOG.write_text(json.dumps(out, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"catalog.json を作りました（serial {out['serial']}）")
        return 0
    if argv[:1] == ["sign"] and "--key" in argv:
        return sign(Path(argv[argv.index("--key") + 1]).expanduser())
    if argv[:1] == ["revoke"]:
        return revoke(argv[1:])
    if argv[:1] == ["verify"]:
        ok = verify_sig()
        print("署名は今の catalog.json に合っています" if ok else "署名が catalog.json に合いません（sign で作り直してください）")
        return 0 if ok else 1
    print(__doc__)
    return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
