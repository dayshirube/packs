"""DayShirube の公式の置き場: パックの検査と、一覧（catalog.json）の作成。

  python3 tools/catalog.py validate              packs/*/ を検査する（PR ごとに CI が走らせる）
  python3 tools/catalog.py build [--ref <commit>] catalog.json を作り直す（main に入ったら CI が走らせる）

決まりは DayShirube 本体の tools/packs.py（本体の外のパック）と同じ:
  - server.py・scripts・styles は使えない（サーバーのコードは動かさず、画面は screens の枠の中だけ）
  - permissions は tasks・network だけ。network の宛先は https
  - harness.yaml は never・protect だけ（コマンドを走らせるものは書かない）
一覧の各パックには、取り込んだコミット（ref）と中身のハッシュ（sha256）を書く。本体はこれで改ざんを見分ける。
"""
from __future__ import annotations

import hashlib
import json
import re
import sys
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent
PACKS = ROOT / "packs"
REPO = "dayshirube/packs"
ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,40}$")
NAME_RE = re.compile(r"^[a-z0-9_-]{1,40}$")
URL_RE = re.compile(r"^https://[a-z0-9.-]+(:\d+)?$")
PERMISSIONS = {"tasks", "network"}
CORE_ROUTES = {"chat", "today", "claude", "toolbox", "toolbox-rules", "settings", "start", "packs"}
OFFICIAL_IDS = {"basics", "documents", "engineer", "learning", "pc"}   # 本体に入っているパック（同じ id は使えない）
ALLOWED_EXT = {".html", ".js", ".css", ".json", ".svg", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".woff2", ".md", ".yaml"}
MAX_FILE = 512 * 1024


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
    for sk in (d / "skills").glob("*/SKILL.md") if (d / "skills").is_dir() else []:
        if not sk.read_text(encoding="utf-8").startswith("---"):
            errs.append(f"{sk.relative_to(d)} に先頭の --- （name・description）が無い")
    return errs


def validate() -> int:
    bad = 0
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
            "author": str(m.get("author") or ""), "permissions": [str(x) for x in m.get("permissions") or []],
            "source": f"{REPO}/packs/{d.name}", "ref": ref, "sha256": tree_hash(d),
        })
    return out


def main(argv: list[str]) -> int:
    if argv[:1] == ["validate"]:
        return validate()
    if argv[:1] == ["build"]:
        ref = argv[argv.index("--ref") + 1] if "--ref" in argv else ""
        (ROOT / "catalog.json").write_text(json.dumps(build(ref), ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print("catalog.json を作りました")
        return 0
    print(__doc__)
    return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
