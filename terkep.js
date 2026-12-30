'use strict';
// Élő térkép: határ, célpont, saját helyzet. Az app és a megosztott oldal (terulet.html) is ezt használja.
const Terkep = (() => {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const ok = g => typeof g === 'string' && /^[\w-]{12,8000}$/.test(g) && decode(g).length > 2;
  // Határ: 5 tizedesre kerekített pontok különbségei, linkben is használható betűkkel
  function decode(g) {
    const out = []; let i = 0, y = 0, x = 0;
    const next = () => { let v = 0, s = 0, c; do { c = A.indexOf(g[i++]); if (c < 0) throw 0; v |= (c & 31) << s; s += 5; } while (c & 32); return v & 1 ? ~(v >> 1) : v >> 1; };
    try { while (i < g.length) { y += next(); x += next(); if (Math.abs(y) > 9e6 || Math.abs(x) > 18e6) return []; out.push([y / 1e5, x / 1e5]); } } catch { return []; }
    return out;
  }
  // Előjeles távolság méterben: negatív, ha a határon belül van
  function away(ring, [lat, lng]) {
    const kx = Math.cos(lat * Math.PI / 180) * 111320, p = ring.map(q => [(q[1] - lng) * kx, (q[0] - lat) * 111320]); let d = Infinity, inn = false;
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      const [ax, ay] = p[j], [bx, by] = p[i], dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
      d = Math.min(d, Math.hypot(ax + t * dx, ay + t * dy)); if (ay > 0 !== by > 0 && 0 < (bx - ax) * -ay / (by - ay) + ax) inn = !inn;
    }
    return inn ? -d : d;
  }
  const dist = m => m < 950 ? `${Math.max(10, Math.round(m / 10) * 10)} m` : `${(m / 1000).toFixed(1).replace('.', ',')} km`;
  const say = (d, acc) => Math.abs(d) <= Math.min(acc, 60) ? ['near', 'A határ közelében vagy'] : d < 0 ? ['in', 'A területen belül vagy'] : ['out', `A területen kívül vagy, kb. ${dist(d)} a határig`];
  function mount(el, {g, dest, still, status}) {
    const ring = decode(g), map = L.map(el, {zoomSnap: .25, attributionControl: false, zoomControl: !still, ...(still && {dragging: false, touchZoom: false, scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false, keyboard: false})});
    L.control.attribution({prefix: false}).addTo(map);
    const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {maxZoom: 19, attribution: still ? '© OpenStreetMap' : '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap közreműködők</a>'}).addTo(map);
    const poly = L.polygon(ring, {color: '#1238c9', weight: 4, fillColor: '#2f7df0', fillOpacity: .14, interactive: false}).addTo(map), fit = () => map.fitBounds(poly.getBounds(), {padding: [18, 18]}); fit();
    if (dest && !still) L.circleMarker(dest, {radius: 9, color: '#fff', weight: 3, fillColor: '#a81246', fillOpacity: 1}).addTo(map).bindTooltip('Ide vezet az Odavezetés', {direction: 'top', offset: [0, -8]});
    let watch = null, dot, halo, here = null, follow = false, bad = false; map.on('dragstart', () => follow = false);
    tiles.on('tileerror', () => { if (!bad && !navigator.onLine) { bad = true; status?.('net', 'Nincs internet: az utcák nem látszanak, a határ és a helyzeted igen.'); } });
    function stop() { if (watch !== null) navigator.geolocation.clearWatch(watch); watch = null; }
    function locate() {
      if (here) { follow = true; map.setView(here, Math.max(map.getZoom(), 16)); return; }
      if (watch !== null) return; if (!navigator.geolocation) return status?.('err', 'Ez a böngésző nem tud helyet meghatározni.');
      status?.('wait', 'Helymeghatározás…');
      watch = navigator.geolocation.watchPosition(p => {
        const c = p.coords, first = !here; here = [c.latitude, c.longitude];
        if (!dot) { halo = L.circle(here, {radius: c.accuracy, stroke: false, fillColor: '#0b7bff', fillOpacity: .16, interactive: false}).addTo(map); dot = L.circleMarker(here, {radius: 9, color: '#fff', weight: 3, fillColor: '#0b7bff', fillOpacity: 1, interactive: false}).addTo(map); }
        else { dot.setLatLng(here); halo.setLatLng(here).setRadius(c.accuracy); }
        const d = away(ring, here); status?.(...say(d, c.accuracy), Math.round(c.accuracy));
        if (first && d < 20000) map.fitBounds(poly.getBounds().extend(here), {padding: [30, 30]}); else if (follow) map.panTo(here);
      }, e => { if (here && e.code !== 1) return; stop(); status?.('err', e.code === 1 ? 'Nincs engedély a helyzetedhez. A böngésző webhelybeállításaiban engedélyezheted.' : 'Nem találom a helyzeted. Kapcsold be a helymeghatározást, és próbáld újra.'); }, {enableHighAccuracy: true, maximumAge: 5000, timeout: 30000});
    }
    const ro = new ResizeObserver(() => { map.invalidateSize({pan: false}); if (!here) fit(); }); ro.observe(el);
    return {locate, fit: () => { follow = false; fit(); }, remove() { stop(); ro.disconnect(); map.remove(); }};
  }
  const nav = l => l.startsWith('https://') ? l : 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(l.replace(/\s/g, ''));
  const granted = async () => { try { return (await navigator.permissions.query({name: 'geolocation'})).state === 'granted'; } catch { return false; } };
  const part = encodeURIComponent;
  // A link vége mindig a település neve, mert a csevegők a záró - és _ jelet levágnák
  const link = a => new URL('terulet.html', location.href.split('#')[0]).href + `#${a.g}/${part(a.dest || '')}/${part(a.id)}/${part(a.town)}`;
  function parse(h) { try { const [g, d, id, town] = h.replace(/^#/, '').split('/').map(decodeURIComponent); if (!ok(g) || !id || !town) return null; const m = d.match(/^(-?\d+\.?\d*), ?(-?\d+\.?\d*)$/), safe = m || /^https:\/\/(maps\.app\.goo\.gl|goo\.gl|(www\.|maps\.)?google\.[a-z.]{2,6})\//.test(d); return {g, id: id.slice(0, 20), town: town.slice(0, 60), dest: safe ? d : '', at: m ? [+m[1], +m[2]] : null}; } catch { return null; } }
  return {ok, decode, away, say, mount, nav, granted, link, parse};
})();
