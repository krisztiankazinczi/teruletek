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
  // Társasházak a belterületen: nyilvános OpenStreetMap-épületek, térkép alapján átnézve
  let th = null; const flats = () => th ||= fetch('tarsashazak.txt').then(r => { if (!r.ok) throw 0; return r.text(); }).then(t => t.trim().split('.').map(c => { const o = decode(c), v = i => { const l = o.map(p => p[i]); return (Math.min(...l) + Math.max(...l)) / 2; }; return Object.assign([v(0), v(1)], {o}); })).catch(e => { th = null; throw e; });
  const size = ring => { const la = ring.reduce((s, p) => s + p[0], 0) / ring.length; return Math.abs(ring.reduce((s, p, i) => { const q = ring[(i + 1) % ring.length]; return s + p[1] * q[0] - q[1] * p[0]; }, 0)) / 2 * 111.32 ** 2 * Math.cos(la * Math.PI / 180); };
  // Belterületen (4 km² alatt) nem minden ház, csak a társasházak szerepelnek
  const inner = g => size(decode(g)) <= 4;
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
  // Házjavítások: [[szélesség, hosszúság, fajta], ...]; x = nem ház, u = lakatlan, n = hiányzott, felvéve
  const KIND = {x: 'nem ház', u: 'lakatlan', n: 'új ház'};
  const KINDF = {x: 'nem társasház', u: 'lakatlan', n: 'új társasház'};
  const cleanH = l => (Array.isArray(l) ? l : []).filter(p => Array.isArray(p) && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180 && Object.hasOwn(KIND, p[2])).slice(0, 600).map(p => [+(+p[0]).toFixed(5), +(+p[1]).toFixed(5), p[2]]).sort((a, b) => a[2].localeCompare(b[2]) || a[0] - b[0] || a[1] - b[1]);
  const packH = l => Object.keys(KIND).map(k => k + encode(l.filter(p => p[2] === k))).join('.');
  const unpackH = c => cleanH(String(c).slice(0, 9000).split('.').flatMap(t => Object.hasOwn(KIND, t[0]) ? decode(t.slice(1)).map(p => [...p, t[0]]) : []));
  const countH = (l, flat) => Object.entries(flat ? KINDF : KIND).map(([k, t]) => [l.filter(p => p[2] === k).length, t]).filter(x => x[0]).map(x => x.join(' ')).join(', ');
  function closest(l, p, max) { let b = -1, d = max; l.forEach((q, i) => { const e = far(p, q); if (e <= d) { d = e; b = i; } }); return b; }
  // Az új jelölés felülírja a régit; ha valaki egy eltüntetett ház helyére vesz fel újat, a ház visszakerül
  function mergeH(old, inc) {
    const out = [...old]; for (const p of inc) { const i = closest(out, p, p[2] === 'n' ? 10 : 3), was = i < 0 ? '' : out.splice(i, 1)[0][2]; if (p[2] === 'n' ? was === 'x' || was === 'u' : p[2] === 'x' && was === 'n') continue; out.push(p); } return cleanH(out);
  }
  function resolve(pub, base, marks) {
    const H = pub.map(p => ({p})), pos = () => H.map(h => h.p);
    for (const p of base?.hide || []) { const i = closest(pos(), p, 12); if (i >= 0) H.splice(i, 1); }
    for (const p of base?.add || []) if (closest(pos(), p, 5) < 0) H.push({p: [p[0], p[1]]});
    for (const [y, x, k] of marks) { const c = [y, x]; if (k === 'n') { H.push({p: c, k}); continue; } const i = closest(H.map(h => h.k ? [90, 0] : h.p), c, 12); if (i >= 0) H[i].k = k; else if (k === 'u') H.push({p: c, k}); }
    return H;
  }
  function mount(el, {g, dest, still, status, pts = [], list, go, edit, homes = {}}) {
    const api = {setHomes() {}}; let auto = false, moved = false; // ha te mozgattad, átméretezéskor nem ugrik vissza
    const ring = decode(g), map = L.map(el, {zoomSnap: .25, attributionControl: false, zoomControl: !still, ...(still && {dragging: false, touchZoom: false, scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false, keyboard: false})});
    L.control.attribution({prefix: false}).addTo(map);
    const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {maxZoom: 19, attribution: still ? '© OpenStreetMap' : '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap közreműködők</a>'}).addTo(map);
    const poly = L.polygon(ring, {color: '#1238c9', weight: 4, fillColor: '#2f7df0', fillOpacity: .14, interactive: false}).addTo(map), fit = () => { auto = true; map.fitBounds(poly.getBounds(), pts.length ? {animate: false, paddingTopLeft: [34, 70], paddingBottomRight: [34, 30]} : {animate: false, padding: [18, 18]}); auto = false; }; map.on('zoomstart dragstart', () => { if (!auto) moved = true; }); fit();
    if (dest && !still && !pts.length) L.circleMarker(dest, {radius: 9, color: '#fff', weight: 3, fillColor: '#a81246', fillOpacity: 1}).addTo(map).bindTooltip('Ide vezet az Odavezetés', {direction: 'top', offset: [0, -8]});
    // Célpontok: számozott jelölők és a hozzájuk tartozó lista
    let gone = false, fold = null, shut = false, sel = 0, chosen = false, editing = false, marks = [];
    // Bárhová koppintva is lehet navigálni: a kijelölt hely a lista elejére kerül
    let free = null, pin = null, label = '', hed = null, startH = null; const base = go?.getAttribute('href') || '';
    function drop(c, name) { free = c; label = name || 'Kijelölt hely'; pin?.remove(); pin = c && L.marker(c, {icon: L.divIcon({className: 'pin on', html: '<b>★</b>', iconSize: [44, 44]}), zIndexOffset: 900, alt: label}).addTo(map).on('click', () => drop(null)); paint(); }
    if (!still) map.on('click', e => { if (hed) hed.tap(e); else if (!editing) drop([e.latlng.lat, e.latlng.lng]); });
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
      const b = poly.getBounds();
      const outer = !inner(g), K = outer ? KIND : KINDF; // belterületen a térképadat túl hiányos hozzá, és a térkép maga is részletes
      const near = () => el.classList.toggle('names', map.getZoom() >= 15); map.on('zoomend', near); near();
      if (outer) landmarks().then(all => {
        if (gone) return; const wide = b.pad(.05), l = all.filter(p => wide.contains([p[1], p[2]]) && away(ring, [p[1], p[2]]) < 150); if (!l.length) return;
        const layer = L.layerGroup(l.map(([k, y, x, name]) => { const m = L.marker([y, x], {icon: L.divIcon({className: 'lm lm-' + (GLYPH[k] ? k : 'n'), html: GLYPH[k] ? `<svg viewBox="0 0 24 24" aria-hidden="true">${GLYPH[k]}</svg><i></i>` : '<i></i>', iconSize: [30, 30]}), zIndexOffset: -500, title: name, alt: name}); m.on('add', () => m.getElement().querySelector('i').textContent = name); m.on('click', () => { if (!editing && !hed) drop([y, x], name); }); return m; }), {attribution: ''});
        const set = on => { tb.setAttribute('aria-pressed', on); on ? layer.addTo(map) : layer.remove(); };
        tb.hidden = false; tb.onclick = () => set(tb.getAttribute('aria-pressed') !== 'true'); set(true);
      }).catch(() => {});
      (outer ? houses : flats)().then(all => {
        if (gone) return; const pub = all.filter(p => b.contains(p) && away(ring, p) < 0), canvas = L.canvas({padding: .3}), by = {attribution: 'Házak: OSM, Microsoft (ODbL)'}, byN = {attribution: 'Szám: ennyi épület egy helyen · ' + by.attribution};
        const dot = (p, r, fill = '#d9480f', o = {}) => L.circleMarker(p, {renderer: canvas, radius: r, color: '#fff', weight: 1.2, fillColor: fill, fillOpacity: 1, interactive: false, ...o}), mid = c => [c.reduce((s, p) => s + p[0], 0) / c.length, c.reduce((s, p) => s + p[1], 0) / c.length];
        let marks = homes.marks || [], H, gr, one, more, gray, made, shown = false, layer = null;
        // Egymáshoz közeli épületek egy jelet kapnak; nagyítva a számuk, egészen közelről minden épület külön látszik
        const views = {
          far: () => L.layerGroup([...gray(3), ...gr.map(c => dot(mid(c), c.length > 1 ? 5.5 : 4))], by),
          num: () => L.layerGroup([...gray(4), ...one.map(c => dot(c[0], 4)), ...more.map(c => L.marker(mid(c), {icon: L.divIcon({className: 'hz', html: `<b>${c.length}</b>`, iconSize: [18, 18]}), interactive: false, keyboard: false, zIndexOffset: -500}))], byN),
          all: () => L.layerGroup([...gray(5), ...gr.flat().map(p => dot(p, 5))], by),
          edit: () => { const z = map.getZoom(), r = z >= 17 ? 9 : z >= 16 ? 7 : 4.5; return L.layerGroup([...H.map(h => dot(h.p, r, h.k === 'x' ? '#fff' : h.k === 'u' ? '#75828c' : h.k === 'n' ? '#0f766e' : '#d9480f', h.k === 'x' ? {color: '#b3174b', weight: 3} : {weight: 2})), ...(hed.fresh || []).map(p => dot(p, r + 5, '#0b7bff', {color: '#0b7bff', weight: 3, fill: false})), ...(hed.at ? [dot(hed.at, r + 6, '', {color: '#10222f', weight: 3.5, fill: false})] : [])], by); }
        };
        // Társasház: a valódi alaprajza; ha az a képernyőn túl kicsi lenne, egy kis négyzet
        const sq = (p, c = '') => L.marker(p, {icon: L.divIcon({className: 'tb ' + c, html: '<b></b>', iconSize: [30, 30]}), interactive: false, keyboard: false, zIndexOffset: -400});
        const body = p => { const y = 10 / 111320, x = y / Math.cos(p[0] * Math.PI / 180); return p.o || [[p[0] - y, p[1] - x], [p[0] - y, p[1] + x], [p[0] + y, p[1] + x], [p[0] + y, p[1] - x]]; }; // utólag felvett társasház: 20 m-es négyzet
        const LOOK = {x: {color: '#b3174b', weight: 3, fillColor: '#fff'}, n: {fillColor: '#0f766e'}, u: {fillColor: '#75828c'}, fr: {color: '#0b7bff', weight: 11}, at: {color: '#10222f', weight: 11}};
        const flat = (p, c = '') => { const o = body(p), q = o.map(x => map.project(x)), w = Math.max(...q.map(a => Math.max(...q.map(b => a.distanceTo(b))))); return w < 16 ? sq(p, c) : L.polygon(o, {className: 'tp ' + c, color: '#fff', weight: 2, fillColor: '#d9480f', fillOpacity: .92, interactive: false, ...LOOK[c]}); };
        const own = p => { const i = closest(H.map(h => h.p), p, 12); return i < 0 ? p : H[i].p; };
        if (!outer) { const at = {attribution: 'Társasházak: OSM (ODbL)'}; views.far = views.num = views.all = () => L.layerGroup(gr.flat().map(p => flat(p)), at); views.edit = () => L.layerGroup([...(hed.fresh || []).map(p => flat(own(p), 'fr')), ...(hed.at ? [flat(own(hed.at), 'at')] : []), ...H.map(h => flat(h.p, h.k || ''))], at); }
        const pick = () => { const z = map.getZoom(), k = hed ? 'edit' : z >= 17 ? 'all' : z >= 14.75 ? 'num' : 'far'; if (hed || !outer) delete made[k]; const v = made[k] ||= views[k](); if (layer === v) return; layer?.remove(); layer = v; v.addTo(map); };
        const build = () => { H = resolve(pub, homes.base, marks); const l = H.filter(h => !h.k || h.k === 'n').map(h => h.p); gr = clusters(l); one = gr.filter(c => c.length < 2); more = gr.filter(c => c.length > 1); gray = r => H.filter(h => h.k === 'u').map(h => dot(h.p, r, '#75828c')); made = {}; hb.textContent = `${outer ? 'Házak' : 'Társasházak'} (${l.length})`; hb.hidden = !H.length; if (shown || hed) pick(); };
        map.on('zoomend', () => { if (shown || hed) pick(); });
        const set = on => { hb.setAttribute('aria-pressed', on); shown = on; if (on) pick(); else { layer?.remove(); layer = null; } };
        hb.onclick = () => { if (!hed) set(hb.getAttribute('aria-pressed') !== 'true'); }; build(); set(H.length > 0);
        // Szerkesztés: koppintással kijelölt ház vagy üres hely, a teendők a térkép alatti sávban
        startH = o => {
          const start = o.prune ? o.marks.filter(p => p[2] === 'n' ? closest(resolve(pub, homes.base, []).map(h => h.p), p, 5) < 0 : closest(resolve(pub, homes.base, []).map(h => h.p), p, 12) >= 0) : o.marks, was = marks, box = o.panel, btn = (t, fn, c = '') => { const e = document.createElement('button'); e.type = 'button'; e.className = 'btn ' + c; e.textContent = t; e.onclick = fn; return e; }, row = (...l) => { const d = document.createElement('div'); d.className = 'two'; d.append(...l); return d; };
          let sel = null, busy = false; marks = start; moved = true; if (free) drop(null);
          const end = l => { hed = null; marks = l; el.classList.remove('hed'); box.parentNode.classList.remove('hedit'); box.hidden = true; box.replaceChildren(); build(); if (!shown) { layer?.remove(); layer = null; } };
          const mark = k => { const h = sel.h, c = h ? h.p : sel.p, key = [+c[0].toFixed(5), +c[1].toFixed(5)]; let l = marks; if (h?.k) { const i = closest(l.map(p => p[2] === h.k ? p : [90, 0]), c, 12); if (i >= 0) l = l.filter((_, j) => j !== i); } if (k) l = [...l, [...key, k]]; marks = cleanH(l); o.draft?.(marks); hed.at = null; sel = null; build(); draw(); navigator.vibrate?.(12); };
          const draw = () => {
            const t = document.createElement('p'), n = document.createElement('p'), h = sel?.h, sum = countH(marks, !outer); n.className = 'hsum'; n.textContent = sum ? `Eddig megjelölve: ${sum}` : 'Még nem jelöltél meg semmit.'; t.className = 'htip'; t.setAttribute('role', 'status');
            t.textContent = !sel ? o.intro || (!outer ? 'Koppints a társasházra, ha téves a jelölés. Ha hiányzik egy, koppints az épületre.' : '') || 'Koppints arra a házra, amelyik nem jó. Többet is megjelölhetsz egymás után. Ha hiányzik egy ház, koppints a helyére.' : sel.far ? 'Nagyíts közelebb, hogy pontosan eltaláld az épületet.' : !h ? outer ? 'Itt nincs ház jelölve.' : 'Itt nincs társasház jelölve.' : h.k ? `Így jelölted: ${K[h.k]}.` : outer ? 'Ezzel a házzal mi a helyzet?' : 'Ez társasháznak van jelölve.';
            const a = !sel || sel.far ? [] : !h ? [btn(outer ? 'Hiányzó ház felvétele ide' : 'Ez társasház, felveszem', () => mark('n'))] : h.k === 'n' ? [btn(outer ? 'Mégsem ház, törlés' : 'Mégsem az, törlés', () => mark(''))] : [h.k && btn('Rendben van', () => mark('')), h.k !== 'x' && btn(outer ? 'Nem ház' : 'Nem társasház', () => mark('x')), outer && h.k !== 'u' && btn('Lakatlan', () => mark('u'))].filter(Boolean);
            const okb = btn(o.okText, async () => { if (busy) return; busy = true; try { const r = await o.ok(marks); if (r !== false) end(r || marks); } finally { busy = false; } }, 'p'); okb.disabled = !o.empty && !marks.length;
            box.replaceChildren(t, ...(a.length ? [row(...a)] : []), n, row(btn(o.noText || 'Mégse', () => { end(was); o.cancel?.(); }), btn('Hol vagyok?', () => locate()), okb));
          };
          hed = {fresh: o.fresh, at: null, tap(e) {
            const q = e.containerPoint; let h = null, d = 30; for (const x of H) { const w = map.latLngToContainerPoint(x.p).distanceTo(q); if (w < d) { d = w; h = x; } else if (x.p.o && away(x.p.o, [e.latlng.lat, e.latlng.lng]) < 0) { d = 0; h = x; } }
            const c = [e.latlng.lat, e.latlng.lng]; sel = map.getZoom() < 15.5 ? {far: true} : h ? {h} : {p: c}; if (!h && !sel.far && away(ring, c) > 150) sel = null; hed.at = sel && !sel.far ? h ? h.p : c : null; pick(); draw();
          }, stop: () => end(was)};
          el.classList.add('hed'); box.parentNode.classList.add('hedit'); box.hidden = false; draw(); build(); map.invalidateSize({pan: false});
          if (o.fresh?.length) map.fitBounds(L.latLngBounds(o.fresh.map(p => [p[0], p[1]])), {padding: [60, 60], maxZoom: 17, animate: false});
          else if (map.getZoom() < 17) { const c = map.getCenter(), f = here && away(ring, here) < 300 ? here : [c.lat, c.lng], i = closest(H.map(h => h.p), f, 1e9); map.setView(here && f === here || i < 0 ? f : H[i].p, 17, {animate: false}); }
        };
        api.setHomes = l => { if (hed) return; marks = l; build(); }; homes.ready?.(!outer);
      }).catch(() => {});
    }
    if (edit) map.on('contextmenu', e => !hed && edit.add([e.latlng.lat, e.latlng.lng]));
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
    return Object.assign(api, {locate, editHomes: o => { if (!startH || hed) return false; startH(o); return true; }, here: () => here, setEditing(v) { editing = v; if (free) drop(null); else paint(); }, setPoints(l) { pts = l; chosen = false; paint(); }, fit: () => { follow = false; fit(); }, remove() { gone = true; fold?.remove(); stop(); ro.disconnect(); map._animatingZoom = false; /* nagyítás közbeni kilépésnél a Leaflet hibát dobna */ map.remove(); }});
  }
  const nav = l => l.startsWith('https://') ? l : 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(l.replace(/\s/g, ''));
  const granted = async () => { try { return (await navigator.permissions.query({name: 'geolocation'})).state === 'granted'; } catch { return false; } };
  const part = encodeURIComponent;
  // A link vége mindig a település neve, mert a csevegők a záró - és _ jelet levágnák
  const link = a => new URL('terulet.html', location.href.split('#')[0]).href + `#${a.g}/${part(a.pts?.length ? `p:${encode(a.pts)}|${a.pts.map(p => p[2]).join('|')}` : a.dest || '') + (a.hj?.length ? part(`|~${encode(a.hj.filter(p => p[2] !== 'n'))}.${encode(a.hj.filter(p => p[2] === 'n'))}`) : '')}/${part(a.id)}/${part(a.town)}`;
  function parse(h) { try { const [g, d0, id, town] = h.replace(/^#/, '').split('/').map(decodeURIComponent), [d, hc = ''] = d0.split('|~'), [hide, add] = hc.split('.').map(x => decode(x).slice(0, 600)); if (!ok(g) || !id || !town) return null; let pts = []; if (d.startsWith('p:')) { const [e, ...n] = d.slice(2).split('|'); pts = clean(decode(e).map((c, i) => [...c, n[i] || 'Pont'])); } const m = d.match(/^(-?\d+\.?\d*), ?(-?\d+\.?\d*)$/), safe = m || /^https:\/\/(maps\.app\.goo\.gl|goo\.gl|(www\.|maps\.)?google\.[a-z.]{2,6})\//.test(d); return {g, pts, base: {hide, add: add || []}, id: id.slice(0, 20), town: town.slice(0, 60), dest: safe ? d : '', at: m ? [+m[1], +m[2]] : null}; } catch { return null; } }
  // A javítások visszaküldése: a link az appot nyitja meg annál, aki kiadta a területet
  const report = (a, l, w = inner(a.g) ? 'társasházak javítása' : 'házjavítások') => ({title: `${a.id} – ${a.town}: ${w}`, text: `${a.id} – ${a.town}: ${w} (${countH(l, inner(a.g))})\nÁtvezetés az appban: ${new URL('./', location.href.split('#')[0]).href}#javitas/${packH(l)}/${part(a.id)}`});
  return {inner, cleanH, packH, unpackH, countH, mergeH, resolve, report, ok, clean, MAX, decode, away, clusters, say, mount, nav, granted, link, parse};
})();
