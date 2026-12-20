(async () => {
  const results = document.getElementById("results");
  const eventsElement = document.getElementById("events");
  const search = document.getElementById("search");
  const { esc } = DSUI;
  const photoData = new Map();
  let disposeMap;

  const providers = [
    { name: "Google マップ", url: query => "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(query) },
    { name: "ホットペッパー", domain: "hotpepper.jp" },
    { name: "食べログ", domain: "tabelog.com" },
    { name: "ぐるなび", domain: "r.gnavi.co.jp" }
  ];
  const axes = [
    ["税込／人", candidate => Number.isFinite(candidate.priceYen) ? DSUI.yen(candidate.priceYen) : null],
    ["コース", candidate => candidate.course],
    ["飲み放題", candidate => candidate.drinks],
    ["アクセス", candidate => candidate.access || candidate.note],
    ["空席", candidate => candidate.availability],
    ["食材対応", candidate => candidate.foodCheck]
  ];

  async function act(action) {
    try {
      await action();
    } catch (error) {
      DSUI.toast(error.message || "操作できませんでした。", { kind: "err" });
    }
  }

  function button(label, attrs = "") {
    return `<button type="button" class="ds-btn sm" ${attrs}>${esc(label)}</button>`;
  }

  function reference(label, url) {
    if (typeof url !== "string" || !/^https:\/\//i.test(url)) return "";
    return button(label, `data-reference="${esc(url)}"`);
  }

  function providerLinks(area) {
    const query = area + " 居酒屋 飲み放題";
    return providers.map(({name, url, domain}) => reference(name,
      url ? url(query) : "https://www.google.com/search?q=" + encodeURIComponent(`site:${domain} ${query}`)
    )).join("");
  }

  function detailRows(candidate) {
    return axes.map(([label, get]) => `<dt>${label}</dt><dd>${esc(get(candidate) || "未確認")}</dd>`).join("");
  }

  const photoList = candidate => (Array.isArray(candidate.photos) ? candidate.photos : [])
    .filter(photo => /^[a-z0-9_-]{1,40}$/.test(photo?.photo));

  // Images are kept as records so that pack updates never remove them.
  async function loadPhotos(candidate) {
    const missing = photoList(candidate).map(photo => photo.photo).filter(key => !photoData.has(key));
    await Promise.all(missing.map(async key => {
      const saved = await DayShirube.call("store.get", { group: "photos", key }).catch(() => null);
      const src = saved?.data;
      photoData.set(key, typeof src === "string" && /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(src) ? src : "");
    }));
    return missing.length > 0;
  }

  function photos(candidate) {
    const blocks = photoList(candidate)
      .filter(photo => photoData.get(photo.photo) &&
        /^https:\/\/[^\s()"<>&]+$/i.test(photo.sourceUrl) &&
        /^https:\/\/[^\s()"<>&]+$/i.test(photo.licenseUrl) && photo.author && photo.license)
      .map(photo => ({
        type: "image", src: photoData.get(photo.photo), alt: photo.caption,
        caption: `${photo.caption} [写真の出典](${photo.sourceUrl})`,
        credit: { author: photo.author, license: photo.license, source: photo.licenseUrl }
      }));
    if (!blocks.length && !candidate.galleryUrl) return "";
    return `<section class="venue-gallery">
      <h4>写真</h4>
      ${blocks.length ? `<div class="venue-photos">${PackBlocks.render(blocks, { base: "" })}</div>` : ""}
      <div class="ds-bar">${reference("公式の店内・料理写真", candidate.galleryUrl)}</div>
    </section>`;
  }

  async function searchDraft() {
    const criteria = await DSUI.dialog({
      title: "店探しの条件",
      ok: "検索の下書きを作る",
      fields: [
        {name: "area", label: "駅・エリア", placeholder: "横浜駅周辺", required: true, maxlength: 120},
        {name: "date", label: "日付", type: "date", required: true},
        {name: "time", label: "開始時刻の候補", placeholder: "18:00 または 18:30", maxlength: 60},
        {name: "people", label: "人数", placeholder: "6名（最大7名）", required: true, maxlength: 60},
        {name: "budget", label: "予算（1人あたり）", type: "number", min: 1, max: 1000000, step: 1},
        {name: "drinks", label: "飲み放題付き", type: "check", value: true},
        {name: "notes", label: "用途・料理・避ける食材", type: "textarea", maxlength: 400}
      ]
    });
    if (!criteria) return;
    await DSUI.chat(
      `飲み会の店探しパックで探してください。店舗公式・Google マップ・ホットペッパー・食べログ・ぐるなびで照合できる情報を使って、2〜3件を比較してください。\n日付：${criteria.date}\n開始時刻：${criteria.time.trim() || "未指定"}\nエリア：${criteria.area.trim()}\n人数：${criteria.people.trim()}\n予算：${criteria.budget ? DSUI.yen(criteria.budget) : "未指定"}\n飲み放題：${criteria.drinks ? "必須" : "条件なし"}\n希望：${criteria.notes.trim() || "なし"}`,
      { title: "飲み会の店探し" }
    );
  }
  search.onclick = () => act(searchDraft);

  function compare(candidates) {
    return `<div class="comparison ds-card">
      <div class="compare-scroll" tabindex="0" role="region" aria-label="候補の比較表">
        <table class="ds-table">
          <thead><tr><th scope="col">比較項目</th>${candidates.map((candidate, index) =>
            `<th scope="col">${esc(candidate.name)}${index === 0 ? '<span class="preferred">第一候補</span>' : ""}</th>`
          ).join("")}</tr></thead>
          <tbody>
            ${axes.map(([label, get]) => `<tr><th scope="row">${label}</th>${candidates.map(candidate =>
              `<td>${esc(get(candidate) || "未確認")}</td>`
            ).join("")}</tr>`).join("")}
            <tr><th scope="row">詳細</th>${candidates.map((_, index) =>
              `<td>${button("プランを見る", `data-detail="${index}"`)}</td>`
            ).join("")}</tr>
          </tbody>
        </table>
      </div>
    </div>`;
  }

  function plan(candidate) {
    const menu = Array.isArray(candidate.menu) ? candidate.menu : [];
    return `<article class="ds-card plan-detail">
      <h3 class="ds-h">${esc(candidate.course || candidate.name)}</h3>
      ${photos(candidate)}
      <dl class="details">${detailRows(candidate)}
        ${candidate.address ? `<dt>住所</dt><dd>${esc(candidate.address)}</dd>` : ""}
        ${candidate.bookingTerms ? `<dt>予約条件</dt><dd>${esc(candidate.bookingTerms)}</dd>` : ""}
      </dl>
      <h4>料理の内訳</h4>
      ${menu.length ? `<ul class="course-menu">${menu.map(item => `<li>${esc(item)}</li>`).join("")}</ul>`
        : '<p class="ds-muted">コースの料理内訳は未確認です。</p>'}
      ${candidate.note ? `<p>${esc(candidate.note)}</p>` : ""}
      <div class="ds-bar">
        ${reference("コースの出典", candidate.sourceUrl)}
        ${reference("別サイトの掲載", candidate.secondaryUrl)}
        ${reference("店舗地図", candidate.mapUrl)}
        ${reference("空席・予約", candidate.bookingUrl)}
      </div>
    </article>`;
  }

  function mapView(event, candidates, points) {
    const mapPath = event.mapPath;
    const landmarks = points.filter(point => point.index == null).map(point => point.name);
    const canOpenMap = typeof mapPath === "string" &&
      /^(?:\/(?!\/)|[a-z]:[\\/]).*[\\/]data[\\/]docs[\\/]dinner-planner[\\/][\w-]+\.md$/i.test(mapPath);
    return `<div class="ds-card map-panel">
      ${points.length ? `<div class="venue-map" id="venue-map" aria-label="候補と周辺の地図"></div>
        <p id="map-status" class="ds-muted map-status" role="status" hidden>背景地図を読み込めませんでした。候補のピンと店舗地図のリンクは使えます。</p>
        <div class="map-meta">
          <span class="ds-muted">店のピンを押すとプラン詳細を表示${landmarks.length ? ` ／ ◆ ${esc(landmarks.join("・"))}` : ""}</span>
          ${reference("出典：国土地理院", GSI_CREDIT)}
        </div>`
        : canOpenMap ? button("候補地図を開く", `data-reference="${esc(mapPath)}"`)
        : '<p class="ds-muted">候補の位置情報はまだありません。</p>'}
      <ul>${candidates.map((candidate, index) => `<li>
        <div><strong>${validVenuePosition(candidate.location) ? `${index + 1}. ` : ""}${esc(candidate.name)}</strong><p>${esc(candidate.address || candidate.access || "")}</p></div>
        <div class="ds-bar">${reference("店舗地図", candidate.mapUrl)}${button("プランを見る", `data-detail="${index}"`)}</div>
      </li>`).join("")}</ul>
    </div>`;
  }

  function render(event) {
    disposeMap?.();
    disposeMap = undefined;
    const candidates = Array.isArray(event.candidates) ? event.candidates : [];
    results.innerHTML = `<section class="ds-card conditions">
      <h2 class="ds-h">${esc(event.title)}</h2>
      <p>${esc(event.conditions)}</p>
      <div class="ds-bar">${button("空席・条件を確認し直す", 'id="recheck"')}</div>
    </section>
    ${candidates.length ? '<div id="views" aria-label="候補の表示"></div><section id="pane" role="tabpanel"></section>'
      : DSUI.empty({ title: "候補はまだありません" })}
    ${event.area ? `<details class="ds-card search-sources"><summary>検索サイトで追加の候補を見る</summary>
      <div class="ds-bar">${providerLinks(event.area)}</div>
    </details>` : ""}`;
    results.querySelector("#recheck").onclick = () => act(() => DSUI.chat(
      `飲み会の店探しパックの ${JSON.stringify(event.id)} を再確認してください。保存済みの日時・人数と条件で、公式・予約サイト・地図の情報を照合し、空席・コース詳細・食材対応を更新してください。`,
      { title: "候補を再確認" }
    ));
    if (!candidates.length) return;

    const pane = results.querySelector("#pane");
    let selected = 0;
    const views = DSUI.tabs(results.querySelector("#views"), {
      items: [
        { value: "compare", label: "比較", count: candidates.length },
        { value: "map", label: "地図" },
        { value: "plans", label: "プラン詳細" }
      ],
      onChange: show
    });

    function show(view) {
      disposeMap?.();
      disposeMap = undefined;
      const tab = results.querySelector("#views [aria-selected=true]");
      tab.id = "view-" + view;
      tab.setAttribute("aria-controls", pane.id);
      pane.setAttribute("aria-labelledby", tab.id);
      if (view === "compare") {
        pane.innerHTML = compare(candidates);
        return;
      }
      if (view === "map") {
        const points = candidates.flatMap((candidate, index) => validVenuePosition(candidate.location)
          ? [{ ...candidate.location, name: candidate.name, index }] : []);
        const landmarks = Array.isArray(event.landmarks) ? event.landmarks : [];
        for (const landmark of landmarks) {
          if (landmark.name && validVenuePosition(landmark)) points.push({ lat: landmark.lat, lng: landmark.lng, name: landmark.name });
        }
        pane.innerHTML = mapView(event, candidates, points);
        if (points.length) {
          disposeMap = renderVenueMap(pane.querySelector("#venue-map"), points, openPlan, pane.querySelector("#map-status"));
        }
        return;
      }
      pane.innerHTML = '<div class="ds-bar" id="choose-plan"></div><div id="plan-detail"></div>';
      const detail = pane.querySelector("#plan-detail");
      const showPlan = index => {
        selected = index;
        detail.innerHTML = plan(candidates[index]);
        loadPhotos(candidates[index]).then(added => {
          if (added && selected === index && detail.isConnected) detail.innerHTML = plan(candidates[index]);
        });
      };
      DSUI.pick(pane.querySelector("#choose-plan"), {
        cap: "お店",
        items: candidates.map((candidate, index) => ({ value: index, name: candidate.name })),
        value: selected,
        onChange: showPlan
      });
      showPlan(selected);
    }

    function openPlan(index) {
      selected = index;
      views.set("plans");
      show("plans");
      results.querySelector("#view-plans").focus();
    }

    pane.onclick = event => {
      const target = event.target.closest("[data-detail]");
      if (target) openPlan(Number(target.dataset.detail));
    };
    show("compare");
  }

  results.addEventListener("click", event => {
    const target = event.target.closest("[data-reference], .venue-photos [data-ref]");
    const url = target?.dataset.reference || target?.dataset.ref;
    if (!url) return;
    event.preventDefault();
    act(() => DSUI.openDoc(url));
  });

  results.innerHTML = DSUI.loading?.("cards") ?? "候補を読み込み中";
  try {
    await DSUI.theme();
    const saved = await DayShirube.call("store.get");
    const events = Array.isArray(saved?.events) ? saved.events : [];
    if (!events.length) {
      results.innerHTML = DSUI.empty({
        title: "店探しを始める",
        body: "日時・場所・人数・予算を伝えると、候補を見比べられます。"
      });
      return;
    }
    const sorted = [...events].sort((a, b) => String(b.date).localeCompare(String(a.date)));
    DSUI.pick(eventsElement, {
      items: sorted.map(event => ({ value: event.id, name: event.title, note: event.date })),
      value: sorted[0].id,
      onChange: id => render(sorted.find(event => event.id === id) || sorted[0])
    });
    render(sorted[0]);
  } catch {
    results.innerHTML = DSUI.empty({
      title: "候補を読み込めませんでした",
      body: "画面を開き直してもう一度お試しください。"
    });
  }
})();
