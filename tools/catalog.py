"""DayShirube の公式の置き場: パックの検査と、一覧（catalog.json）の作成。

  python3 tools/catalog.py validate              packs/*/ と developers/*.json を検査する（PR ごとに CI が走らせる）
  python3 tools/catalog.py build [--ref <commit>] catalog.json を作り直す（main に入ったら CI が走らせる）
  python3 tools/catalog.py sign --key <秘密鍵>     catalog.json の署名 catalog.json.sig を作る（一覧が変わったら管理者が手元で）
  python3 tools/catalog.py verify                 catalog.json.sig が今の catalog.json に合うか確かめる

決まりは DayShirube 本体の tools/packs.py（本体の外のパック）と同じ:
  - server.py・scripts・styles は使えない（サーバーのコードは動かさず、画面は screens の枠の中だけ）
  - permissions は tasks・network だけ。network の宛先は https
  - harness.yaml は never・protect だけ（コマンドを走らせるものは書かない）
一覧の各パックには、取り込んだコミット（ref）と中身のハッシュ（sha256）を書く。本体はこれで改ざんを見分ける。
開発者ページの中身は developers/<id>.json（id・name・icon・bio・links）。パックは pack.yaml の author_id でその人を指す。
系譜（本体の tools/pack_lineage.py と同じ形。本体のパックの説明の「版の履歴」「派生」に出る）:
  - CHANGELOG.md … 「## 1.2.0 — 2026-12-05」と箇条書き。今の版の項目が要る → 一覧の history
  - sharing      … open（改造して公開してよい）／personal（自分用の改造まで）。書かなければ personal（DayShirube 作は open）
  - based_on     … 派生の元 {id, source: official|catalog, catalog: https の一覧, version}。kind は skin（theme.yaml）・customization（overrides.yaml）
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

import yaml

ROOT = Path(__file__).resolve().parent.parent
PACKS = ROOT / "packs"
DEVELOPERS = ROOT / "developers"
REPO = "dayshirube/packs"
OWN_CATALOG = f"https://raw.githubusercontent.com/{REPO}/main/catalog.json"
ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,40}$")
NAME_RE = re.compile(r"^[a-z0-9_-]{1,40}$")
URL_RE = re.compile(r"^https://[a-z0-9.-]+(:\d+)?$")
PERMISSIONS = {"tasks", "network"}
CORE_ROUTES = {"chat", "today", "claude", "toolbox", "toolbox-rules", "settings", "start", "packs"}
OFFICIAL_IDS = {"basics", "documents", "engineer", "learning", "pc"}   # 本体に入っているパック（同じ id は使えない）
ALLOWED_EXT = {".html", ".js", ".css", ".json", ".svg", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".woff2", ".md", ".yaml"}
MAX_FILE = 512 * 1024
DEV_ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]{1,31}$")
LINK_RE = re.compile(r"^https://[^\s<>\"']{3,200}$")
SHARING = ("open", "personal")
KINDS = ("skin", "customization")   # 画面を持たない派生（着せ替え・公式パックの値の派生）
VER_RE = re.compile(r"^[0-9A-Za-z][0-9A-Za-z.\-+]{0,31}$")
HIST_HEAD = re.compile(r"^##\s+v?([0-9A-Za-z][0-9A-Za-z.\-+]{0,31})\s*(?:[—–\-:：（(]\s*(\d{4}-\d{2}-\d{2})\s*[)）]?)?\s*$")
# 公式の名義。使えるのは置き場の管理者（dayshirube の OWNER・MEMBER）の PR だけ（official_gate）。本体の tools/developer_profile.py と同じ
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
    out = {"id": str(b.get("id") or ""), "source": str(b.get("source") or "official"), "mode": "values"}
    if out["source"] == "catalog":
        out["catalog"] = str(b.get("catalog") or "")
    if b.get("version"):
        out["version"] = str(b["version"])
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
        if isinstance(m.get("based_on"), dict) and m["based_on"].get("mode", "values") != "values":
            errs.append("置き場に出せる派生は値の派生（based_on.mode: values）だけ（コード派生は自分用）")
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
    if (d / "server.py").exists() or any(p.suffix == ".py" for p in d.rglob("*")):
        errs.append("Python のファイルは置けない（サーバーで動くコードは使えない）")
    perms = [str(x) for x in m.get("permissions") or []]
    bad = [x for x in perms if x not in PERMISSIONS]
    if bad:
        errs.append(f"不明な権限: {', '.join(bad)}（tasks・network）")
    net = [str(x) for x in m.get("network") or []]
    if net and "network" not in perms:
        errs.append("network: を書くときは permissions に network も要る")
    errs += [f"network の宛先は https://ホスト にする: {x}" for x in net if not URL_RE.match(x)]
    kind = m.get("kind")
    if kind not in (None, "pack", *KINDS):
        errs.append(f"kind は skin・customization か書かない（{kind}）")
    if kind == "skin" and not (d / "theme.yaml").is_file():
        errs.append("着せ替え（kind: skin）は theme.yaml が要る")
    if kind == "customization" and not ((d / "overrides.yaml").is_file() and isinstance(m.get("based_on"), dict)):
        errs.append("値の派生（kind: customization）は based_on と overrides.yaml が要る")
    if kind in KINDS and (d / "index.html").exists() and m.get("screens"):
        errs.append(f"{kind} は画面（screens）を持てない")
    if "based_on" in m and kind not in KINDS:
        errs.append("based_on（派生）は kind: skin か customization で書く")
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
            if f.suffix.lower() not in ALLOWED_EXT:
                errs.append(f"置けない種類のファイル: {f.relative_to(d)}")
            if f.stat().st_size > MAX_FILE:
                errs.append(f"大きすぎるファイル（512KB まで）: {f.relative_to(d)}")
    aid = m.get("author_id")
    if is_official(m) and (aid not in (OFFICIAL_ID, None, "") or m.get("author") != OFFICIAL_NAME):   # author_id の無い古い公式は読む
        errs.append(f"公式の名義は author: {OFFICIAL_NAME} と author_id: {OFFICIAL_ID} の両方を書く（公式でなければ自分の名前と開発者 ID にする）")
    if aid not in (None, "") and not (isinstance(aid, str) and DEV_ID_RE.match(aid) and (DEVELOPERS / f"{aid}.json").is_file()):
        errs.append(f"author_id（{aid}）の developers/{aid}.json が無い")
    for sk in (d / "skills").glob("*/SKILL.md") if (d / "skills").is_dir() else []:
        if not sk.read_text(encoding="utf-8").startswith("---"):
            errs.append(f"{sk.relative_to(d)} に先頭の --- （name・description）が無い")
    return errs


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
    CI が OFFICIAL_OK（PR の作者が OWNER・MEMBER か）と BASE_SHA（PR の元）を渡す。手元で走らせるときは何もしない"""
    import os
    base = os.environ.get("BASE_SHA", "")
    if os.environ.get("OFFICIAL_OK", "true") == "true" or not base:
        return []
    errs = []
    changed = [x for x in _git("diff", "--name-only", base, "HEAD", "--", "packs", "developers").splitlines() if x]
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


