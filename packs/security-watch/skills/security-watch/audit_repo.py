"""Checks of one local Git repository. Reads only; nothing in the repository is run or changed."""
from __future__ import annotations

import json
import re
import shutil
import tomllib
import urllib.error
import urllib.request
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import quote

from audit import Audit, run, short

OSV = "https://api.osv.dev/v1/"
KEV = "https://raw.githubusercontent.com/cisagov/kev-data/develop/known_exploited_vulnerabilities.json"
RANK = {"CRITICAL": 4, "HIGH": 3, "MODERATE": 2, "MEDIUM": 2, "LOW": 1}
WORDS = {4: "緊急", 3: "高", 2: "中", 1: "低", 0: "不明"}
MAX_ADVISORIES = 400
SKIP = re.compile(r"(^|/)(node_modules|vendor|third_party|archive|\.worktrees|fixtures?|testdata)/")


def fetch(url: str, body=None, timeout: int = 25):
    request = urllib.request.Request(url, json.dumps(body).encode() if body is not None else None, {"Content-Type": "application/json", "User-Agent": "security-audit"})
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return json.load(response)


# ---------- dependencies ----------
def npm_lock(text: str) -> tuple[set, int]:
    """Public npm packages of a package-lock.json as (ecosystem, name, version, dev only), and how many came from elsewhere."""
    found, other = set(), 0
    for path, row in (json.loads(text).get("packages") or {}).items():
        if not path or row.get("link") or not row.get("version"):
            continue
        name = row.get("name") or path.rsplit("node_modules/", 1)[-1]
        if str(row.get("resolved", "")).startswith("https://registry.npmjs.org/"):
            found.add(("npm", name, row["version"], bool(row.get("dev") or row.get("devOptional"))))
        else:
            other += 1
    return found, other


def pnpm_lock(text: str) -> tuple[set, int]:
    body = text.split("\npackages:\n", 1)[-1].split("\nsnapshots:\n", 1)[0]
    rows = re.findall(r"^  '?/?((?:@[\w.-]+/)?[\w.-]+)@(\d[\w.+-]*)[^:\n]*'?:\n((?:    .*\n)*)", body, re.M)
    public = {("npm", n, v, "dev: true" in rest) for n, v, rest in rows if "tarball:" not in rest}
    return public, len(rows) - len(public)


def requirements(text: str) -> tuple[set, int]:
    if re.search(r"^\s*--?(index-url|extra-index-url|i)\b", text, re.M):
        return set(), len(re.findall(r"==", text))   # a private index: names must not leave this computer
    rows = re.findall(r"^\s*([A-Za-z0-9][\w.-]*)(?:\[[^\]]*\])?\s*==\s*([\w.!+-]+)", text, re.M)
    loose = [line for line in text.splitlines() if re.match(r"\s*[A-Za-z0-9]", line) and "==" not in line]
    return {("PyPI", n, v, False) for n, v in rows}, len(loose)


def toml_lock(text: str, ecosystem: str) -> tuple[set, int]:
    found, other = set(), 0
    for row in tomllib.loads(text).get("package", []):
        source = row.get("source")
        where = source if isinstance(source, str) else json.dumps(source or {})
        public = ("crates.io-index" in where or "index.crates.io" in where) if ecosystem == "crates.io" else (source is None or "pypi.org" in where)
        if public and row.get("version"):
            found.add((ecosystem, row["name"], row["version"], False))
        else:
            other += 1
    return found, other


LOCKS = {"package-lock.json": npm_lock, "npm-shrinkwrap.json": npm_lock, "pnpm-lock.yaml": pnpm_lock,
         "uv.lock": lambda t: toml_lock(t, "PyPI"), "poetry.lock": lambda t: toml_lock(t, "PyPI"), "Cargo.lock": lambda t: toml_lock(t, "crates.io")}
NOT_READ = {"yarn.lock", "go.mod", "Gemfile.lock", "composer.lock", "Podfile.lock", "Package.resolved", "build.gradle", "build.gradle.kts", "pom.xml", "pubspec.lock"}


