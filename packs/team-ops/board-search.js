"use strict";

function commonsText(html) {
  const template = document.createElement("template");
  template.innerHTML = html || "";
  return template.content.textContent.replace(/\s+/g, " ").trim().slice(0, 300);
}

async function searchBoardImages(query, signal) {
  const params = new URLSearchParams({action:"query", generator:"search", gsrnamespace:"6",
    gsrsearch:query + " filetype:bitmap", gsrlimit:"6", prop:"imageinfo", iiprop:"url|mime|extmetadata",
    iiextmetadatafilter:"Artist|LicenseShortName|LicenseUrl|Attribution", iiurlwidth:"500", format:"json", origin:"*"});
  const response = await fetch("https://commons.wikimedia.org/w/api.php?" + params, {signal, credentials:"omit"});
  if (!response.ok) throw Error("検索できませんでした。少し待ってもう一度お試しください。");
  const data = await response.json();
  if (data.error) throw Error("画像の検索に失敗しました。");
  return Object.values(data.query?.pages || {}).sort((a,b) => a.index - b.index).flatMap(page => {
    const info = page.imageinfo?.[0], meta = info?.extmetadata;
    if (!meta || !/^https:\/\/(?:upload|thumb)\.wikimedia\.org\//.test(info.thumburl) ||
        !/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/.test(info.descriptionurl) || !meta.LicenseShortName?.value) return [];
    const credit = {title:page.title.replace(/^File:/, ""), author:commonsText(meta.Attribution?.value || meta.Artist?.value),
      license:commonsText(meta.LicenseShortName.value), source:info.descriptionurl, licenseUrl:meta.LicenseUrl?.value || ""};
    return [{url:info.thumburl, credit}];
  });
}

function setupBoardSearch(box, onPick) {
  const input = box.querySelector("[data-image-query]"), run = box.querySelector("[data-image-search]");
  const results = box.querySelector(".image-results"), status = box.querySelector("[data-search-status]");
  let active;
  async function search() {
    const query = input.value.trim(); if (!query) { input.focus(); return; }
    active?.abort();
    const controller = new AbortController(); active = controller;
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]);
    results.replaceChildren(); status.textContent = "Wikimedia Commons で検索中…";
    try {
      const hits = await searchBoardImages(query, signal);
      const previews = await Promise.allSettled(hits.map(async hit => {
        const response = await fetch(hit.url, {signal, credentials:"omit"});
        if (!response.ok) throw Error();
        const blob = await response.blob();
        return {src:await shrinkBoardImage(blob), credit:hit.credit};
      }));
      if (signal.aborted || active !== controller) return;
      for (const result of previews) {
        if (result.status !== "fulfilled") continue;
        const {src, credit} = result.value, button = document.createElement("button");
        button.type = "button"; button.className = "image-result";
        button.innerHTML = `<img src="${esc(src)}" alt=""><span>${esc(credit.title)}</span><small>${esc(credit.license)}</small>`;
        button.onclick = () => { onPick(src, credit); status.textContent = "選んだ画像に出典を付けました。"; };
        results.append(button);
      }
      status.textContent = results.childElementCount ? "使いたい画像を選んでください。" :
        hits.length ? "画像を取得できませんでした。もう一度検索してください。" : "該当する画像がありません。別の言葉で検索してください。";
    } catch {
      if (active === controller) status.textContent = "検索できませんでした。接続を確認して、もう一度お試しください。";
    } finally {
      if (active === controller && signal.aborted && !controller.signal.aborted) status.textContent = "検索がタイムアウトしました。もう一度お試しください。";
    }
  }
  run.onclick = search;
  input.onkeydown = e => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); search(); } };
  box.closest("dialog").addEventListener("close", () => { active?.abort(); active = null; }, {once:true});
}