def validate() -> int:
    bad = 0
    gate = official_gate()
    print(("✕ " if gate else "✓ ") + "公式の名義")
    for e in gate:
        print("    " + e)
    bad += bool(gate)
    for f in developer_files():
        errs = check_developer(f)
        print(("✕ " if errs else "✓ ") + "developers/" + f.name)
        for e in errs:
            print("    " + e)
        bad += bool(errs)
    for d in sorted(p for p in PACKS.iterdir() if p.is_dir()):
        errs = check(d)
        print(("✕ " if errs else "✓ ") + d.name)
        for e in errs:
            print("    " + e)
        bad += bool(errs)
    return 1 if bad else 0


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
            "source": f"{REPO}/packs/{d.name}", "ref": ref, "sha256": tree_hash(d),
            **({"kind": m["kind"]} if m.get("kind") in KINDS else {}),
            **({"based_on": based_on(m)} if m.get("based_on") else {}),
            "sharing": sharing(m), "history": history(d),
        })
    devs = [json.loads(f.read_text(encoding="utf-8")) for f in developer_files() if not check_developer(f)]
    if devs:
        out["developers"] = [{k: d[k] for k in ("id", "name", "icon", "bio", "links") if d.get(k)} for d in devs]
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
        (ROOT / "catalog.json").write_text(json.dumps(build(ref), ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print("catalog.json を作りました")
        return 0
    if argv[:1] == ["sign"] and "--key" in argv:
        return sign(Path(argv[argv.index("--key") + 1]).expanduser())
    if argv[:1] == ["verify"]:
        ok = verify_sig()
        print("署名は今の catalog.json に合っています" if ok else "署名が catalog.json に合いません（sign で作り直してください）")
        return 0 if ok else 1
    print(__doc__)
    return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