def advisory(record: dict, name: str, version: str) -> dict:
    severity = str((record.get("database_specific") or {}).get("severity") or "").upper()
    fixes = {e["fixed"] for a in record.get("affected", []) if (a.get("package") or {}).get("name", "").lower() == name.lower()
             for r in a.get("ranges", []) if r.get("type") != "GIT" for e in r.get("events", []) if "fixed" in e}
    number = lambda v: [int(x) for x in re.findall(r"\d+", v)[:3]]  # noqa: E731
    later = sorted((f for f in fixes if number(f) > number(version)), key=number)
    ids = [record["id"], *record.get("aliases", [])]
    return {"id": record["id"], "cve": next((i for i in ids if i.startswith("CVE-")), ""), "rank": 5 if record["id"].startswith("MAL-") else RANK.get(severity, 0),
            "fix": later[0] if later else "", "summary": record.get("summary") or record["id"]}


def dependency_level(rank: int, dev: bool, exploited: bool) -> int:
    if rank == 5 or exploited:
        return 0
    if rank == 4:
        return 1 if dev else 0
    if rank == 3:
        return 2 if dev else 1
    return 3 if rank == 1 else 2


def dependencies(a: Audit, root: Path, files: list[str]) -> None:
    name = "部品の脆弱性"
    parts, problems, private, read = defaultdict(list), [], 0, 0
    for file in files:
        base = file.rsplit("/", 1)[-1]
        parse = LOCKS.get(base) or (requirements if re.fullmatch(r"requirements[\w.-]*\.txt", base) else None)
        if parse is None:
            if base in NOT_READ:
                problems.append(f"{file} は未対応")
            continue
        try:
            rows, other = parse((root / file).read_text(encoding="utf-8"))
        except (OSError, ValueError, TypeError, AttributeError, KeyError):
            problems.append(f"{file} を読めません")
            continue
        read += 1
        private += other
        for row in rows:
            parts[row[:3]].append((file, row[3]))
    if not read:
        return a.check(name, "skipped", "、".join(problems[:5]) or "版を固定したファイルがありません")
    keys = sorted(parts)
    hits = defaultdict(list)
    try:
        for start in range(0, len(keys), 500):
            chunk = keys[start:start + 500]
            answer = fetch(OSV + "querybatch", {"queries": [{"package": {"ecosystem": e, "name": n}, "version": v} for e, n, v in chunk]})["results"]
            if len(answer) != len(chunk):
                raise ValueError("incomplete answer")
            for key, row in zip(chunk, answer):
                hits[key] += [v["id"] for v in row.get("vulns", [])]
                if row.get("next_page_token"):
                    problems.append(f"{key[1]} の告知は一部だけ")
        ids = sorted({i for row in hits.values() for i in row})
        if len(ids) > MAX_ADVISORIES:
            problems.append(f"告知 {len(ids)} 件のうち {MAX_ADVISORIES} 件だけ照会")
            ids = ids[:MAX_ADVISORIES]
        with ThreadPoolExecutor(8) as pool:
            details = dict(zip(ids, pool.map(lambda i: fetch(OSV + "vulns/" + i), ids)))
    except (OSError, ValueError, KeyError) as error:
        return a.check(name, "failed", f"OSV に照会できません（{type(error).__name__}）")
    exploited: set = set()
    if details:
        try:
            exploited = {v["cveID"] for v in fetch(KEV)["vulnerabilities"]}
        except (OSError, ValueError, KeyError):
            problems.append("悪用の実績（CISA KEV）は未照合")
    for key in keys:
        rows = [advisory(details[i], key[1], key[2]) for i in hits[key] if i in details and not details[i].get("withdrawn")]
        if not rows:
            continue
        top = max(rows, key=lambda r: (r["cve"] in exploited, r["rank"]))
        used, dev = sorted({f for f, _ in parts[key]}), all(d for _, d in parts[key])
        known = top["cve"] in exploited
        fixes = [r["fix"] for r in rows if r["fix"]]
        newest = max(fixes, key=lambda v: [int(x) for x in re.findall(r"\d+", v)[:3]]) if fixes else ""
        why = ("悪意のある部品として告知されています。" if top["rank"] == 5 else f"告知 {len(rows)} 件。最も高い深刻度は「{WORDS[top['rank']]}」です。")
        why += ("悪用が確認されています。" if known else "") + ("開発時だけ使う部品です。" if dev else "") + top["summary"]
        a.find(name, "|".join(key), dependency_level(top["rank"], dev, known), f"{key[1]} {key[2]} に脆弱性の告知があります", why,
               f"{newest} 以上に更新し、使い方に当てはまるか確かめます" if newest else "修正版の有無と、使い方に当てはまるかを確かめます",
               where="、".join(used[:3]) + (f" ほか{len(used) - 3}" if len(used) > 3 else ""), ref=top["cve"] or top["id"], url="https://osv.dev/vulnerability/" + top["id"])
    note = f"{len(keys)} 部品を照会" + (f"、公開元を確かめられない {private} 件は送っていません" if private else "") + ("、" + "、".join(problems[:4]) if problems else "")
    if problems:
        a.check(name + "（一部）", "failed", "、".join(problems[:6]))
    a.done(name, note)


