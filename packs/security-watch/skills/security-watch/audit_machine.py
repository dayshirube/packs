"""Checks of this computer. Reads settings only."""
from __future__ import annotations

import json
import platform
import re
import urllib.request

from audit import Audit, run

SERVICES = {22: "リモートログイン（SSH）", 445: "ファイル共有（SMB）", 548: "ファイル共有（AFP）", 3283: "リモート管理", 5900: "画面共有",
            3306: "MySQL", 5432: "PostgreSQL", 6379: "Redis", 27017: "MongoDB", 9200: "Elasticsearch", 2375: "Docker の操作口"}
DATA = {3306, 5432, 6379, 27017, 9200, 2375}


def numbers(text: str) -> tuple:
    return tuple(int(x) for x in re.findall(r"\d+", text))


def updates(a: Audit) -> None:
    name = "OS の更新"
    have = run(["sw_vers", "-productVersion"]).stdout.strip()
    result = run(["softwareupdate", "--list"], timeout=60)
    text = result.stdout + result.stderr
    offered = re.findall(r"Title: macOS[^,]*, Version: ([\d.]+)", text)
    if not have or result.returncode or (not offered and "No new software available" not in text and "Title:" not in text):
        return a.check(name, "failed", "更新の一覧を読めません（制限の外での実行が必要なことがあります）")
    same = [v for v in offered if numbers(v)[0] == numbers(have)[0] and numbers(v) > numbers(have)]
    if same:
        newest = max(same, key=numbers)
        a.find(name, "macos", 0, f"macOS を {newest} に更新できます", f"今は {have} です。同じ系列の更新には、安全のための修正が入ります。", "システム設定の「ソフトウェアアップデート」で更新します（再起動あり）",
               url="https://support.apple.com/en-us/100100")
    a.done(name, f"macOS {have}")


def switches(a: Audit) -> None:
    rows = [
        ("ファイアウォール", ["/usr/libexec/ApplicationFirewall/socketfilterfw", "--getglobalstate"], r"enabled|State = [12]", r"disabled|State = 0", 0,
         "ほかの機器からの接続を、アプリごとに止められません。", "システム設定の「ネットワーク」→「ファイアウォール」でオンにします"),
        ("ディスクの暗号化（FileVault）", ["fdesetup", "status"], r"FileVault is On", r"FileVault is Off", 0,
         "紛失や盗難のときに、中身を読まれるおそれがあります。", "システム設定の「プライバシーとセキュリティ」→「FileVault」でオンにします"),
        ("システムの保護（SIP）", ["csrutil", "status"], r"status: enabled", r"status: disabled", 0, "OS の大事な部分を書き換えられる状態です。", "復旧モードで有効に戻します"),
        ("アプリの確認（Gatekeeper）", ["spctl", "--status"], r"assessments enabled", r"assessments disabled", 1, "確認されていないアプリが、警告なしに開きます。", "システム設定の「プライバシーとセキュリティ」で有効に戻します"),
    ]
    for name, command, good, bad, level, why, action in rows:
        result = run(command, timeout=20)
        text = result.stdout + result.stderr
        if re.search(bad, text):
            a.find(name, "off", level, f"{name}がオフです", why, action)
        elif not re.search(good, text):
            a.check(name, "failed", "状態を読めません（制限の外での実行が必要なことがあります）")
            continue
        a.done(name)


def ports(a: Audit) -> None:
    name = "外からの接続"
    result = run(["netstat", "-an", "-p", "tcp"] if platform.system() == "Darwin" else ["ss", "-ltn"], timeout=20)
    if result.returncode:
        return a.check(name, "failed", "待ち受けの一覧を読めません")
    found = set()
    for line in result.stdout.splitlines():
        if "LISTEN" in line:
            match = re.search(r"(?:\*|0\.0\.0\.0|\[?::\]?)[.:](\d+)\s", line)
            if match:
                found.add(int(match[1]))
    for port in sorted(found & SERVICES.keys()):
        a.find(name, str(port), 0 if port in DATA else 1, f"{SERVICES[port]}が外からの接続を待っています", f"同じネットワークの機器から、ポート {port} に届く状態です。",
               "使っていなければ止めます。使うなら、この PC の中だけに絞ります", where=f"ポート {port}")
    a.done(name, f"待ち受け {len(found)} 個")


def node(a: Audit) -> None:
    name = "Node.js の更新"
    result = run(["node", "--version"], timeout=15)
    have = result.stdout.strip().lstrip("v")
    if result.returncode or not have:
        return a.check(name, "ok", "入っていません")
    try:
        with urllib.request.urlopen("https://nodejs.org/dist/index.json", timeout=25) as response:
            releases = json.load(response)
    except (OSError, ValueError):
        return a.check(name, "failed", "公式の一覧を取得できません")
    line = [r for r in releases if numbers(r["version"])[0] == numbers(have)[0] and numbers(r["version"]) > numbers(have)]
    fixes = [r for r in line if r.get("security")]
    if fixes:
        latest = max(line, key=lambda r: numbers(r["version"]))
        a.find(name, "node", 1, f"Node.js を {latest['version'].lstrip('v')} に更新できます", f"今は {have} です。安全のための修正を含む版が {len(fixes)} 回出ています。", "入れたときと同じ方法で更新します",
               url="https://nodejs.org/en/blog/vulnerability")
    a.done(name, have)


def audit() -> Audit:
    system = platform.system()
    a = Audit("machine", "この Mac" if system == "Darwin" else "この PC", "this-computer")
    if system == "Darwin":
        updates(a)
        switches(a)
    else:
        a.check("OS の更新と保護", "skipped", "自動の点検は Mac だけに対応しています。OS の設定画面で確かめてください")
    if system == "Windows":
        a.check("外からの接続", "skipped", "Windows は未対応です")
    else:
        ports(a)
    node(a)
    return a
