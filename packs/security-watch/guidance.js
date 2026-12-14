"use strict";
const SecurityGuidance = (() => {
  const levels = ["Critical", "High", "Medium", "Low", "None", "未評価"];
  function number(value) {
    if (value == null || String(value).trim() === "" || !/^(?:10(?:\.0)?|[0-9](?:\.[0-9])?)$/.test(String(value))) return null;
    return Number(value);
  }
  function vectorScore(vector) {
    if (typeof vector !== "string" || vector.length > 360) return null;
    try {
      let score, version;
      if (vector.startsWith("CVSS:4.0/")) { version = "v4.0"; score = new SecurityCVSS.cvss40(vector).Score(); }
      else if (vector.startsWith("CVSS:3.1/")) { version = "v3.1"; score = new SecurityCVSS.cvss31(vector).BaseScore(); }
      else if (vector.startsWith("CVSS:3.0/")) { version = "v3.0"; score = new SecurityCVSS.cvss30(vector).BaseScore(); }
      else if (vector.startsWith("AV:")) { version = "v2.0"; score = new SecurityCVSS.cvss20(vector).BaseScore(); }
      else return null;
      return number(score) === null ? null : { value: score, version };
    } catch { return null; }
  }
  function fromNumber(value, version) {
    if (version === "v2.0") return value >= 7 ? "High" : value >= 4 ? "Medium" : "Low";
    return value >= 9 ? "Critical" : value >= 7 ? "High" : value >= 4 ? "Medium" : value > 0 ? "Low" : "None";
  }
  function severity(f) {
    const entered = number(f.cvss);
    const cvss = entered !== null ? { value: entered, version: f.cvssVersion || "" } : f.publishedScore || vectorScore(f.severity);
    if (cvss && number(cvss.value) !== null) return { level: fromNumber(cvss.value, cvss.version), basis: "CVSS " + cvss.version + " · " + Number(cvss.value).toFixed(1) + (entered !== null ? "（記録値）" : "") };
    const numeric = number(f.severity);
    if (numeric !== null) return { level: fromNumber(numeric), basis: "検査元の深刻度 " + numeric };
    const raw = String(f.severity || "").trim().toUpperCase().replace(/^MODERATE$/, "MEDIUM");
    const level = levels.slice(0, 5).find(l => l.toUpperCase() === raw);
    return { level: level || "未評価", basis: level ? (f.kind === "ローカルコード" ? "コード点検ルールの目安" : "告知・検査元の区分") : "深刻度の根拠が未登録" };
  }
  // 分類名から対処を提案する。対象環境への該当性は対応記録で判断する。
  const topics = [
    { ids: [295, 297], terms: /certificate verification|certificate validation|証明書.*検証/,
      flow: ["外部サービスへ接続する", "接続先の証明書を検証しない", "別の相手にデータを渡すおそれ"],
      title: "通信相手の身元を確認できない", effect: "通信先の証明書を検証できないと、意図した相手に接続していることを保証できません。",
      check: "該当する接続設定が本番でも使われるか確認する", action: "証明書とホスト名の検証を有効にし、正しい認証局を設定する", verify: "正規の接続が成功し、信頼できない証明書が拒否される試験記録を残す" },
    { ids: [502], terms: /deserializ|デシリアライ|安全でない復元/i,
      flow: ["外部のデータを読み込む", "許可するデータ型を制限しない", "想定していない処理が動くおそれ"],
      title: "読み込んだデータが処理の動作を変え得る", effect: "信頼できないデータをオブジェクトへ復元すると、想定外の処理や状態変更につながる可能性があります。",
      check: "復元するデータの出所と形式を確認する", action: "必要な型だけを許す安全な読み込み処理に切り替える", verify: "許可した形式だけを受け付けることを通常の回帰試験で確認する" },
    { ids: [79, 80], terms: /cross.site scripting|\bXSS\b|クロスサイトスクリプティング/i,
      flow: ["利用者の入力を表示する", "ページの一部として解釈される", "閲覧者の画面や操作に影響"],
      title: "表示するデータがページの命令として扱われ得る", effect: "画面に表示する値の扱いによって、利用者のブラウザで意図しない内容や操作が生じる可能性があります。",
      check: "利用者が変更できる値を表示する画面を確認する", action: "文字列表示とHTML表示を分け、出力先に合ったエスケープやサニタイズを適用する", verify: "修正後の表示試験と配備版を記録する" },
    { ids: [89], terms: /SQL injection|SQLインジェクション/i,
      flow: ["入力を含む問い合わせを作る", "入力が命令の構造を変える", "予定外のデータを読み書きするおそれ"],
      title: "入力がデータベースへの命令に混ざり得る", effect: "入力値と問い合わせの構造が混在すると、想定外のデータの参照や変更につながる可能性があります。",
      check: "該当する問い合わせが利用者の入力を受けるか確認する", action: "値の受け渡しをパラメーター化し、データベースの権限を見直す", verify: "通常の入力処理と権限境界の試験結果を残す" },
    { ids: [22, 23, 36], terms: /path traversal|directory traversal|パストラバーサル/i,
      flow: ["外部からファイル名を受け取る", "許可したフォルダの外を参照する", "別のファイルにアクセスするおそれ"],
      title: "扱えるファイルの範囲が広がり得る", effect: "ファイル名や保存先の制限が不十分だと、予定した場所の外のデータが読み書きされるおそれがあります。",
      check: "外部からファイル名を受ける処理と許可する場所を確認する", action: "許可する基準ディレクトリを固定し、正規化した保存先を検査する", verify: "許可した場所の境界を検証した記録を残す" },
    { ids: [287, 306, 862, 863, 285, 639], terms: /authorization bypass|authentication bypass|missing authorization|access control|認可不備|認証回避/i,
      flow: ["保護された操作を受け付ける", "本人や役割の照合が抜ける", "他人のデータや管理機能に影響"],
      title: "権限のない操作を許す可能性がある", effect: "本人の確認や権限判定に抜けがあると、他の利用者のデータや管理操作に影響するおそれがあります。",
      check: "該当機能を使える利用者・役割と公開範囲を確認する", action: "サーバー側で対象と操作ごとに権限を照合する", verify: "異なる役割・テナントの境界を回帰試験で確かめる" },
    { ids: [400, 407, 770, 1333], terms: /denial.of.service|\bReDoS\b|resource exhaustion|サービス拒否/i,
      flow: ["処理に負荷のかかる入力が届く", "1件の処理が時間やメモリを使い続ける", "ほかの利用者の応答も遅れる"],
      title: "一つの処理でサービス全体が遅くなるおそれがあります", effect: "一部の入力に時間・メモリが集中すると、ほかの利用者の処理が順番待ちになり、応答できなくなることがあります。",
      check: "該当処理が外部入力を受けるか、量や時間に上限があるか確認する", action: "修正版を適用し、入力サイズ・処理時間・同時実行の上限を見直す", verify: "想定負荷での応答時間とエラー率を確認する" },
    { ids: [1321], terms: /prototype pollution/i,
      flow: ["外部の設定を取り込む", "共通して使う初期値が変わる", "別の機能の動作に影響"],
      title: "共通の初期設定が意図せず変わり得る", effect: "データの統合方法によって、ほかのオブジェクトが参照する値やアプリの挙動に影響する可能性があります。",
      check: "外部のデータを設定に取り込む箇所で対象部品を使うか確認する", action: "対象部品を更新し、設定として受け付ける項目を限定する", verify: "別の設定や利用者に変更が波及しないことを確認する" },
    { ids: [200, 209, 215, 532], terms: /sensitive information|information disclosure|debug mode|情報漏えい/i,
      flow: ["内部情報を含む処理が動く", "応答やログにその情報が残る", "想定外の相手が閲覧するおそれ"],
      title: "利用者に見せる範囲を超えて情報が露出し得る", effect: "応答・デバッグ表示・ログに、内部の設定や利用者に関する情報が混ざるおそれがあります。",
      check: "本番の表示とログの出力先・閲覧権限を確認する", action: "本番用の表示・ログ設定に切り替え、機密項目を除外する", verify: "通常時とエラー時に公開される項目を確認する" },
    { ids: [614, 1004], terms: /cookie.*(secure|httponly)/i,
      flow: ["認証用Cookieを発行する", "必要な保護属性が欠ける", "セッション情報が漏れるおそれ"],
      title: "セッション情報を守るCookie設定が弱い", effect: "認証に使うCookieの保護属性が欠けると、意図しない通信やスクリプトから参照されるおそれがあります。",
      check: "対象Cookieが認証に使われ、本番にも同じ設定が適用されるか確認する", action: "用途に応じてSecure・HttpOnly属性を有効にする", verify: "本番相当環境の応答でCookieの属性を確認する" },
    { ids: [78, 94], terms: /command injection|code injection|remote code execution/i,
      flow: ["外部からデータを受け取る", "データが命令として解釈される", "サービスの権限で処理が動くおそれ"],
      title: "入力が意図しない処理の実行につながり得る", effect: "外部から受け取るデータと実行する命令の境界が崩れると、サービスの権限で想定外の処理が行われる可能性があります。",
      check: "告知の対象機能と、その機能が受け取るデータの出所を確認する", action: "ベンダーの対処を適用し、処理に与える権限を限定する", verify: "修正済みの配備版と、該当機能の回帰試験を記録する" },
    { ids: [522], terms: /credentials? (?:leak|disclos)|leak(?:ed|s)? credentials?/i,
      flow: ["認証情報を読み込む", "保存先や受け渡し先の保護が不十分", "意図しない相手が使えるおそれ"],
      title: "認証情報が意図しない相手に渡るおそれがあります", effect: "利用者やサービスが接続のために預けた情報を、別の相手が入手する可能性があります。",
      check: "対象機能が読み込む認証情報と、その受け渡し先を確認する", action: "公式の修正を適用し、該当する認証情報の利用記録を確認する", verify: "更新後に、許可した相手にだけ認証情報が渡ることを確認する" },
    { ids: [377, 378, 379], terms: /insecure temp(?:orary)? file|temporary file reuse/i,
      flow: ["作業用のファイルを作る", "他の処理と場所や権限が重なる", "途中のデータを読み書きされるおそれ"],
      title: "一時ファイルを別の処理から触れられるおそれがあります", effect: "一時的に置いたファイルの作り方や権限によって、同じ端末の別の利用者や処理がアクセスできる場合があります。",
      check: "該当機能で一時ファイルを使うか、その場所を他の利用者と共有するか確認する", action: "修正版を適用し、一時ファイルの権限と作成場所を見直す", verify: "別の利用者から作業用ファイルにアクセスできないことを確認する" },
  ];
  function explain(f, asset) {
    const cwes = Array.isArray(f.cwes) ? f.cwes : [];
    const tagged = topics.find(t => t.ids.some(id => cwes.includes("CWE-" + id)));
    const topic = tagged || topics.find(t => t.terms.test(f.title || ""));
    const component = [f.component, f.version].filter(Boolean).join(" ") || asset.name;
    const fixes = (f.fixCandidates?.length ? f.fixCandidates : [f.fix]).filter(Boolean);
    const fixText = fixes.length ? "修正版候補 " + fixes.join("、") + " が利用中の系列に合うか公式告知で確かめる。" : "";
    const local = f.kind === "ローカルコード";
    return {
      component, heading: topic?.title || (f.kind === "依存部品" ? "利用版に対応する脆弱性の告知があります" : "記録された指摘の影響を確認します"),
      basis: tagged ? "分類 " + cwes.join("・") : topic ? "告知の題名による分類" : "取得した情報",
      effect: topic?.effect || (f.kind === "依存部品" ? component + " が告知 " + f.ref + " の対象として検出されました。具体的な影響の種類は、一次出典で確認が必要です。" : "指摘は「" + f.title + "」です。該当条件と、その条件で影響を受けるデータ・業務を確認してください。"),
      flow: topic?.flow || null,
      check: topic?.check || "一次出典の該当条件を、利用版・有効な機能と照合する",
      action: fixText ? fixText + (topic?.action || "適用できる版を検証環境で確かめる") : (topic?.action || f.action || "告知元の修正版や緩和策を確認し、担当者と適用を決める"),
      verify: topic?.verify || "配備後の版と再検査の記録を元の指摘に添える",
      location: local ? f.location : "",
    };
  }
  return { levels, vectorScore, severity, explain };
})();