# ---------- secrets ----------
def secrets(a: Audit, root: Path, files: list[str]) -> None:
    name = "秘密の値"
    risky = [f for f in files if not SKIP.search(f) and (re.search(r"(^|/)\.env(\.(local|production|prod|development|staging))?$", f)
                                                       or re.search(r"(^|/)(id_rsa|id_ed25519|[^/]+\.(p12|pfx|jks|keystore))$", f))]
    for file in risky[:20]:
        a.find(name, "file|" + file, 1, "秘密の値を入れることが多いファイルが Git に入っています", "公開や共有の範囲に、鍵やパスワードが含まれるおそれがあります。",
               "中身を確かめ、秘密の値があれば無効にしてから Git の管理から外します", where=file)
    if not shutil.which("gitleaks"):
        return a.check(name, "skipped", "gitleaks が入っていないため、履歴は調べていません")
    result = run(["gitleaks", "git", "--redact", "--no-banner", "--log-level", "error", "--report-format", "json", "--report-path", "-", "."], cwd=root, timeout=150)
    if result.returncode not in (0, 1):
        return a.check(name, "failed", "時間内に終わりませんでした" if result.returncode == 124 else "gitleaks が終わりませんでした")
    try:
        rows = json.loads(result.stdout or "[]") or []
    except ValueError:
        return a.check(name, "failed", "gitleaks の結果を読めません")
    groups = defaultdict(list)
    sample = re.compile(r"(^|/)(tests?|__tests__|fixtures?|examples?|docs?)/|(^|[/._-])(test|spec)[._-]")
    for row in rows:   # hits in tests and documents are put together by rule; the value itself is never read or kept
        groups[(row["RuleID"], "" if sample.search(row["File"]) else row["File"])].append(row)
    for (rule, file), hits in sorted(groups.items()):
        places = sorted({f"{h['File']}:{h['StartLine']}" for h in hits})
        a.find(name, f"{rule}|{file}", 1 if file else 2, f"秘密の値に見える文字が履歴にあります（{len(hits)}か所）",
               "消しても履歴に残ります。" + ("本物なら、鍵の無効化が必要です。" if file else "試験や資料のファイルなので、見本の値のこともあります。"),
               "本物か確かめ、本物なら先に無効にします。見本なら、値を指定して除外します",
               where="、".join(places[:3]) + (f" ほか{len(places) - 3}" if len(places) > 3 else ""), ref=rule)
    a.done(name, "Git の履歴全体")


