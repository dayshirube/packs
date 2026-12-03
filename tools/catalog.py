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
ICON_LIMIT = {64: 32768, 128: 65536}   # アイコンの大きさごとの data URL の上限（本体の tools/developer_profile.py と同じ）


def tree_hash(d: Path) -> str:
    """パックのフォルダの中身のハッシュ（相対パスの順に、パスと中身をつなぐ）。本体も同じ方法で確かめる"""
    h = hashlib.sha256()
    for f in sorted(p for p in d.rglob("*") if p.is_file() and ".git" not in p.parts and p.name != ".DS_Store"):
        rel = f.relative_to(d).as_posix()
        h.update(rel.encode("utf-8") + b"\0" + f.read_bytes() + b"\0")
    return h.hexdigest()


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
    screens = m.get("screens") or []
    if not screens:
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


def validate() -> int:
    bad = 0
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
