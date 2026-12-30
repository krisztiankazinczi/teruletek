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
  function encode(l) {
    let s = '', y = 0, x = 0; const put = v => { v = v < 0 ? ~(v << 1) : v << 1; while (v >= 32) { s += A[32 | v & 31]; v >>= 5; } s += A[v]; };
    for (const p of l) { const a = Math.round(p[0] * 1e5), b = Math.round(p[1] * 1e5); put(a - y); put(b - x); y = a; x = b; } return s;
  }
  // Választható célpontok: [[szélesség, hosszúság, név], ...]
  const MAX = 26, clean = l => (Array.isArray(l) ? l : []).filter(p => Array.isArray(p) && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180 && typeof p[2] === 'string').slice(0, MAX).map(p => [+(+p[0]).toFixed(5), +(+p[1]).toFixed(5), p[2].replace(/[|\n]/g, ' ').trim().slice(0, 40) || 'Pont']);
  const far = (a, b) => Math.hypot((a[1] - b[1]) * Math.cos(a[0] * Math.PI / 180), a[0] - b[0]) * 111320;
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
  // Tájékozódási pontok: [fajta, szélesség, hosszúság, név], nyilvános OpenStreetMap-adat
  const GLYPH = {b: '<path d="M5 4h14v13H5zM5 11h14M8 17v3M16 17v3"/>', v: '<path d="M7 3h10v12H7zM7 9h10M9 15l-3 5M15 15l3 5M7 18h10"/>', t: '<path d="M7 4h10v6H7zM9 10 7 21M15 10l2 11M8 16h8"/>', k: '<path d="M12 3v18M6 9h12"/>', e: '<path d="M12 2v6M9.500 4.500h5M5 21V13l7-5 7 5v8z"/>', h: '<path d="M12 21s7-6.500 7-12a7 7 0 0 0-14 0c0 5.500 7 12 7 12zM12 9v.1"/>'};
  let lm = null; const landmarks = () => lm ||= fetch('tajekozodas.txt').then(r => { if (!r.ok) throw 0; return r.json(); }).catch(e => { lm = null; throw e; });
  let hz = null; const houses = () => hz ||= fetch('hazak.txt').then(r => { if (!r.ok) throw 0; return r.text(); }).then(t => decode(t.trim())).catch(e => { hz = null; throw e; });
  // Házcsoportok: legfeljebb 50 m átmérő; a sűrűn, utcaszerűen álló házak (15 vagy több, vagy 200 m-nél hosszabb sor) külön maradnak
  function clusters(l) {
    if (!l.length) return []; const la = l.reduce((s, p) => s + p[0], 0) / l.length * Math.PI / 180, m = l.map(p => [p[1] * 111320 * Math.cos(la), p[0] * 111320]), D = (i, j) => Math.hypot(m[i][0] - m[j][0], m[i][1] - m[j][1]), par = l.map((_, i) => i), top = i => { while (par[i] !== i) i = par[i]; return i; }, net = new Map(), out = [];
    for (let i = 0; i < l.length; i++) for (let j = 0; j < i; j++) if (D(i, j) <= 50) { const a = top(i), b = top(j); if (a !== b) par[a] = b; }
    l.forEach((_, i) => { const t = top(i); net.has(t) ? net.get(t).push(i) : net.set(t, [i]); });
    for (const g of net.values()) {
      const x = g.map(i => m[i][0]), y = g.map(i => m[i][1]); if (g.length >= 15 || Math.hypot(Math.max(...x) - Math.min(...x), Math.max(...y) - Math.min(...y)) > 200) { g.forEach(i => out.push([i])); continue; }
      const c = g.map(i => [i]); for (;;) { let b = null; for (let u = 0; u < c.length; u++) for (let v = 0; v < u; v++) { let d = 0; for (const i of c[u]) for (const j of c[v]) d = Math.max(d, D(i, j)); if (d <= 50 && (!b || d < b[0])) b = [d, u, v]; } if (!b) break; c[b[2]].push(...c.splice(b[1], 1)[0]); }
      out.push(...c);
    }
    return out.map(c => c.map(i => l[i]));
  }
  function mount(el, {g, dest, still, status, pts = [], list, go, edit}) {
    let auto = false, moved = false; // ha te mozgattad, átméretezéskor nem ugrik vissza
    const ring = decode(g), map = L.map(el, {zoomSnap: .25, attributionControl: false, zoomControl: !still, ...(still && {dragging: false, touchZoom: false, scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false, keyboard: false})});
    L.control.attribution({prefix: false}).addTo(map);
    const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {maxZoom: 19, attribution: still ? '© OpenStreetMap' : '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap közreműködők</a>'}).addTo(map);
    const poly = L.polygon(ring, {color: '#1238c9', weight: 4, fillColor: '#2f7df0', fillOpacity: .14, interactive: false}).addTo(map), fit = () => { auto = true; map.fitBounds(poly.getBounds(), pts.length ? {animate: false, paddingTopLeft: [34, 70], paddingBottomRight: [34, 30]} : {animate: false, padding: [18, 18]}); auto = false; }; map.on('zoomstart dragstart', () => { if (!auto) moved = true; }); fit();
    if (dest && !still && !pts.length) L.circleMarker(dest, {radius: 9, color: '#fff', weight: 3, fillColor: '#a81246', fillOpacity: 1}).addTo(map).bindTooltip('Ide vezet az Odavezetés', {direction: 'top', offset: [0, -8]});
    // Célpontok: számozott jelölők és a hozzájuk tartozó lista
    let gone = false, fold = null, shut = false, sel = 0, chosen = false, editing = false, marks = [];
    // Bárhová koppintva is lehet navigálni: a kijelölt hely a lista elejére kerül
    let free = null, pin = null, label = ''; const base = go?.getAttribute('href') || '';
    function drop(c, name) { free = c; label = name || 'Kijelölt hely'; pin?.remove(); pin = c && L.marker(c, {icon: L.divIcon({className: 'pin on', html: '<b>★</b>', iconSize: [44, 44]}), zIndexOffset: 900, alt: label}).addTo(map).on('click', () => drop(null)); paint(); }
    if (!still) map.on('click', e => { if (!editing) drop([e.latlng.lat, e.latlng.lng]); });
    function choose(i, pan) { if (free) { free = null; pin.remove(); } sel = i; chosen = true; paint(); if (pan) map.panTo(pts[i]); }
    function paint() {
      if (!pts[sel]) sel = 0; const order = pts.map((_, i) => i); if (here && !editing) order.sort((a, b) => far(here, pts[a]) - far(here, pts[b])); if (here && !chosen && order.length) sel = order[0];
      marks.forEach(m => m.remove()); marks = still ? [] : pts.map((p, i) => {
        const m = L.marker(p, {icon: L.divIcon({className: 'pin' + (i === sel && !editing && !free ? ' on' : ''), html: `<b>${i + 1}</b>`, iconSize: [44, 44]}), draggable: editing && !p.fix, zIndexOffset: i === sel ? 500 : 0, title: p[2], alt: `${i + 1}. ${p[2]}`}).addTo(map);
        m.on('click', () => editing ? !p.fix && edit.open(p) : choose(i)); m.on('dragend', () => { const q = m.getLatLng(); edit.move(p, [q.lat, q.lng]); }); return m;
      });
      if (list) {
        // Összecsukható lista: zárva csak a kiválasztott pont neve látszik, így nagyobb a térkép
        if (!fold) { fold = document.createElement('button'); fold.type = 'button'; fold.className = 'fold'; fold.onclick = () => { shut = !shut; paint(); }; list.before(fold); }
        const any = pts.length || free; fold.hidden = !any; fold.setAttribute('aria-expanded', !shut); fold.textContent = !shut ? editing ? 'Koppints arra, amelyiket módosítod' : 'Válassz pontot, vagy koppints a térképre' : free ? '★ ' + label : any ? `${sel + 1}. ${pts[sel][2]}` : '';
        list.hidden = !any || shut; const top = list.scrollTop; const row0 = []; if (free) { const b = document.createElement('button'), n = document.createElement('b'), t = document.createElement('span'), d = document.createElement('small'); b.type = 'button'; b.className = 'pt'; b.setAttribute('aria-pressed', true); n.textContent = '★'; t.textContent = label; d.textContent = 'Törlés'; b.append(n, t, d); b.onclick = () => drop(null); row0.push(b); }
        list.replaceChildren(...row0, ...order.map(i => { const b = document.createElement('button'), n = document.createElement('b'), t = document.createElement('span'), d = document.createElement('small'); b.type = 'button'; b.className = 'pt'; b.setAttribute('aria-pressed', !editing && !free && i === sel); n.textContent = i + 1; t.textContent = pts[i][2]; d.textContent = editing ? (pts[i].fix ? '' : 'Módosítás') : here ? dist(far(here, pts[i])) : ''; b.append(n, t, d); b.onclick = () => editing ? !pts[i].fix && edit.open(pts[i]) : choose(i, true); return b; })); list.scrollTop = free ? 0 : top; }
      if (go && free) { go.href = nav(`${free[0].toFixed(5)}, ${free[1].toFixed(5)}`); go.textContent = edit ? 'Odavezetés' : 'Odavezetés ide'; go.hidden = false; }
      else if (go && !pts.length) { go.textContent = 'Odavezetés'; if (base) go.href = base; go.hidden = !base; }
      else if (go) { go.href = nav(`${pts[sel][0]}, ${pts[sel][1]}`); go.textContent = pts.length > 1 && !edit ? `Odavezetés: ${sel + 1}.` : 'Odavezetés'; go.hidden = false; }
    }
    if (!still) {
      // Házak: nyilvános épületadat (OpenStreetMap + Microsoft Global ML Building Footprints, ODbL), csak a határon belüliek látszanak
      const box = L.DomUtil.create('div', 'layers'), hb = document.createElement('button'), sat = document.createElement('a'), tb = document.createElement('button'); tb.type = 'button'; tb.textContent = 'Tájékozódás'; tb.hidden = true; hb.type = 'button'; hb.textContent = 'Házak'; hb.hidden = true; sat.textContent = 'Műhold'; sat.target = '_blank'; sat.rel = 'noopener'; box.append(hb, tb, sat);
      const C = L.Control.extend({onAdd() { L.DomEvent.disableClickPropagation(box); return box; }}); new C({position: 'topright'}).addTo(map);
      const aim = () => { const c = map.getCenter(); sat.href = `https://www.google.com/maps/@?api=1&map_action=map&center=${c.lat.toFixed(5)}%2C${c.lng.toFixed(5)}&zoom=${Math.round(Math.min(20, map.getZoom() + 1))}&basemap=satellite`; }; map.on('moveend', aim); aim();
      const b = poly.getBounds(), mid = b.getCenter(), km2 = Math.abs(ring.reduce((s, p, i) => { const q = ring[(i + 1) % ring.length]; return s + p[1] * q[0] - q[1] * p[0]; }, 0)) / 2 * 111.32 ** 2 * Math.cos(mid.lat * Math.PI / 180);
      const outer = km2 > 4; // belterületen a térképadat túl hiányos hozzá, és a térkép maga is részletes
      const near = () => el.classList.toggle('names', map.getZoom() >= 15); map.on('zoomend', near); near();
      if (outer) landmarks().then(all => {
        if (gone) return; const wide = b.pad(.05), l = all.filter(p => wide.contains([p[1], p[2]]) && away(ring, [p[1], p[2]]) < 150); if (!l.length) return;
        const layer = L.layerGroup(l.map(([k, y, x, name]) => { const m = L.marker([y, x], {icon: L.divIcon({className: 'lm lm-' + (GLYPH[k] ? k : 'n'), html: GLYPH[k] ? `<svg viewBox="0 0 24 24" aria-hidden="true">${GLYPH[k]}</svg><i></i>` : '<i></i>', iconSize: [30, 30]}), zIndexOffset: -500, title: name, alt: name}); m.on('add', () => m.getElement().querySelector('i').textContent = name); m.on('click', () => { if (!editing) drop([y, x], name); }); return m; }), {attribution: ''});
        const set = on => { tb.setAttribute('aria-pressed', on); on ? layer.addTo(map) : layer.remove(); };
        tb.hidden = false; tb.onclick = () => set(tb.getAttribute('aria-pressed') !== 'true'); set(true);
      }).catch(() => {});
      if (outer) houses().then(all => {
        if (gone) return; const l = all.filter(p => b.contains(p) && away(ring, p) < 0); if (!l.length) return;
        // Egymáshoz közeli épületek egy jelet kapnak; nagyítva a számuk, egészen közelről minden épület külön látszik
        const canvas = L.canvas({padding: .3}), dot = (p, r) => L.circleMarker(p, {renderer: canvas, radius: r, color: '#fff', weight: 1.2, fillColor: '#d9480f', fillOpacity: 1, interactive: false}), gr = clusters(l), mid = c => [c.reduce((s, p) => s + p[0], 0) / c.length, c.reduce((s, p) => s + p[1], 0) / c.length], one = gr.filter(c => c.length < 2), more = gr.filter(c => c.length > 1);
        const by = {attribution: 'Házak: OSM, Microsoft (ODbL)'}, byN = {attribution: 'Szám: ennyi épület egy helyen · ' + by.attribution}, views = {far: () => L.layerGroup(gr.map(c => dot(mid(c), c.length > 1 ? 5.5 : 4)), by), num: () => L.layerGroup([...one.map(c => dot(c[0], 4)), ...more.map(c => L.marker(mid(c), {icon: L.divIcon({className: 'hz', html: `<b>${c.length}</b>`, iconSize: [18, 18]}), interactive: false, keyboard: false, zIndexOffset: -500}))], byN), all: () => L.layerGroup(l.map(p => dot(p, 5)), by)}, made = {};
        let shown = false, layer = null; const pick = () => { const z = map.getZoom(), k = z >= 17 ? 'all' : z >= 14.75 ? 'num' : 'far', v = made[k] ||= views[k](); if (layer === v) return; layer?.remove(); layer = v; v.addTo(map); }; map.on('zoomend', () => { if (shown) pick(); });
        const set = on => { hb.setAttribute('aria-pressed', on); shown = on; if (on) pick(); else { layer?.remove(); layer = null; } }; hb.textContent = `Házak (${l.length})`; hb.hidden = false; hb.onclick = () => set(hb.getAttribute('aria-pressed') !== 'true'); set(true);
      }).catch(() => {});
    }
    if (edit) map.on('contextmenu', e => edit.add([e.latlng.lat, e.latlng.lng]));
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
        paint(); const d = away(ring, here); status?.(...say(d, c.accuracy), Math.round(c.accuracy));
        if (first && d < 20000) map.fitBounds(poly.getBounds().extend(here), {padding: [30, 30]}); else if (follow) map.panTo(here);
      }, e => { if (here && e.code !== 1) return; stop(); status?.('err', e.code === 1 ? 'Nincs engedély a helyzetedhez. A böngésző webhelybeállításaiban engedélyezheted.' : 'Nem találom a helyzeted. Kapcsold be a helymeghatározást, és próbáld újra.'); }, {enableHighAccuracy: true, maximumAge: 5000, timeout: 30000});
    }
    const ro = new ResizeObserver(() => { map.invalidateSize({pan: false}); if (!here && !moved) fit(); }); ro.observe(el);
    paint();
    return {locate, here: () => here, setEditing(v) { editing = v; if (free) drop(null); else paint(); }, setPoints(l) { pts = l; chosen = false; paint(); }, fit: () => { follow = false; fit(); }, remove() { gone = true; fold?.remove(); stop(); ro.disconnect(); map.remove(); }};
  }
  const nav = l => l.startsWith('https://') ? l : 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(l.replace(/\s/g, ''));
  const granted = async () => { try { return (await navigator.permissions.query({name: 'geolocation'})).state === 'granted'; } catch { return false; } };
  const part = encodeURIComponent;
  // A link vége mindig a település neve, mert a csevegők a záró - és _ jelet levágnák
  const link = a => new URL('terulet.html', location.href.split('#')[0]).href + `#${a.g}/${part(a.pts?.length ? `p:${encode(a.pts)}|${a.pts.map(p => p[2]).join('|')}` : a.dest || '')}/${part(a.id)}/${part(a.town)}`;
  function parse(h) { try { const [g, d, id, town] = h.replace(/^#/, '').split('/').map(decodeURIComponent); if (!ok(g) || !id || !town) return null; let pts = []; if (d.startsWith('p:')) { const [e, ...n] = d.slice(2).split('|'); pts = clean(decode(e).map((c, i) => [...c, n[i] || 'Pont'])); } const m = d.match(/^(-?\d+\.?\d*), ?(-?\d+\.?\d*)$/), safe = m || /^https:\/\/(maps\.app\.goo\.gl|goo\.gl|(www\.|maps\.)?google\.[a-z.]{2,6})\//.test(d); return {g, pts, id: id.slice(0, 20), town: town.slice(0, 60), dest: safe ? d : '', at: m ? [+m[1], +m[2]] : null}; } catch { return null; } }
  return {ok, clean, MAX, decode, away, clusters, say, mount, nav, granted, link, parse};
})();