# ---------- workflows ----------
def workflows(a: Audit, root: Path, files: list[str]) -> None:
    name = "自動処理（GitHub Actions）"
    rows = [f for f in files if re.fullmatch(r"\.github/workflows/[^/]+\.ya?ml", f)]
    if not rows:
        return a.check(name, "ok", "設定ファイルはありません")
    loose = defaultdict(set)
    for file in rows:
        text = (root / file).read_text(encoding="utf-8", errors="replace")
        code = "\n".join(re.sub(r"(^|\s)#.*$", "", line) for line in text.splitlines())
        for action, ref in re.findall(r"uses:\s*['\"]?([\w.-]+/[\w./-]+)@([\w./-]+)", code):
            if not re.fullmatch(r"[0-9a-f]{40}", ref) and action.split("/")[0] not in ("actions", "github"):
                loose[action].add(file)
        if "pull_request_target" in code and re.search(r"github\.event\.pull_request\.head|github\.head_ref", code):
            a.find(name, "prt|" + file, 0, "外部からの変更を、強い権限のまま動かすおそれがあります", "pull_request_target で、提案された側のコードを取り出しています。",
                   "pull_request に変えるか、提案された側のコードを動かさない形にします", where=file,
                   url="https://docs.github.com/en/actions/reference/security/secure-use")
        if re.search(r"run:[^\n]*\$\{\{\s*github\.event\.(issue|pull_request|comment|review)[\w.]*\.(title|body|ref|label)", code):
            a.find(name, "inject|" + file, 1, "外から書ける文字を、そのままコマンドに入れています", "題名や本文に書かれた命令が動くおそれがあります。",
                   "環境変数を通して渡します", where=file, url="https://docs.github.com/en/actions/reference/security/secure-use")
        if not re.search(r"^\s*permissions:", code, re.M):
            a.find(name, "perm|" + file, 3, "自動処理の権限を絞っていません", "リポジトリの既定の権限で動きます。", "permissions: に必要な権限だけを書きます", where=file)
    if loose:
        listed = sorted(loose)
        a.find(name, "pin", 2, f"外部の自動処理 {len(listed)} 個の版を固定していません", "同じ版の名前のまま中身が差し替わると、気づかずに動きます。" + "、".join(listed[:6]),
               "コミットのハッシュ（40文字）で固定します", where="、".join(sorted({f for v in loose.values() for f in v})[:4]),
               url="https://docs.github.com/en/actions/reference/security/secure-use")
    a.done(name, f"{len(rows)} ファイル")


# ---------- configuration ----------
def configuration(a: Audit, root: Path, files: list[str]) -> None:
    name = "コンテナ・クラウドの設定"
    if not any(re.search(r"(^|/)(Dockerfile[^/]*|[^/]+\.tf|docker-compose[^/]*\.ya?ml|Chart\.yaml)$", f) and not SKIP.search(f) for f in files):
        return a.check(name, "ok", "対象のファイルはありません")
    if not shutil.which("trivy"):
        return a.check(name, "skipped", "trivy が入っていません")
    result = run(["trivy", "config", "--quiet", "--severity", "HIGH,CRITICAL", "--format", "json", "--skip-dirs", "**/node_modules", "--skip-dirs", "**/.worktrees",
                  "--skip-dirs", "**/archive", "."], cwd=root, timeout=120)
    try:
        if result.returncode:
            raise ValueError
        results = json.loads(result.stdout).get("Results") or []
    except ValueError:
        return a.check(name, "failed", "時間内に終わりませんでした" if result.returncode == 124 else "trivy が終わりませんでした（通信の制限のこともあります）")
    groups = defaultdict(list)
    for row in results:
        for m in row.get("Misconfigurations") or []:
            groups[(m["ID"], m["Title"], m["Severity"], m.get("PrimaryURL", ""))].append(row["Target"])
    for (ident, title, severity, url), places in sorted(groups.items()):
        a.find(name, ident, 1 if severity == "CRITICAL" else 2, f"設定の見直し: {title}", f"設定の検査で深刻度「{WORDS[RANK[severity]]}」とされた項目です（{len(places)}か所）。ほかの守りで補えていることもあります。",
               "今の公開範囲と権限に照らして、直すか理由を残します", where="、".join(sorted(set(places))[:3]), ref=ident, url=url)
    a.done(name, "深刻度が高以上")


