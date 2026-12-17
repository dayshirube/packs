"use strict";

const GSI_TILES = "https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png";
const GSI_CREDIT = "https://maps.gsi.go.jp/development/ichiran.html";

function validVenuePosition(position) {
  return Number.isFinite(position?.lat) && Math.abs(position.lat) <= 85 &&
    Number.isFinite(position.lng) && Math.abs(position.lng) <= 180;
}

function renderVenueMap(element, points, onSelect, status) {
  const map = L.map(element, {
    attributionControl: false,
    scrollWheelZoom: false,
    maxZoom: 18,
    minZoom: 5
  });
  const pending = new WeakMap();
  const layer = new (L.TileLayer.extend({
    createTile(coords, done) {
      // The pack allows images from its own folder or data URLs. Fetch only
      // the fixed public tile endpoint, then give Leaflet a local image.
      const img = document.createElement("img");
      img.alt = "";
      const controller = new AbortController();
      pending.set(img, controller);
      const showImage = blob => new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
      fetch(this.getTileUrl(coords), {
        credentials: "omit", referrerPolicy: "no-referrer", signal: controller.signal
      }).then(response => {
        if (!response.ok || !response.headers.get("Content-Type")?.startsWith("image/png"))
          throw Error("地図タイルを取得できませんでした");
        return response.blob();
      }).then(showImage).then(url => {
        if (controller.signal.aborted) return;
        img.onload = () => done(null, img);
        img.onerror = () => done(Error("地図タイルを表示できませんでした"), img);
        img.src = url;
      }).catch(error => {
        if (!controller.signal.aborted) done(error, img);
      });
      return img;
    }
  }))(GSI_TILES, { maxZoom: 18, minZoom: 5 });

  let anyTile = false;
  layer.on("tileunload", ({tile}) => pending.get(tile)?.abort());
  layer.on("tileload", () => {
    anyTile = true;
    status.hidden = true;
  });
  layer.on("load", () => { status.hidden = anyTile; });
  layer.addTo(map);
  for (const point of points) {
    const marker = L.marker([point.lat, point.lng], {
      icon: L.divIcon({
        className: point.index == null ? "venue-pin landmark" : "venue-pin",
        html: String(point.index == null ? "◆" : point.index + 1),
        iconSize: [28, 28],
        iconAnchor: [14, 14]
      }),
      title: point.name
    }).addTo(map);
    marker.bindTooltip(DSUI.esc(point.name), { direction: "top", offset: [0, -14] });
    if (point.index != null) marker.on("click", () => onSelect(point.index));
  }
  map.fitBounds(points.map(point => [point.lat, point.lng]), { padding: [28, 28], maxZoom: 17 });
  L.control.scale({ imperial: false }).addTo(map);
  const observer = new ResizeObserver(() => map.invalidateSize());
  observer.observe(element);

  return () => {
    observer.disconnect();
    map.remove();
  };
}
