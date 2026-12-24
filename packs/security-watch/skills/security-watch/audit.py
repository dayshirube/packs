#!/usr/bin/env python3
"""Checks repositories and this computer, and keeps the results for the "まとめ点検" tab of the Security Check pack.

  audit.py repo <folder>...      a local Git repository (dependencies, secrets, workflows, configuration, GitHub settings)
  audit.py machine               this computer (updates, firewall, disk encryption, open ports, Node.js)
  audit.py record <file.json>    findings the AI confirmed by reading code or testing (references/review.md)
  audit.py report                every saved finding in order of priority
  audit.py targets               Git repositories under the folders given, or under the parent of the workspace

Checks only read. A check that could not run is saved as "failed" or "skipped", never as "no findings".
"""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import os
import re
import subprocess
import sys
from pathlib import Path

LEVELS = ["早めに", "近いうちに", "余裕のあるとき", "参考"]
KINDS = {"repo": "リポジトリ", "machine": "この PC", "site": "サイト・API", "review": "AI の確認"}
STATUSES = {"ok", "found", "skipped", "failed"}
MAX_FINDINGS = 200
MAX_BYTES = 240 * 1024   # the pack store takes 256 KB for one record


def home() -> Path:
    for candidate in (os.environ.get("BRIDGE_HOME"), Path.cwd()):
        if candidate and (Path(candidate) / "data").is_dir():
            return Path(candidate).resolve()
    saved = Path.home() / ".config/bridge/home"
    if saved.is_file():
        return Path(saved.read_text(encoding="utf-8").strip())
    raise SystemExit("ワークスペースが見つかりません。BRIDGE_HOME を指定してください。")


def group(name: str) -> Path:
    return home() / "data/pack-store/security-watch" / f"group-{name}"


def read_json(path: Path, default=None):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return default


def write_json(path: Path, value) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(value, ensure_ascii=False, indent=1), encoding="utf-8")
    os.chmod(temporary, 0o600)
    temporary.replace(path)


def record_key(kind: str, identity: str) -> str:
    return f"{kind}-{hashlib.sha256(identity.encode()).hexdigest()[:16]}"


def short(path: Path | str) -> str:
    text, base = str(path), str(Path.home())
    return "~" + text[len(base):] if text == base or text.startswith(base + os.sep) else text


class Audit:
    """Findings and the coverage of one target."""

    def __init__(self, kind: str, name: str, place: str):
        self.kind, self.name, self.place = kind, name, place
        self.findings: list[dict] = []
        self.checks: list[dict] = []

    def check(self, name: str, status: str, note: str = "") -> None:
        assert status in STATUSES
        self.checks.append({"name": name, "status": status, "note": note[:300]})

    def find(self, check: str, ident: str, level: int, title: str, why: str, action: str, *, where: str = "", ref: str = "",
             url: str = "", proof: str = "") -> None:
        key = hashlib.sha256(f"{self.kind}|{self.place}|{check}|{ident}".encode()).hexdigest()[:20]
        if any(f["key"] == key for f in self.findings):
            return
        self.findings.append({"key": key, "check": check, "level": level, "title": title[:200], "why": why[:500], "action": action[:500],
                              "where": where[:300], "ref": ref[:120], "url": url if url.startswith("https://") else "", "proof": proof[:600]})

    def done(self, name: str, note: str = "") -> None:
        """Close a check that ran to the end."""
        self.check(name, "found" if any(f["check"] == name for f in self.findings) else "ok", note)

    def save(self) -> dict:
        self.findings.sort(key=lambda f: (f["level"], f["title"]))
        path = group("audits") / (record_key(self.kind, self.place) + ".json")
        before = read_json(path, {}) or {}
        # A finding is gone only when the check that reported it ran again.
        ran = {c["name"] for c in self.checks if c["status"] in ("ok", "found")}
        now = {f["key"] for f in self.findings}
        gone = [f["title"] for f in before.get("findings", []) if f["key"] not in now and f["check"] in ran]
        cut = max(0, len(self.findings) - MAX_FINDINGS)
        if cut:
            self.check("保存の上限", "failed", f"優先順で {MAX_FINDINGS} 件まで保存し、{cut} 件を省きました")
        at = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
        kept = self.findings[:MAX_FINDINGS]
        value = {"schema": 1, "kind": self.kind, "name": self.name, "place": self.place, "at": at, "findings": kept, "checks": self.checks, "gone": gone[:30],
                 "index": {"kind": self.kind, "name": self.name, "at": at, "counts": [sum(f["level"] == n for f in kept) for n in range(4)],
                           "unchecked": sum(c["status"] in ("skipped", "failed") for c in self.checks)}}
        if len(json.dumps(value, ensure_ascii=False, indent=1).encode()) > MAX_BYTES:
            raise SystemExit("結果が大きすぎて保存できません。対象のフォルダを分けてください。")
        write_json(path, value)
        return value


def run(args: list[str], *, cwd: Path | None = None, timeout: int = 60) -> subprocess.CompletedProcess:
    """Never raises for a missing tool or a timeout: the return code tells (127, 124)."""
    try:
        return subprocess.run(args, cwd=cwd, capture_output=True, text=True, errors="replace", timeout=timeout, stdin=subprocess.DEVNULL)
    except FileNotFoundError:
        return subprocess.CompletedProcess(args, 127, "", "not installed")
    except subprocess.TimeoutExpired:
        return subprocess.CompletedProcess(args, 124, "", "timeout")
    except OSError as error:
        return subprocess.CompletedProcess(args, 126, "", str(error))