# ---------- GitHub ----------
def gh(path: str) -> tuple[int, object]:
    """(HTTP status, or 0 when GitHub could not be reached, body)."""
    result = run(["gh", "api", "-i", path], timeout=30)
    head = re.match(r"HTTP/\S+ (\d+)", result.stdout)
    if not head:
        return 0, "gh が入っていません" if result.returncode == 127 else "GitHub に接続できません（制限の外での実行か、gh へのログインが必要です）"
    body = re.split(r"\r?\n\r?\n", result.stdout, maxsplit=1)[-1].strip()
    try:
        return int(head[1]), json.loads(body) if body else None
    except ValueError:
        return int(head[1]), None


def freshness(a: Audit, slug: str, branch: str, root: Path) -> None:
    """The files on this computer are what gets checked, so say when GitHub has newer ones."""
    name = "手元の新しさ"
    head = run(["git", "-C", str(root), "rev-parse", "HEAD"]).stdout.strip()
    code, info = gh(f"repos/{slug}/compare/{head}...{quote(branch, safe='')}?per_page=1")
    if code != 200 or not isinstance(info, dict) or not isinstance(info.get("ahead_by"), int):
        return a.check(name, "failed", "手元のコミットが GitHub にないため、比べられません" if code == 404 else f"GitHub と比べられません（HTTP {code}）")
    if info["ahead_by"]:
        a.find(name, "behind", 2, f"手元のコピーは GitHub の {branch} より {info['ahead_by']} 件古い内容です", "この点検は手元のファイルを見ています。ここに出た指摘が、GitHub ではもう直っていることがあります。",
               "最新を取り込んでから、もう一度点検します", url=f"https://github.com/{slug}/commits/{branch}")
    a.done(name)


