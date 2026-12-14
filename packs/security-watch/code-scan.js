"use strict";
const SecurityCodeScan = (() => {
  const rules = {
    jsPeer: ["JS-TLS-PEER", "TLSの接続設定で証明書検証が無効", "HIGH", "CWE-295", "https://nodejs.org/api/tls.html"],
    jsEnv: ["JS-TLS-ENV", "プロセス全体でTLS証明書検証が無効", "HIGH", "CWE-295", "https://nodejs.org/api/cli.html#node_tls_reject_unauthorizedvalue"],
    pyHttp: ["PY-HTTP-TLS", "HTTPクライアントで証明書検証が無効", "HIGH", "CWE-295", "https://requests.readthedocs.io/en/latest/user/advanced/#ssl-cert-verification"],
    pyContext: ["PY-SSL-CONTEXT", "検証を省略するTLSコンテキストを使用", "HIGH", "CWE-295", "https://docs.python.org/3/library/ssl.html"],
    pyYaml: ["PY-YAML-LOAD", "YAMLを制限なしでオブジェクトに復元", "HIGH", "CWE-502", "https://pyyaml.org/wiki/PyYAMLDocumentation"],
    pyDebug: ["PY-FLASK-DEBUG", "Flaskの起動時にデバッグ表示が有効", "MEDIUM", "CWE-215", "https://flask.palletsprojects.com/en/stable/debugging/"],
  };
  // 文字列とコメントの中身をコードとして読まない。判定に要るリテラルのみ短い値を保持する。
  function tokens(source, python) {
    const pattern = python
      ? /#[^\n]*|"""[\s\S]*?(?:"""|$)|'''[\s\S]*?(?:'''|$)|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|[A-Za-z_$][\w$]*|\d+|\s+|./g
      : /\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|`(?:\\[\s\S]|[^`\\])*`|[A-Za-z_$][\w$]*|\d+|\s+|./g;
    const out = [];
    let line = 1;
    for (const match of source.matchAll(pattern)) {
      const raw = match[0], start = line;
      line += raw.split("\n").length - 1;
      if (/^\s/.test(raw) || (python ? raw[0] === "#" : raw.startsWith("//") || raw.startsWith("/*"))) continue;
      const str = /^["'`]/.test(raw);
      const value = str ? (/^["'](?:0|NODE_TLS_REJECT_UNAUTHORIZED|rejectUnauthorized)["']$/.test(raw) ? raw.slice(1, -1) : "") : raw;
      out.push({ value, str, line: start });
    }
    return out;
  }
  function inspect(source, path) {
    const py = /\.py$/i.test(path), t = tokens(source, py), findings = [];
    const at = i => t[i]?.value, word = (i, s) => !t[i]?.str && at(i) === s;
    const dotted = (i, obj, prop) => word(i, obj) && word(i + 1, ".") && word(i + 2, prop);
    function argument(pos, name, expected) {
      let depth = 1;
      for (let j = pos + 1; j < t.length && j <= pos + 600; j++) {
        const v = at(j);
        if (depth === 1 && word(j, name) && word(j + 1, "=") && word(j + 2, expected) && [",", ")"].includes(at(j + 3))) return true;
        if (["(", "{", "["].includes(v)) depth++;
        if ([")", "}", "]"].includes(v) && --depth === 0) break;
      }
      return false;
    }
    const flask = py && t.some((_, i) => (word(i, "import") || word(i, "from")) && word(i + 1, "flask"));
    const clients = new Set(["requests", "httpx"]);
    if (py) t.forEach((_, i) => { if (word(i, "import") && clients.has(at(i + 1)) && word(i + 2, "as") && !t[i + 3]?.str) clients.add(at(i + 3)); });
    const seen = new Set();
    function hit(rule, i) {
      const [ref, title, severity, cwe, url] = rules[rule], line = t[i].line;
      const key = SecurityReview.key("local", path, line, ref);
      if (seen.has(key)) return;
      seen.add(key);
      findings.push({ key, ref, title, kind: "ローカルコード", component: py ? "Python" : "JavaScript / TypeScript", location: path + "#" + line, severity, cwes: [cwe], url });
    }
    for (let i = 0; i < t.length; i++) {
      if (py) {
        if (clients.has(at(i)) && word(i + 1, ".") && ["get", "post", "delete", "patch", "put", "head", "options", "request", "Client", "AsyncClient"].includes(at(i + 2)) && word(i + 3, "(") && argument(i + 3, "verify", "False")) hit("pyHttp", i);
        if ((dotted(i, "ssl", "_create_unverified_context") && word(i + 3, "(")) ||
            (word(i, "verify_mode") && word(i + 1, "=") && dotted(i + 2, "ssl", "CERT_NONE"))) hit("pyContext", i);
        if (word(i, "yaml") && word(i + 1, ".") && ["unsafe_load", "unsafe_load_all"].includes(at(i + 2)) && word(i + 3, "(")) hit("pyYaml", i);
        if (flask && ["app", "application"].includes(at(i)) && word(i + 1, ".") && word(i + 2, "run") && word(i + 3, "(") && argument(i + 3, "debug", "True")) hit("pyDebug", i);
      } else {
        if (at(i) === "rejectUnauthorized" && (word(i + 1, ":") || (word(i - 1, ".") && word(i + 1, "="))) && word(i + 2, "false") && [undefined, ",", "}", ";", ")"].includes(at(i + 3))) hit("jsPeer", i);
        if (dotted(i, "process", "env")) {
          const dot = word(i + 3, ".") && word(i + 4, "NODE_TLS_REJECT_UNAUTHORIZED");
          const bracket = word(i + 3, "[") && t[i + 4]?.str && at(i + 4) === "NODE_TLS_REJECT_UNAUTHORIZED" && word(i + 5, "]");
          const p = i + (dot ? 5 : 6);
          const end = t[p + 2];
          if ((dot || bracket) && word(p, "=") && t[p + 1]?.str && at(p + 1) === "0" &&
              (!end || [";", ",", "}", ")"].includes(end.value) || (end.line > t[p + 1].line && /^[A-Za-z_$]/.test(end.value)))) hit("jsEnv", i);
        }
      }
    }
    return findings;
  }
  async function scan(files) {
    const now = new Date().toISOString(), observations = [], notes = [];
    let checked = 0, excluded = 0, limited = 0, failed = 0, used = 0;
    for (const file of files) {
      const path = file.webkitRelativePath || file.name, parts = path.split("/");
      if (!/\.(?:[cm]?[jt]sx?|py)$/i.test(path) || /(?:\.min\.js|\.d\.ts)$/i.test(path) ||
          parts.some(p => p.startsWith(".") || ["node_modules", "vendor", "venv", "__pycache__", "dist", "build", "coverage"].includes(p))) { excluded++; continue; }
      if (checked >= 400 || file.size > 512 * 1024 || used + file.size > 12 * 1024 * 1024 || observations.length >= 120) { limited++; continue; }
      try {
        const rows = inspect(await file.text(), path), room = 120 - observations.length;
        observations.push(...rows.slice(0, room));
        if (rows.length > room) notes.push("指摘の表示上限に達しました。対象を分けて再検査してください。");
        checked++; used += file.size;
      } catch { failed++; }
    }
    if (limited) notes.push("件数・サイズの上限で未検査 " + limited + "ファイル");
    if (failed) notes.push("読み込み失敗 " + failed + "ファイル");
    if (!checked) notes.push("検査できたファイルはありません。");
    return { at: now, observed: now, source: "ローカルコード点検", scope: "検査 " + checked + " ／ 対象外 " + excluded + "ファイル", observations, notes };
  }
  function ruleInfo(ref) {
    const rule = Object.values(rules).find(row => row[0] === ref);
    return rule && { title: rule[1], cwe: rule[3], url: rule[4] };
  }
  return { scan, ruleInfo };
})();