def active_marks() -> dict:
    """Findings the owner settled on the screen. One with a past date counts as open again."""
    today = dt.date.today().isoformat()
    return {k: v for k, v in (read_json(group("audit-marks") / "all.json", {}) or {}).items() if not v.get("until") or v["until"] >= today}


def show(value: dict, marks: dict | None = None) -> None:
    marks = active_marks() if marks is None else marks
    print(f"\n## {value['name']}（{KINDS.get(value['kind'], value['kind'])}）{value['at']}")
    for f in value["findings"]:
        if f["key"] not in marks:
            print(f"- [{LEVELS[f['level']]}] {f['title']}" + (f"（{f['where']}）" if f["where"] else "") + f"\n    理由: {f['why']}\n    次: {f['action']}")
    if not value["findings"]:
        print("- 実行できた点検の範囲では、指摘はありません")
    for c in value["checks"]:
        if c["status"] in ("skipped", "failed"):
            print(f"- 未確認: {c['name']}（{c['note']}）")
    if value.get("gone"):
        print("- 前回から消えた指摘: " + "、".join(value["gone"]))


def report() -> None:
    records = [r for p in sorted(group("audits").glob("*.json")) if (r := read_json(p)) and r.get("schema") == 1]
    if not records:
        print("まだ点検の記録はありません。")
        return
    marks = active_marks()
    rows = sorted(((f["level"], r["name"], f) for r in records for f in r["findings"] if f["key"] not in marks), key=lambda x: (x[0], x[1], x[2]["title"]))
    print("| 優先 | 対象 | 指摘 | 次の一手 |\n|---|---|---|---|")
    cell = lambda s: str(s).replace("|", "\\|").replace("\n", " ")  # noqa: E731
    for level, name, f in rows:
        print(f"| {LEVELS[level]} | {cell(name)} | {cell(f['title'])} | {cell(f['action'])} |")
    print("\n未確認の範囲:")
    for r in records:
        rest = [f"{c['name']}（{c['note']}）" for c in r["checks"] if c["status"] in ("skipped", "failed")]
        print(f"- {r['name']} {r['at']}: " + ("、".join(rest) or "なし"))
    if marks:
        print(f"\n本人が画面で判断を済ませた指摘 {len(marks)} 件は省いています。")


def record(path: Path) -> dict:
    """Save findings the AI confirmed. Each one needs the evidence, so a guess is not recorded."""
    data = read_json(path)
    if not isinstance(data, dict) or not str(data.get("name", "")).strip() or not isinstance(data.get("findings"), list) or not isinstance(data.get("checks"), list):
        raise SystemExit("name・findings・checks のある JSON を渡してください（references/review.md）。")
    if not data["checks"]:
        raise SystemExit("確かめた範囲を checks に1つ以上書いてください。")
    audit = Audit("review", str(data["name"])[:120], str(data.get("place") or data["name"])[:300])
    for c in data["checks"]:
        if c.get("status") not in STATUSES or not c.get("name"):
            raise SystemExit("checks の name と status（ok・found・skipped・failed）を確かめてください。")
        audit.check(str(c["name"])[:80], c["status"], str(c.get("note") or ""))
    names = {c["name"] for c in audit.checks}
    for n, f in enumerate(data["findings"], 1):
        missing = [k for k in ("check", "title", "why", "action", "proof") if not str(f.get(k) or "").strip()]
        if missing or f.get("level") not in range(4) or f["check"] not in names:
            raise SystemExit(f"{n}件目の指摘: " + ("足りない項目 " + "・".join(missing) if missing else "level（0〜3）か check の名前が合いません"))
        audit.find(f["check"], f"{f['title']}|{f.get('where', '')}", f["level"], f["title"], f["why"], f["action"],
                   where=str(f.get("where") or ""), ref=str(f.get("ref") or ""), url=str(f.get("url") or ""), proof=f["proof"])
    return audit.save()


def targets(folders: list[str]) -> None:
    for root in [Path(f).expanduser() for f in folders] or [home().parent]:
        found = [root] if (root / ".git").exists() else []
        for depth in ("*", "*/*"):
            found += [p.parent for p in root.glob(depth + "/.git")]
        for p in sorted(set(found)):
            remote = run(["git", "-C", str(p), "remote", "get-url", "origin"], timeout=10).stdout.strip()
            slug = re.search(r"github\.com[:/]([^/\s]+/[^/\s]+?)(?:\.git)?$", remote)
            print(f"{short(p)}\t{slug[1] if slug else 'GitHub なし'}")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="command", required=True)
    p = sub.add_parser("repo")
    p.add_argument("folders", nargs="+")
    p.add_argument("--no-github", action="store_true", help="do not ask GitHub")
    sub.add_parser("machine")
    sub.add_parser("record").add_argument("file", type=Path)
    sub.add_parser("report")
    sub.add_parser("targets").add_argument("folders", nargs="*")
    args = parser.parse_args()
    if args.command == "repo":
        import audit_repo
        for folder in args.folders:
            show(audit_repo.audit(Path(folder).expanduser(), github=not args.no_github).save())
    elif args.command == "machine":
        import audit_machine
        show(audit_machine.audit().save())
    elif args.command == "record":
        show(record(args.file))
    elif args.command == "targets":
        targets(args.folders)
    else:
        report()
    return 0


if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    sys.modules["audit"] = sys.modules["__main__"]   # the other files import this one by name
    sys.exit(main())