def github(a: Audit, slug: str, files: list[str], root: Path) -> None:
    status, repo = gh(f"repos/{slug}")
    if status != 200:
        return a.check("GitHub の設定", "failed", repo if status == 0 else f"リポジトリを読めません（HTTP {status}）")
    public, admin = repo.get("visibility") == "public", (repo.get("permissions") or {}).get("admin")
    settings = f"https://github.com/{slug}/settings/security_analysis"
    if repo.get("archived"):
        a.check("GitHub の設定", "ok", "保管済みのリポジトリ")
        return
    freshness(a, slug, repo.get("default_branch", "main"), root)
    name = "GitHub の設定"
    if admin:
        code, _ = gh(f"repos/{slug}/vulnerability-alerts")
        if code == 404:
            a.find(name, "dependabot", 1, "部品の脆弱性の知らせ（Dependabot）が無効です", "使っている部品に告知が出ても、知らせが届きません。", "リポジトリの設定で有効にします", url=settings)
        elif code != 204:
            a.check("Dependabot の設定", "failed", f"HTTP {code}")
        security = repo.get("security_and_analysis") or {}
        on = lambda key: (security.get(key) or {}).get("status") == "enabled"  # noqa: E731
        if public and not on("secret_scanning"):
            a.find(name, "secret", 1, "秘密の値の検出が無効です", "公開リポジトリに鍵が入っても、気づけません。", "リポジトリの設定で有効にします（公開なら無料）", url=settings)
        if public and not on("secret_scanning_push_protection"):
            a.find(name, "push", 1, "秘密の値を push の時点で止める設定が無効です", "公開された後に知らせが来ても、履歴に残ります。", "リポジトリの設定で有効にします（公開なら無料）", url=settings)
        scanner = any("gitleaks" in (root / f).read_text(encoding="utf-8", errors="replace") for f in files if f.startswith(".github/workflows/") and (root / f).is_file())
        if not public and not on("secret_scanning") and not scanner:
            a.find(name, "secret-private", 2, "秘密の値を自動で調べる仕組みがありません", "非公開でも、鍵が履歴に入ると共有や公開のときに漏れます。", "gitleaks を GitHub Actions で動かすか、有料の検出を使います")
        branch = repo.get("default_branch", "main")
        code, info = gh(f"repos/{slug}/branches/{branch}")
        if code == 200 and not info.get("protected"):
            a.find(name, "branch", 2 if public else 3, f"{branch} ブランチが保護されていません", "強制的な上書きや削除を止められません。" + ("" if public else "無料プランの非公開リポジトリでは使えないことがあります。"),
                   "強制 push と削除を禁止します", url=f"https://github.com/{slug}/settings/branches")
        a.done(name, "公開" if public else "非公開")
    else:
        a.check(name, "skipped", "管理者の権限がないため、設定は読めません")
    for kind, label, level in (("dependabot", "GitHub の指摘（Dependabot）", None), ("code-scanning", "GitHub の指摘（コード）", None), ("secret-scanning", "GitHub の指摘（秘密の値）", 0)):
        code, rows = gh(f"repos/{slug}/{kind}/alerts?state=open&per_page=100")
        if code != 200 or not isinstance(rows, list):
            message = str((rows or {}).get("message", "")) if isinstance(rows, dict) else str(rows or "")
            off = code in (403, 404) and re.search(r"disabled|not enabled|no analysis|must be enabled", message, re.I)
            a.check(label, "skipped" if off else "failed", "無効です" if off else message[:120] if code == 0 else f"読めません（HTTP {code}。権限の不足のこともあります）")
            continue
        counts = defaultdict(int)
        for row in rows:
            part = (row.get("security_advisory") or {}).get("severity") if kind == "dependabot" else (row.get("rule") or {}).get("security_severity_level") or (row.get("rule") or {}).get("severity")
            counts[str(part or "")] += 1
        if rows:
            worst = max((RANK.get(k.upper(), 0) for k in counts), default=0)
            a.find(label, "open", level if level is not None else {4: 0, 3: 1}.get(worst, 2), f"{label.split('（')[1][:-1]}の未対応の警告が {len(rows)}{'件以上' if len(rows) == 100 else '件'} あります",
                   "、".join(f"{k or '種類なし'} {n}件" for k, n in sorted(counts.items())) + "。", "GitHub で1件ずつ確かめ、直すか理由をつけて閉じます", url=f"https://github.com/{slug}/security")
        a.done(label)


def audit(folder: Path, *, github: bool = True) -> Audit:
    top = run(["git", "-C", str(folder), "rev-parse", "--show-toplevel"])
    if top.returncode:
        raise SystemExit(f"Git のリポジトリではありません: {folder}")
    root = Path(top.stdout.strip())
    remote = run(["git", "-C", str(root), "remote", "get-url", "origin"]).stdout.strip()
    match = re.search(r"github\.com[:/]([^/\s]+/[^/\s]+?)(?:\.git)?$", remote)
    slug = match[1] if match else ""
    a = Audit("repo", slug.split("/")[-1] if slug else root.name, short(root))
    files = [f for f in run(["git", "-C", str(root), "ls-files", "-z"]).stdout.split("\0") if f and (root / f).is_file()]
    kept = [f for f in files if not SKIP.search(f)]
    dependencies(a, root, kept)
    secrets(a, root, files)
    workflows(a, root, files)
    configuration(a, root, kept)
    if not slug:
        a.check("GitHub の設定", "skipped", "GitHub のリポジトリではありません")
    elif not github:
        a.check("GitHub の設定", "skipped", "今回は GitHub に問い合わせていません")
    else:
        globals()["github"](a, slug, files, root)
    a.check("コードの読み取り", "skipped", "自動の点検では、認証や権限の作りまでは分かりません。AI に確認を頼めます")
    return a
