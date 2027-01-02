'use strict';
const TOWNS = ['Szabadszállás', 'Izsák', 'Fülöpszállás', 'Kunszentmiklós', 'Szalkszentmárton'];
const MARKS = {'': 'Nincs jel', M: 'M – meghívóval', E: 'E – (jelentése tisztázandó)', KM: 'KM – kongresszusi meghívóval', Cs: 'Cs – csoport', KSF: 'KSF – (jelentése tisztázandó)'};
const SHORT = {M: 'M – meghívóval', E: 'E', KM: 'KM – kongresszusi meghívóval', Cs: 'Cs – csoport', KSF: 'KSF'};
const INVITE = ['M', 'E', 'KM'];
const LATE_MONTHS = 4, YEAR_MONTHS = 12, BACKUP_DAYS = 7;

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
// A cím a # után; hibás kódolású linknél a nyers szöveg, hogy az oldal akkor is megnyíljon
const route = () => { const h = location.hash.slice(1); try { return decodeURIComponent(h); } catch { return h; } };
const pad = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => iso(new Date());
const show = d => d ? d.replaceAll('-', '.') + '.' : '';
const monthsAgo = n => { const t = new Date(), day = t.getDate(); t.setDate(1); t.setMonth(t.getMonth() - n); t.setDate(Math.min(day, new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate())); return iso(t); };
const days = d => Math.round((new Date(today() + 'T12:00') - new Date(d + 'T12:00')) / 864e5);
const since = d => { const n = days(d); return n < 1 ? 'ma' : n < 60 ? n + ' napja' : Math.floor(n / 30.44) + ' hónapja'; };

// ---- Tárolás: IndexedDB (kv: a teljes nyilvántartás, photos: képek) ----
let db, S = {people: [], inv: {}, log: [], areas: [], mCounts: true, last: '', changes: 0};
const open = () => new Promise((ok, no) => { const r = indexedDB.open('teruletek', 1); r.onupgradeneeded = () => { r.result.createObjectStore('kv'); r.result.createObjectStore('photos'); }; r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const read = (st, fn) => new Promise((ok, no) => { const r = fn(db.transaction(st).objectStore(st)); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const write = fn => new Promise((ok, no) => { const t = db.transaction(['kv', 'photos'], 'readwrite'); fn(t.objectStore('kv'), t.objectStore('photos')); t.oncomplete = ok; t.onerror = t.onabort = () => no(t.error); });
const chan = 'BroadcastChannel' in self ? new BroadcastChannel('teruletek') : null;
// Napló: S.log = [{i: azonosító, t: 'ÉÉÉÉ-HH-NN ÓÓ:PP', x: cím, d: [részletek], a: terület, s: már mentésben van}]
const LOG_MAX = 300;
function note(x, d = [], a = '') {
  const n = new Date(), e = {i: n.getTime() + '-' + Math.random().toString(36).slice(2, 7), t: `${iso(n)} ${pad(n.getHours())}:${pad(n.getMinutes())}`, x, d, a};
  S.log.push(e); S.changes++; while (S.log.length > LOG_MAX && S.log[0].s) S.log.shift(); return e.i;
}
// Visszavont lépés: ha még nem került mentésbe, nyomtalanul eltűnik, különben új változásnak számít
function unnote(i) { const k = S.log.findIndex(e => e.i === i), e = S.log[k]; if (!e) return; if (e.s) note('Visszavonva: ' + e.x, [], e.a); else { S.log.splice(k, 1); S.changes--; } }
const backedUp = () => { S.changes = 0; S.log = S.log.filter(e => !e.s).length ? S.log.map(e => ({...e, s: true})) : S.log; };
async function save(extra) {
  try { await write((kv, ph) => { kv.put(S, 'state'); extra?.(ph); }); chan?.postMessage(1); return true; }
  catch (e) { await load(); render(); toast('A mentés nem sikerült: ' + (e?.message || 'nincs hely')); return false; }
}

const load = async () => { const s = await read('kv', s => s.get('state')); if (s) S = {people: [], inv: {}, log: [], ...s}; };
// Több területet érintő módosítás, visszavonással
async function bulk(fn, msg, after, more = []) {
  const old = structuredClone({areas: S.areas, people: S.people, inv: S.inv}); fn();
  const k = note(msg, more); if (!await save()) return; render(); navigator.vibrate?.(18);
  toast(msg, async () => { Object.assign(S, old); unnote(k); await save(); after?.(); render(); toast('Visszavonva.'); });
}

// ---- Szabályok ----
const last = a => a.h[a.h.length - 1];
const isOut = a => { const l = last(a); return !!(l && l.o && !l.b); };
const max = l => l.reduce((x, y) => y > x ? y : x, '');
const lastReturn = a => max(a.h.map(e => e.b || ''));
const lastWork = a => max(a.h.filter(e => e.w !== false && (S.mCounts || !INVITE.includes(e.m))).map(e => e.b || ''));
// Az utolsó bemunkálás betűjele, a beállítástól függetlenül
const lastMark = a => a.h.reduce((x, e) => e.b && e.w !== false && (!x || e.b >= x.b) ? e : x, null)?.m || '';
const really = a => isOut(a) && a.q?.t !== 'be';              // tényleg kint van
const inside = a => (!isOut(a) && a.q?.t !== 'ki') || a.q?.t === 'be';
const isLate = a => really(a) && last(a).o < monthsAgo(LATE_MONTHS);
const isYear = a => lastWork(a) < monthsAgo(YEAR_MONTHS);     // üres dátum = nincs adat
const live = () => S.areas.filter(a => !a.off);
const towns = () => [...new Set([...TOWNS, ...S.areas.map(a => a.town)])].filter(t => S.areas.some(a => a.town === t));
const byId = (a, b) => towns().indexOf(a.town) - towns().indexOf(b.town) || a.id.localeCompare(b.id, 'hu', {numeric: true});
const find = id => S.areas.find(a => a.id === id);
// Külterület: alapból a kártyák felirata szerint, területenként átállítható (a.k)
const run = (p, a, b) => Array.from({length: b - a + 1}, (_, i) => p + pad(a + i));
const OUTER = new Set([...run('SZA', 33, 43), ...run('IZS', 25, 34), ...run('FÜ', 11, 13), ...run('KM', 45, 52), ...run('SZM', 17, 18)]);
const outer = a => a.k ?? OUTER.has(a.id);
// Hová vezessen: amit te adtál meg, különben a határfájlból jövő pont
const dest = a => a.loc || (a.pts?.length ? `${a.pts[0][0]}, ${a.pts[0][1]}` : a.gp) || '';
// Választható célpontok; a saját kiindulópontod (ha koordináta) az első
const spots = a => { const l = a.pts || []; if (!l.length || !/^-?\d/.test(a.loc || '')) return l; const f = [...a.loc.split(',').map(Number), 'Kiindulópont']; f.fix = true; return [f, ...l]; };
const mapLink = a => Terkep.link({...a, dest: dest(a), pts: spots(a)});
const who = e => (e.n || 'név nélkül') + (e.m ? ` (${e.m})` : '');

// ---- Felület ----
const tags = a => (outer(a) ? '<span class="tag k">Külterület</span>' : '') + (lastMark(a) ? `<span class="tag m">Utoljára: ${SHORT[lastMark(a)]}</span>` : '') + (isLate(a) ? `<span class="tag l">${LATE_MONTHS} hónapnál régebben kint</span>` : '') + (isYear(a) ? `<span class="tag y">${lastWork(a) ? '1 éve nem bemunkált' : 'Nincs adat bemunkálásról'}</span>` : '') + (a.q?.t === 'ki' ? '<span class="tag l">Nem található</span>' : a.q?.t === 'be' ? '<span class="tag l">Bent van, nincs visszaírva</span>' : '');
const where = a => a.off ? 'Megszűnt terület' : isOut(a) ? `${a.q?.t === 'be' ? 'Utoljára' : 'Kint'}: ${who(last(a))}, ${show(last(a).o)}` : a.q?.t === 'ki' ? 'Bent kellene lennie' : 'Bent van';
const HUES = {Szabadszállás: 205, Izsák: 95, Fülöpszállás: 32, Kunszentmiklós: 345, Szalkszentmárton: 265};
const hash = t => [...t].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
const hue = a => HUES[a.town] ?? hash(a.town) % 360;
// Díszborító fénykép nélküli kártyához: a terület számából számolt, mindig ugyanaz a rajz (nem valódi térkép)
function cover(a) {
  let r = hash(a.id + a.town); const n = (lo, hi) => { r = (Math.imul(r, 1664525) + 1013904223) >>> 0; return Math.round(lo + (r >>> 8) % 1000 / 1000 * (hi - lo)); };
  const h = hue(a), x = n(30, 70), y = n(35, 65), line = `M-9 ${n(5, 40)}L${x} ${y}L129 ${n(60, 95)}M${n(5, 40)} 129L${x} ${y}L${n(75, 115)} -9M-9 ${n(75, 115)}L129 ${n(5, 45)}`;
  return `<svg viewBox="0 0 120 120" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><path fill="hsl(${h} 42% 82%)" d="M0 0h120v120H0z"/><path fill="hsl(${h} 45% 73%)" d="M0 ${n(60, 90)}Q${n(30, 60)} ${n(40, 70)} 120 ${n(80, 110)}V120H0z"/><path d="${line}" fill="none" stroke="#fff" stroke-width="6"/><path d="M${n(18, 34)} ${n(20, 36)}L${n(80, 100)} ${n(16, 34)}L${n(86, 104)} ${n(80, 98)}L${n(24, 44)} ${n(84, 102)}Z" fill="hsl(${h} 70% 40% / .2)" stroke="hsl(${h} 72% 34%)" stroke-width="4" stroke-linejoin="round"/></svg>`;
}
const cov = a => `<span class="cv" style="--h:${hue(a)}"${a.ph ? ` data-ph="${esc(a.id)}"` : ''}>${cover(a)}</span>`;
const item = (a, right, sub) => { const o = isOut(a); return `<div class="sw ${o ? 'isout' : ''}" data-id="${esc(a.id)}">${a.off ? '' : `<em aria-hidden="true">${o ? 'Visszavétel' : 'Kiadás'}</em>`}<button class="card ${isLate(a) || a.q?.t === 'ki' ? 'late' : really(a) ? 'out' : ''}" data-go="t/${esc(a.id)}">${cov(a)}<span class="cb"><span class="t"><span class="id">${esc(a.id)}</span><span>${esc(right)}</span></span><span class="mut">${esc(sub)}</span><br>${tags(a)}</span></button></div>`; };
const face = n => `<span class="av" style="--h:${hash(n) % 360}" aria-hidden="true">${esc(n.split(/[\s-]+/).map(w => w[0]).slice(0, 2).join('').toUpperCase())}</span>`;
const HEAT = [['c0', '0–3 hó'], ['c1', '3–6'], ['c2', '6–9'], ['c3', '9–12'], ['c4', '1 év+'], ['cx', 'nincs adat']];
const heat = a => { const w = lastWork(a); return !w ? 'cx' : 'c' + [3, 6, 9, 12].filter(m => w < monthsAgo(m)).length; };
const list = (l, f, empty) => l.length ? l.map(f).join('') : `<p class="mut">${empty}</p>`;
const chips = (key, cur, opts) => `<div class="chips">${opts.map(([v, t]) => `<button data-chip="${key}" data-v="${esc(v)}" aria-pressed="${v === cur}">${esc(t)}</button>`).join('')}</div>`;
const ui = {town: '', q: '', st: '', hl: '', pq: '', who: '', ter: ''};
let photo = null, pack = null, map = null;

const views = {
  home() {
    if (!S.areas.length) return ['Területkártyák', `<h2>Még nincs adat ebben a böngészőben</h2><p>Töltsd be a kapott adatfájlt, vagy egy korábbi mentést. Minden ezen az eszközön marad.</p><div class="row"><button class="btn p" data-do="pick">Adatfájl betöltése</button></div>`];
    const L = live(), late = L.filter(isLate).length, yr = L.filter(isYear).length;
    const due = S.changes && (!S.last || days(S.last) >= BACKUP_DAYS);
    return ['Területkártyák', `${due ? `<div class="note"><b>Ideje menteni.</b> ${S.changes} változás nincs még biztonsági mentésben.<div class="row"><button class="btn d" data-go="mentes">Mentés</button></div></div>` : ''}
<div class="top"><div class="tiles"><button class="tile" data-go="l/kesik"><b data-n="${late}">${late}</b>${LATE_MONTHS} hónapnál régebben kint</button><button class="tile y" data-go="l/ev"><b data-n="${yr}">${yr}</b>1 éve nem bemunkált</button></div></div>
<h2>Mikor munkálták be utoljára?</h2>
<div class="leg">${HEAT.map(([c, t]) => `<span><i class="${c}"></i>${t}</span>`).join('')}</div>
${chips('hl', ui.hl, [['', 'Mind'], ['be', 'Bent'], ['ki', 'Kint'], ['late', 'Késik'], ['ev', '1 év+'], ['kul', 'Külterület']])}
${towns().map(t => { const l = L.filter(a => a.town === t).sort(byId); return `<div class="town"><h2>${esc(t)}<br><span class="mut">${l.filter(inside).length} bent, ${l.filter(really).length} kint</span></h2><button data-go="k/${esc(t)}" aria-label="${esc(t)}: kiadható területek">Területet kérnek</button></div><div class="heat">${l.map(a => `<button class="${heat(a)} ${really(a) ? 'o' : ''} ${outer(a) ? 'k' : ''} ${{be: !inside(a), ki: !really(a), late: !isLate(a), ev: !isYear(a), kul: !outer(a)}[ui.hl] ? 'dim' : ''}" data-go="t/${esc(a.id)}" data-tile="${esc(a.id)}" aria-label="${esc(a.id)}${outer(a) ? ', külterület' : ''}, ${esc(where(a))}, ${lastWork(a) ? 'bemunkálva ' + show(lastWork(a)) : 'nincs adat'}">${esc(num(a))}</button>`).join('')}</div>`; }).join('')}
<p class="mut">Az aláhúzott szám kint van, a piros keretes több mint 1 éve nem volt bemunkálva, a sarkán háromszöggel jelölt külterület. Koppints egy területre a kártyájáért.</p>`];
  },
  k(t) {
    const all = live().filter(a => a.town === t), mix = all.some(outer), l = all.filter(a => !mix || !ui.ter || outer(a) === (ui.ter === 'kul')), free = l.filter(a => !isOut(a) && a.q?.t !== 'ki').sort((a, b) => lastReturn(a).localeCompare(lastReturn(b)) || byId(a, b));
    const odd = l.filter(a => a.q?.t === 'be').sort((a, b) => lastReturn(a).localeCompare(lastReturn(b)));
    const f = a => { const d = lastReturn(a), e = a.h.findLast?.(e => e.b === d); return item(a, d ? show(d) : 'nincs adat', d ? `Visszahozva ${since(d)}${e?.n ? ', ' + e.n : ''}` : 'Még nincs róla bejegyzés'); };
    return [t + ' – kiadható', `${mix ? chips('ter', ui.ter, [['', 'Mind'], ['bel', 'Belterület'], ['kul', 'Külterület']]) : ''}<p class="mut">${free.length} kiadható terület, a legrégebben visszahozottal kezdve. Koppints arra, amelyiket kérik, vagy húzd jobbra a kiadáshoz.</p>${list(free, f, 'Most nincs kiadható terület.')}${odd.length ? `<h2>Bent van, de előbb vissza kell írni</h2>${odd.map(f).join('')}` : ''}`];
  },
  l(kind) {
    const late = kind === 'kesik'; let l = live().filter(late ? isLate : isYear); if (ui.town) l = l.filter(a => a.town === ui.town);
    const key = late ? a => last(a).o : lastWork; l.sort((a, b) => key(a).localeCompare(key(b)) || byId(a, b));
    const odd = live().filter(a => a.q?.t === 'be').length;
    return [late ? `${LATE_MONTHS} hónapnál régebben kint` : '1 éve nem bemunkált', chips('town', ui.town, [['', 'Mind'], ...towns().map(t => [t, t])]) + `<p class="mut">${l.length} terület, a legrégebbivel kezdve.${late ? '' : ' A most kint lévők is benne vannak.'}</p>` +
      list(l, a => late ? item(a, show(last(a).o), `${who(last(a))}, ${since(last(a).o)} van nála`) : item(a, lastWork(a) ? show(lastWork(a)) : 'nincs adat', where(a)), 'Nincs ilyen terület.') +
      (late && odd ? `<p class="mut">${odd} további kártya bent van, de nincs visszaírva. Ezek a Kérdések között vannak.</p>` : '')];
  },
  keres() {
    return ['Területek', `<label for="q" class="vh">Keresés</label><input id="q" type="search" placeholder="Terület vagy név, pl. SZA06" value="${esc(ui.q)}" autocomplete="off">${chips('town', ui.town, [['', 'Mind'], ...towns().map(t => [t, t])])}${chips('st', ui.st, [['', 'Bent és kint'], ['be', 'Bent'], ['ki', 'Kint'], ['kul', 'Külterület']])}<div id="res">${results()}</div>`];
  },
  kerdes() {
    const g = {};
    for (const a of live()) if (a.q || isLate(a)) (g[(a.q ? a.q.who : last(a).n) || 'Nincs kit megkérdezni'] ??= []).push(a);
    const n = Object.keys(g).sort((a, b) => a.localeCompare(b, 'hu'));
    return ['Kitől mit kérdezzek', `<div class="row" style="margin-top:0"><button class="btn p" data-go="leltar">Leltár: kártyák összevetése</button></div><p class="mut">${n.length} név. A lista magától frissül, ahogy a területeket rendezed.</p>` + list(n, p => `<div class="per">${face(p)}<h2>${esc(p)}</h2>${p === 'Nincs kit megkérdezni' || p === NONAME ? '' : `<button class="btn sm" data-do="msg" data-p="${esc(p)}">Üzenet</button>`}</div>` + g[p].sort(byId).map(a => item(a, a.h.length && last(a).o ? show(last(a).o) : '', a.q?.text || 'Kész van-e vele, vagy kell-e még neki?')).join(''), 'Nincs nyitott kérdés.')];
  },
  emberek() {
    return ['Hírnökök', `<label for="pq" class="vh">Név keresése</label><input id="pq" type="search" placeholder="Név keresése" value="${esc(ui.pq)}" autocomplete="off">${chips('who', ui.who, [['', 'Akinél van'], ['all', 'Mindenki']])}<div id="pres">${folk()}</div><div class="row"><button class="btn" data-do="newp">Új hírnök</button></div>`];
  },
  p(n) {
    const c = holds(n), past = S.areas.flatMap(a => a.h.filter(e => nm(e) === n && !(e === last(a) && isOut(a))).map(e => [a, e])).sort(([, x], [, y]) => (y.b || y.o).localeCompare(x.b || x.o));
    const f = a => item(a, show(last(a).o), `Elvitte ${since(last(a).o)}`), old = (a, b) => last(a).o.localeCompare(last(b).o);
    return [n, `<div class="per" style="margin-top:0">${face(n)}<h2>${c.out.length ? `${c.out.length} terület van nála` : 'Most nincs nála terület'}</h2></div>${c.out.sort(old).map(f).join('')}
${c.lost.length ? `<h2>Keresett kártya, talán nála van</h2>${c.lost.sort(byId).map(a => item(a, '', a.q.text)).join('')}` : ''}
${c.odd.length ? `<h2>Bent van, de nincs visszaírva</h2><p class="mut">Tőle kell megkérdezni, mikor hozta vissza.</p>${c.odd.sort(old).map(f).join('')}` : ''}
<h2>Korábban nála volt</h2>${list(past, ([a, e]) => `<button class="it" data-go="t/${esc(a.id)}"><span class="t"><b>${esc(a.id)}</b><span>${esc(e.m)}</span></span><span class="mut">${esc(a.town)}, ${show(e.o) || '–'} → ${show(e.b) || '–'}${e.w === false ? ' · nem munkálta be' : ''}</span></button>`, 'Nincs korábbi bejegyzés.')}
${n === NONAME ? '' : `<div class="row"><button class="btn" data-do="ren">Név átírása</button>${S.people.includes(n) && !used(n) ? '<button class="btn d" data-do="delp">Hírnök törlése</button>' : ''}</div>`}`];
  },
  leltar(t) {
    if (!t) return ['Leltár', `<p>Vedd elő egy település dobozát, és jelöld be, mely kártyák vannak bent. Az app összeveti a nyilvántartással.</p>${towns().map(t => `<button class="it" data-go="leltar/${esc(t)}"><span class="t"><b>${esc(t)}</b><span>${live().filter(a => a.town === t).length} terület</span></span><span class="mut">${S.inv[t] ? 'Utolsó leltár az appban: ' + show(S.inv[t]) : 'Az appban még nem volt leltár'}</span></button>`).join('')}`];
    const l = live().filter(a => a.town === t).sort(byId); if (box.town !== t) openBox(t);
    if (box.cmp) return ['Leltár – ' + t, verdict(l, t)];
    return ['Leltár – ' + t, `<p>Koppints azokra, amelyek <b>fizikailag bent vannak</b>.</p><p class="mut" id="cnt" role="status">${box.has.size} / ${l.length} bejelölve</p>
<div class="heat big">${l.map(a => `<button data-box="${esc(a.id)}" aria-pressed="${box.has.has(a.id)}" aria-label="${esc(a.id)}">${esc(num(a))}</button>`).join('')}</div>
<label for="nums">Vagy írd be a számokat</label><input id="nums" placeholder="1, 2, 5, 10-15" autocomplete="off" inputmode="text"><div class="row"><button class="btn" data-do="nums">Számok bejelölése</button><button class="btn" data-do="unbox">Jelölések törlése</button></div>
<div class="row"><button class="btn p" data-do="cmp">Összevetés</button></div>`];
  },
  t(id) {
    const a = find(id); if (!a) return ['Nincs ilyen terület', '<p>Ezt a területet nem találom.</p>'];
    const out = isOut(a), r = lastReturn(a), w = lastWork(a), q = a.q;
    return [`${a.id} – ${a.town}`, `<button class="hero ${a.ph ? 'ph' : ''}" data-do="zoom" aria-label="${a.ph ? 'Kép nagyítása' : esc(a.id)}">${cov(a)}<span class="plate">${esc(a.id)}<small>${esc(a.town)}</small></span>${really(a) ? `<span class="stamp">${esc(last(a).n || 'Kint van')}<small>${show(last(a).o)}</small></span>` : ''}</button><div class="st"><b>${esc(where(a))}</b>${out && !q ? `<p>${days(last(a).o) < 1 ? 'Ma vitte el' : since(last(a).o) + ' van nála'}</p>` : ''}<p class="mut">Utoljára visszahozva: ${show(r) || 'nincs adat'}<br>Utoljára bemunkálva: ${show(w) || 'nincs adat'}</p>${tags(a)}</div>
${q ? `<div class="note">${q.who ? `<b>${esc(q.who)}:</b> ` : ''}${esc(q.text)}<div class="row">${q.t === 'ki' ? `<button class="btn d" data-do="found">Meglett, bent van</button>${a.h.length && last(a).b ? '<button class="btn d" data-do="reopen">Mégis kint van</button>' : ''}` : q.t === 'info' ? '<button class="btn d" data-do="found">Tisztázva</button>' : ''}</div></div>` : ''}
${a.off ? '' : `<div class="row">${out ? '<button class="btn p" data-do="ret">Visszavétel</button>' : '<button class="btn p" data-do="give">Kiadás</button>'}${out ? '<button class="btn" data-do="sendcard">Küldés a hírnöknek</button>' : ''}${out ? `<button class="btn" data-go="p/${esc(nm(last(a)))}">${esc(nm(last(a)))} területei</button>` : ''}</div>`}
${a.g ? `<h2>Élő térkép</h2><button class="mini" data-go="terkep/${esc(a.id)}" aria-label="Élő térkép megnyitása"><span class="map" id="mini"></span></button><div class="row"><button class="btn p" data-go="terkep/${esc(a.id)}">Térkép megnyitása</button><button class="btn" data-do="sharemap">Térkép megosztása</button></div>` : ''}
${a.a4 ? `<h2>Nagy térkép (A4)</h2><button class="big4" data-do="zoom4" aria-label="Nagy térkép nagyítása"></button><div class="row"><button class="btn p" data-do="share4">Nagy térkép megosztása</button></div>` : ''}
<h2>Kártya képe</h2><p class="mut">${a.ph ? `Megosztáskor a kép alá kerül a terület száma${dest(a) ? ' és az útvonal QR-kódja' : ''}, név nem.` : 'Még nincs kép erről a területről, a fenti rajz csak díszítés.'}</p>
<div class="row">${a.ph ? '<button class="btn p" data-do="share">Kép megosztása</button>' : ''}<button class="btn" data-do="img">${a.ph ? 'Kép cseréje' : 'Kép hozzáadása'}</button>${a.ph ? '<button class="btn d" data-do="delimg">Kép törlése</button>' : ''}</div>
<h2>Navigáció</h2>${dest(a) ? `<div class="row"><a class="btn p" target="_blank" rel="noopener" href="${esc(navUrl(dest(a)))}">Odavezetés</a><button class="btn" data-do="sharenav">Útvonal megosztása</button></div>${a.pts?.length ? `<p class="mut">${a.pts.length} célpont közül lehet választani. A térképen látod őket, és ott szerkesztheted is.</p><div class="row"><button class="btn" data-go="terkep/${esc(a.id)}">Célpontok a térképen</button></div>` : a.loc ? '' : '<p class="mut">A célpont a területen lévő egyik út. Ha máshonnan jobb indulni, add meg a saját kiindulópontodat.</p>'}` : '<p class="mut">Adj meg egy kiindulópontot, és a Google Térkép odavezet.</p>'}<div class="row"><button class="btn" data-do="loc">${a.loc ? 'Kiindulópont módosítása' : 'Kiindulópont megadása'}</button></div>
<h2>Előzmények</h2>${list(a.h.map((e, i) => [e, i]).reverse(), ([e, i]) => `<button class="it" data-do="edit" data-i="${i}"><span class="t"><b>${esc(e.n || 'Név nélkül')}</b><span>${esc(e.m)}</span></span><span class="mut">${show(e.o) || '–'} → ${show(e.b) || (i === a.h.length - 1 && e.o ? 'kint van' : '–')}${e.w === false ? ' · nem munkálta be' : ''}</span></button>`, 'Még nincs bejegyzés.')}
<div class="row"><button class="btn" data-do="add">Korábbi bejegyzés pótlása</button><button class="btn" data-do="off">${a.off ? 'Terület visszaállítása' : 'Terület megszűnt'}</button><button class="btn" data-do="kul">${outer(a) ? 'Mégsem külterület' : 'Külterületnek jelölöm'}</button></div>`];
  },
  terkep(id) {
    const a = find(id); if (!a?.g) return ['Térkép', '<p>Ennek a területnek még nincs betöltött határa.</p>'];
    return [`${a.id} – ${a.town}`, `<div class="full"><div class="map" id="map"></div><div class="bar"><p class="where" id="wh" role="status">${spots(a).length ? '' : 'Nyomd meg a Hol vagyok gombot, és látod magad a térképen.'}</p><div class="pts" id="pts" hidden></div><div class="tools"><button data-do="ptedit" id="pte" aria-pressed="false">${a.pts?.length ? 'Pontok szerkesztése' : 'Célpont hozzáadása'}</button><button data-do="pthere" id="pth" hidden>Mostani helyem felvétele</button><button data-do="hedit" id="hed" hidden>Házak szerkesztése</button></div><div class="two"><button class="btn" data-do="here">Hol vagyok?</button>${dest(a) ? `<a class="btn p" id="go" target="_blank" rel="noopener" href="${esc(navUrl(dest(a)))}">Odavezetés</a>` : ''}<button class="btn" data-do="sharemap">Megosztás</button></div><div class="hp" id="hp" hidden></div></div></div>`];
  },
  // Kapott javítás linkje olyan böngészőben, ahol nincsenek meg az adatok (például a Viber saját ablaka)
  javitas() { return ['Kapott házjavítás', '<p><b>Ebben az ablakban nincsenek meg a területeid.</b></p><p>Másold ki a teljes üzenetet, nyisd meg a Területek appot a kezdőképernyőről, és a Mentés lapon válaszd a „Kapott javítás beillesztése” gombot.</p>']; },
  mentes() {
    const hs = S.areas.filter(a => a.hj?.length); return ['Mentés és beállítások', `<h2>Biztonsági mentés</h2><p>${S.last ? `Utolsó mentés: ${show(S.last)}` : 'Még nem készült mentés ezen az eszközön.'}</p><p class="mut">Az adat csak ezen az eszközön van. Ha törlöd a böngésző webhelyadatait, vagy elvész a telefon, csak a mentésből állítható vissza. A fájlban nevek vannak, csak magadnak küldd. A képcsomagból betöltött képek nincsenek benne, ezért a teruletkepek.zip fájlt is őrizd meg.</p>
<div class="row"><button class="btn p" data-do="pack">Mentés készítése</button><button class="btn" data-do="pick">Visszaállítás fájlból</button></div><div id="packed"></div>${unsaved()}
<h2>Területképek</h2><p>${S.areas.filter(a => a.ph).length} területnek van képe, ${S.areas.filter(a => a.a4).length} nagy térképpel.</p><p class="mut">Válaszd ki a teruletkepek.zip fájlt, vagy jelölj ki több képet egyszerre. A fájlnév mondja meg, melyik területé: SZA01.jpg, nagy térképnél SZA36_A4.jpg. A nyilvántartás nem változik.</p><div class="row"><button class="btn" data-do="pics">Képek betöltése</button></div>
<h2>Területhatárok az élő térképhez</h2><p>${S.areas.filter(a => a.g).length} területnek van határa.</p><p class="mut">Válaszd ki a teruletek-hatarok.txt fájlt. A nyilvántartás és az általad szerkesztett célpontok nem változnak.</p><div class="row"><button class="btn" data-do="borders">Határok betöltése</button></div>
<h2>Házjavítások</h2><p>${hs.length ? `${hs.length} területen van javítás: ${[false, true].map(f => Terkep.countH(hs.filter(a => Terkep.inner(a.g || '') === f).flatMap(a => a.hj), f)).filter(Boolean).join(', ')}.` : 'Még nincs javítás.'}</p><p class="mut">Ha a javítás linkje nem ezt az appot nyitja meg, másold ki az üzenetet, és illeszd be itt. A lista a nyomtatott térképek frissítéséhez kell.</p><div class="row"><button class="btn" data-do="hpaste">Kapott javítás beillesztése</button>${hs.length ? '<button class="btn" data-do="hlist">Lista letöltése</button>' : ''}</div>
<h2>Excel</h2><p class="mut">Két munkalap: mostani állapot és teljes előzmény.</p><div class="row"><button class="btn" data-do="xlsx">Excel letöltése</button></div>
<h2>Mi számít bemunkálásnak?</h2><label class="ck"><input type="checkbox" id="mc" ${S.mCounts ? 'checked' : ''}>A csak meghívóval végzett munka (M, E, KM) is számít az 1 éves figyelésnél</label>
${S.log.some(e => e.s) ? `<h2>Korábbi változások</h2><details><summary>Már mentésben vannak (${S.log.filter(e => e.s).length})</summary>${logList(S.log.filter(e => e.s))}</details>` : ''}
<h2>Új terület</h2><div class="row"><button class="btn" data-do="newarea">Terület felvétele</button></div>`];
  }
};
const NONAME = 'Név nélkül', nm = e => e.n || NONAME;
const used = n => S.areas.some(a => a.q?.who === n || a.h.some(e => e.n === n));
const allNames = () => [...new Set([...S.people, ...S.areas.flatMap(a => a.h.map(e => e.n))].filter(Boolean))].sort((a, b) => a.localeCompare(b, 'hu'));
const num = a => a.id.replace(/^\D+0*/, '') || a.id;
// ---- Leltár: a félbehagyott jelölés megmarad, amíg nem rögzíted ----
let box = {town: '', has: new Set(), cmp: false};
function openBox(t) { let v = []; try { v = JSON.parse(localStorage.getItem('leltar:' + t)) || []; } catch {} box = {town: t, has: new Set(v.filter(i => find(i))), cmp: false}; }
const keepBox = () => { try { localStorage.setItem('leltar:' + box.town, JSON.stringify([...box.has])); } catch {} };
// be: bent van, pedig kint kellene lennie; ki: nincs bent, pedig kellene; found / gone: egy korábbi kérdés megoldódott
function judge(a) {
  const has = box.has.has(a.id), out = isOut(a), q = a.q?.t;
  if (has) return out ? (q === 'be' ? 'same' : 'be') : q === 'ki' ? 'found' : 'ok';
  return out ? (q === 'be' ? 'gone' : 'ok') : q === 'ki' ? 'same' : 'ki';
}
// Kedves, másolható üzenet egy hírnöknek az összes nyitott kérdéséről
function kindMsg(p) {
  const l = live().filter(a => a.q ? a.q.who === p : isLate(a) && last(a).n === p).sort(byId), be = l.filter(a => a.q?.t === 'be'), have = l.filter(a => !be.includes(a) && (!a.q || a.q.t === 'info') && isOut(a)), ki = l.filter(a => !be.includes(a) && !have.includes(a));
  const the = (x, up) => (up ? 'A' : 'a') + (/^[AÁEÉIÍOÓÖŐUÚÜŰ]/.test(x) ? 'z ' : ' ') + x, all = (k, f = a => a.id, up = true) => k.map((a, i) => (i ? i === k.length - 1 ? ' és ' : ', ' : '') + the(a.id, up && !i).slice(0, -a.id.length) + f(a)).join('');
  const w = p.split(/\s+/), f = w.length > 1 && !/né$/.test(w.at(-1)) ? w.at(-1) : '', out = [isGroup(p) ? 'Sziasztok!' : f ? `Szia ${f}!` : 'Szia!', 'Rendezem a területkártyákat, és a segítségedet kérném.'], n = k => k.length > 1;
  if (be.length) out.push(`${all(be)} már itt van nálam, de nincs felírva, mikor ${n(be) ? 'hoztad vissza őket' : 'hoztad vissza'}. Emlékszel rá nagyjából, és sikerült bemunkálni${n(be) ? ' őket' : ''}?`);
  if (have.length) out.push(`${all(have, a => `${a.id} (${show(last(a).o)})`)} nálad szerepel. ${n(have) ? 'Melyikkel vagy kész, és melyik kell még?' : 'Kész vagy vele, vagy szeretnéd még megtartani?'} Ha kell még, nyugodtan maradhat, csak szeretném pontosan vezetni.`);
  if (ki.length) out.push(`${all(ki)} ${n(ki) ? 'kártyákat' : 'kártyát'} nem találom. ${n(ki) ? 'Nem maradtak véletlenül nálad, vagy nem tudod, kinél lehetnek?' : 'Nem maradt véletlenül nálad, vagy nem tudod, kinél lehet?'}`);
  out.push('Köszönöm szépen!'); const own = l.filter(a => a.q && !/^(Mikor hozta vissza, és bemunkálta-e\?|Nála van-e még, vagy továbbadta valakinek\?)( \(\d{4}\.\d\d\.\d\d\. vissza van írva\.\))?$/.test(a.q.text));
  return {text: out.join(' '), own};
}
const GROUPS = ['Csoport', 'Gyülekezet'], isGroup = n => GROUPS.some(g => n.startsWith(g));
function question(a, k) {
  if (k === 'be') return {t: 'be', who: last(a).n, text: 'Mikor hozta vissza, és bemunkálta-e?'};
  const p = [...a.h].reverse().find(e => e.n && !isGroup(e.n)), l = last(a);
  if (!p) return {t: 'ki', who: '', text: l ? `Hol lehet a kártya? Az utolsó bejegyzés: ${l.n || 'név nélkül'}, ${show(l.b || l.o)}` : 'Hol lehet a kártya? Nincs rajta bejegyzés.'};
  return {t: 'ki', who: p.n, text: p === l ? `Nála van-e még, vagy továbbadta valakinek? (${show(p.b)} vissza van írva.)` : `Tud-e róla? Az utolsó bejegyzés: ${l.n || 'név nélkül'}, ${show(l.b || l.o)} Előtte ő volt az utolsó.`};
}
function verdict(l, t) {
  const g = {}; for (const a of l) (g[judge(a)] ??= []).push(a);
  const part = (k, title, sub) => g[k] ? `<h2>${title} (${g[k].length})</h2>${g[k].map(a => item(a, isOut(a) ? show(last(a).o) : show(lastReturn(a)), sub(a))).join('')}` : '';
  const ask = k => a => { const q = question(a, k); return (q.who ? q.who + ': ' : '') + q.text; }, n = ['ki', 'be', 'found', 'gone'].reduce((s, k) => s + (g[k]?.length || 0), 0);
  return `<div class="st"><b>${n ? `${n} változás` : 'Nincs új eltérés'}</b><p>${box.has.size} kártya van bent a ${l.length} közül. ${g.ok?.length || 0} egyezik a nyilvántartással.</p></div>
${box.has.size ? '' : '<div class="note"><b>Egy kártyát sem jelöltél be.</b> Biztosan üres a doboz?</div>'}
${part('ki', 'Bent kellene lennie, de nincs', ask('ki'))}${part('be', 'Bent van, de nincs visszaírva', ask('be'))}${part('found', 'Meglett, a kérdés lezárul', () => 'Eddig kerestük, most bent van.')}${part('gone', 'Mégis kint van, a kérdés lezárul', a => `${who(last(a))} viszi tovább.`)}${part('same', 'Már ismert kérdés, marad', a => (a.q.who ? a.q.who + ': ' : '') + a.q.text)}
<div class="row"><button class="btn" data-do="uncmp">Vissza a jelöléshez</button><button class="btn p" data-do="fix">Leltár rögzítése</button></div>`;
}
// Egy emberhez tartozó kártyák: tényleg nála / bent van, de nincs visszaírva / elveszett, őt kell kérdezni
const holds = n => { const l = live(), mine = l.filter(a => isOut(a) && nm(last(a)) === n); return {out: mine.filter(really), odd: mine.filter(a => !really(a)), lost: l.filter(a => a.q?.t === 'ki' && a.q.who === n && !isOut(a))}; };
function folk() {
  const q = ui.pq.trim().toLocaleLowerCase('hu');
  const l = [...allNames(), ...(S.areas.some(a => isOut(a) && !last(a).n) ? [NONAME] : [])].map(n => [n, holds(n)])
    .filter(([n, c]) => (!q || n.toLocaleLowerCase('hu').includes(q)) && (q || ui.who || c.out.length || c.odd.length || c.lost.length)).sort(([a], [b]) => a.localeCompare(b, 'hu'));
  const cards = l.reduce((s, [, c]) => s + c.out.length, 0);
  return `<p class="mut">${l.length} név, összesen ${cards} kint lévő terület</p>` + list(l, ([n, c]) => { const late = c.out.filter(isLate).length;
    return `<button class="it pp" data-go="p/${esc(n)}">${face(n)}<span><b>${esc(n)}</b><span class="mut">${c.out.length ? c.out.sort(byId).map(a => esc(a.id)).join(', ') : 'Most nincs nála terület'}</span>${late || c.odd.length || c.lost.length ? '<br>' : ''}${late ? `<span class="tag l">${late} késik</span>` : ''}${c.odd.length ? `<span class="tag y">${c.odd.length} nincs visszaírva</span>` : ''}${c.lost.length ? `<span class="tag y">${c.lost.length} keresett</span>` : ''}</span><strong>${c.out.length || ''}</strong></button>`; }, 'Nincs ilyen név.');
}
const logList = l => [...l].reverse().map(e => { const b = `<span class="t"><b>${esc(e.x)}</b><span class="mut">${show(e.t.slice(0, 10)).slice(5)} ${e.t.slice(11)}</span></span>${e.d.map(d => `<span class="mut ln">${esc(d)}</span>`).join('')}`; return e.a && find(e.a) ? `<button class="it" data-go="t/${esc(e.a)}">${b}</button>` : `<div class="it">${b}</div>`; }).join('');
function unsaved() {
  const l = S.log.filter(e => !e.s), old = S.changes - l.length;
  if (!S.changes) return S.last ? '<p>Azóta nem változott semmi.</p>' : '';
  return `<details open><summary>${S.changes} változás az utolsó mentés óta</summary>${logList(l)}${old > 0 ? `<p class="mut">${l.length ? 'És még ' : ''}${old} korábbi változás, amelyről nincs feljegyzés, mert a napló előtt történt.</p>` : ''}</details>`;
}
function results() {
  const q = ui.q.trim().toLocaleLowerCase('hu'), has = s => (s || '').toLocaleLowerCase('hu').includes(q);
  let l = S.areas.filter(a => (!ui.town || a.town === ui.town) && (!ui.st || (!a.off && (ui.st === 'kul' ? outer(a) : ui.st === 'be' ? inside(a) : really(a))))).sort(byId);
  const cur = l.filter(a => !q || has(a.id) || has(a.town) || (isOut(a) && has(last(a).n)));
  const old = q ? l.filter(a => !cur.includes(a) && a.h.some(e => has(e.n))) : [];
  const f = a => item(a, a.town, where(a));
  return `<p class="mut">${cur.length} terület</p>${list(cur, f, 'Nincs most ilyen terület vagy név.')}${old.length ? `<h2>Korábban járt nála</h2>${old.map(f).join('')}` : ''}`;
}
let shown = '', counted = false; const pos = {};
const calm = () => matchMedia('(prefers-reduced-motion:reduce)').matches;
function render() {
  const h = route() || 'home', [v, ...r] = h.split('/'), arg = r.join('/');
  if (v === 'javitas' && takeHomes(r)) return render();
  const [t, html] = (Object.hasOwn(views, v) ? views[v] : views.home)(arg), same = shown === h, y = scrollY, back = /^([tp]|leltar|terkep)\//.test(shown) && !same ? pos[h] : 0;
  if (!same) pos[shown] = y;
  map?.remove(); map = null;
  $('ttl').textContent = t; $('m').innerHTML = html; $('back').hidden = ['home', 'keres', 'emberek', 'kerdes', 'mentes'].includes(v);
  const tab = {t: 'keres', terkep: 'keres', leltar: 'kerdes', p: 'emberek', k: 'home', l: 'home'}[v] || v;
  for (const a of $('nav').children) a.classList.toggle('on', a.hash === '#' + tab);
  $('names').innerHTML = allNames().map(n => `<option value="${esc(n)}">`).join('');
  scrollTo(0, same ? y : back || 0); shown = h; if (v !== 'mentes') pack = null;
  for (const e of document.querySelectorAll('.chips [aria-pressed=true]')) e.parentNode.scrollLeft = e.offsetLeft - 90;
  const ar = ['t', 'terkep'].includes(v) && find(arg); document.body.classList.toggle('mapv', v === 'terkep' && !!ar?.g);
  if (ar?.g) {
    const full = v === 'terkep', inc = full && incoming?.id === ar.id ? incoming.l : null; incoming = null; const now = map = Terkep.mount($(full ? 'map' : 'mini'), {g: ar.g, still: !full, homes: {marks: ar.hj || [], ready() { if (!full || now !== map) return; $('hed').hidden = false; if (Terkep.inner(ar.g)) $('hed').textContent = 'Társasházak szerkesztése'; if (inc) editHomes(ar, inc); }}, ...(full && {pts: spots(ar), list: $('pts'), go: $('go'), edit: ptEdit(ar.id)}), dest: full && /^-?\d/.test(dest(ar)) ? dest(ar).split(',').map(Number) : null, status(k, t) { const w = $('wh'); if (w) { w.className = 'where ' + k; w.textContent = t; } }});
    if (full) Terkep.granted().then(y => { if (y && now === map) map.locate(); });
  }
  thumbs();
  if (v === 't') loadPhoto(arg);
  if (v === 'home' && S.areas.length && !counted) { counted = true; if (!calm()) countUp(); }
}
function countUp() {
  const t0 = performance.now(), els = [...document.querySelectorAll('[data-n]')];
  const f = t => { const k = Math.min(1, (t - t0) / 700), e = 1 - (1 - k) ** 3; for (const x of els) x.textContent = Math.round(x.dataset.n * e); if (k < 1) requestAnimationFrame(f); };
  requestAnimationFrame(f); setTimeout(() => els.forEach(x => x.textContent = x.dataset.n), 900);
}
// Lapváltás: a megkoppintott kártya nő ki a részletes lappá, visszafelé pedig vissza
function travel() {
  const to = route(), id = [to, shown].find(x => x.startsWith('t/'))?.slice(2);
  if (!document.startViewTransition || calm() || !id || document.hidden) return render();
  const el = () => { const q = CSS.escape(id), e = shown.startsWith('t/') ? document.querySelector('.hero') : document.querySelector(`[data-tile="${q}"],.sw[data-id="${q}"] .cv`); if (!e) return; const r = e.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight ? e : null; };
  const a = el(); if (a) a.style.viewTransitionName = 'kartya';
  const t = document.startViewTransition(() => { render(); const b = el(); if (b) { b.style.viewTransitionName = 'kartya'; t2 = b; } }); let t2;
  t.finished.finally(() => { if (t2) t2.style.viewTransitionName = ''; }); t.ready.catch(() => {});
}
// Kis képek: csak akkor töltődnek, amikor a kártya a képernyőre ér
const shrink = async (blob, size, q) => {
  const b = await createImageBitmap(blob, {imageOrientation: 'from-image'}), k = Math.min(1, size / Math.max(b.width, b.height)), c = document.createElement('canvas');
  c.width = Math.max(1, b.width * k); c.height = Math.max(1, b.height * k); const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(b, 0, 0, c.width, c.height); b.close();
  return new Promise(r => c.toBlob(r, 'image/jpeg', q));
};
const put = (el, b, alt) => { const im = new Image(); im.alt = alt; im.onload = () => URL.revokeObjectURL(im.src); im.src = URL.createObjectURL(b); el.replaceChildren(im); };
const eye = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) { eye.unobserve(e.target); thumb(e.target).catch(() => {}); } }, {rootMargin: '300px'});
async function thumb(el) {
  const id = el.dataset.ph; let b = await read('photos', s => s.get('kis:' + id));
  if (!b) { const full = await read('photos', s => s.get(id)); if (!full) return; b = await shrink(full, 320, .8); write((_, p) => p.put(b, 'kis:' + id)).catch(() => {}); }
  if (el.isConnected) put(el, b, '');
}
function thumbs() { eye.disconnect(); for (const e of document.querySelectorAll('.card .cv[data-ph]')) eye.observe(e); }
// Megosztható kép: a teljes kártyafotó, alatta szám, település és útvonal-QR. Név soha nem kerül rá.
async function poster(a, blob, date) {
  const b = await createImageBitmap(blob), W = Math.min(2600, Math.max(1000, b.width)), H = Math.round(b.height * W / b.width), u = W / 1000, bar = Math.round(230 * u), c = document.createElement('canvas');
  c.width = W; c.height = H + bar; const g = c.getContext('2d'); await document.fonts.load('700 40px BarlowC', 'Űő'); await document.fonts.load('500 40px Barlow', 'Űő');
  g.drawImage(b, 0, 0, W, H); g.fillStyle = '#0d3b52'; g.fillRect(0, H, W, bar); g.fillStyle = '#fff'; g.textBaseline = 'alphabetic';
  g.font = `700 ${118 * u}px BarlowC, sans-serif`; g.fillText(a.id, 40 * u, H + 122 * u); g.font = `500 ${46 * u}px Barlow, sans-serif`; g.fillText(a.town, 42 * u, H + 186 * u);
  if (date) { g.font = `700 ${118 * u}px BarlowC, sans-serif`; const x = 40 * u + g.measureText(a.id).width + 44 * u; g.font = `500 ${34 * u}px Barlow, sans-serif`; g.fillText('Kiadva', x, H + 74 * u); g.font = `700 ${50 * u}px BarlowC, sans-serif`; g.fillText(show(date), x, H + 122 * u); }
  if (dest(a)) try {
    const q = qrcode(0, 'M'); q.addData(navUrl(dest(a))); q.make(); const n = q.getModuleCount(), m = Math.floor(200 * u / (n + 8)), size = m * (n + 8), x = W - size - 15 * u, y = H + (bar - size) / 2;
    g.fillStyle = '#fff'; g.fillRect(x, y, size, size); g.fillStyle = '#000'; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (q.isDark(i, j)) g.fillRect(Math.round(x) + (j + 4) * m, Math.round(y) + (i + 4) * m, m, m);
    g.fillStyle = '#fff'; g.font = `500 ${34 * u}px Barlow, sans-serif`; g.textAlign = 'right'; g.fillText('Útvonal', x - 24 * u, H + 105 * u); g.fillText('a kódban', x - 24 * u, H + 148 * u);
  } catch { /* túl hosszú link: QR nélkül megy */ }
  b.close(); return new Promise(r => c.toBlob(r, 'image/jpeg', .9));
}
const area = () => find(route().split('/').slice(1).join('/'));
async function loadPhoto(id) {
  const a = find(id); photo = null; if (!a?.ph && !a?.a4) return; const now = photo = {};
  if (a.a4) { const b = await read('photos', s => s.get('a4:' + id)), el = document.querySelector('.big4'); if (!b || photo !== now) return; if (el) put(el, b, `${id} nagy térkép`); now.full4 = b; }
  const b = await read('photos', s => s.get(id)); if (photo !== now) return;
  if (b) {
  const el = document.querySelector('.hero .cv'); if (el) put(el, b, `${id} területkártya`);
  now.full = b; now.share = await poster(a, b);
  }
  if (now.full4) now.share4 = await poster(a, now.full4);
}
let undo = null, tt;
function toast(msg, back) { const t = $('toast'); t.firstChild.textContent = msg; undo = back || null; t.lastChild.hidden = !back; t.style.display = 'flex'; clearTimeout(tt); tt = setTimeout(() => t.style.display = 'none', back ? 9000 : 5000); }
// Terület módosítása visszavonási lehetőséggel
async function change(a, fn, msg) {
  const old = structuredClone(a); fn(a); sortH(a); const [x, d] = diff(old, a); if (!x) { S.areas[S.areas.indexOf(a)] = old; render(); return toast('Nem változott semmi.'); }
  const k = note(x, d, a.id); if (await save()) { const was = isOut(old), now = isOut(a); render(); navigator.vibrate?.(18); if (was !== now) document.querySelector('.hero')?.classList.add(now ? 'thump' : 'drop'); toast(msg, async () => { S.areas[S.areas.findIndex(x => x.id === old.id)] = old; unnote(k); await save(); render(); toast('Visszavonva.'); }); return true; }
}
// Két állapot különbsége a naplóhoz: [cím, részletek]
const line = e => `${who(e)}: ${show(e.o) || '–'} → ${show(e.b) || (e.o ? 'kint' : '–')}${e.w === false ? ', nem munkálta be' : ''}`;
function diff(x, y) {
  const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b), gone = [...x.h], came = [];
  for (const e of y.h) { const i = gone.findIndex(g => eq(g, e)); if (i < 0) came.push(e); else gone.splice(i, 1); }
  const [p] = gone, [n] = came, d = []; let t = '';
  if (gone.length === 1 && came.length === 1) {
    if (p.o && !p.b && n.b && p.o === n.o && p.n === n.n) { t = 'visszavéve'; d.push(line(n)); }
    else { t = 'bejegyzés javítva'; d.push('Előtte: ' + line(p), 'Most: ' + line(n)); }
  } else if (n) { t = n.o && !n.b ? 'kiadva' : 'bejegyzés pótolva'; d.push(line(n)); }
  else if (p) { t = 'bejegyzés törölve'; d.push(line(p)); }
  if (outer(x) !== outer(y)) t ||= outer(y) ? 'külterületnek jelölve' : 'már nem külterület';
  if (!eq(x.pts || [], y.pts || [])) { t ||= 'célpontjai módosítva'; const s = a => new Set((a.pts || []).map(p => p[2])), X = s(x), Y = s(y), plus = [...Y].filter(n => !X.has(n)), minus = [...X].filter(n => !Y.has(n)); if (plus.length) d.push('Új: ' + plus.join('; ')); if (minus.length) d.push('Kikerült: ' + minus.join('; ')); }
  if (!eq(x.hj || [], y.hj || [])) { const f = Terkep.inner(y.g || ''); t ||= f ? 'társasházai javítva' : 'házai javítva'; d.push('Előtte: ' + (Terkep.countH(x.hj || [], f) || 'nincs javítás'), 'Most: ' + (Terkep.countH(y.hj || [], f) || 'nincs javítás')); }
  if (x.loc !== y.loc) { t ||= y.loc ? (x.loc ? 'kiindulópont módosítva' : 'kiindulópont megadva') : 'kiindulópont törölve'; d.push(...(x.loc ? ['Előtte: ' + x.loc] : []), ...(y.loc ? ['Most: ' + y.loc] : [])); }
  if (!!x.off !== !!y.off) t ||= y.off ? 'megszűntnek jelölve' : 'visszaállítva';
  if (x.q && !y.q) { t ||= 'kérdés lezárva'; d.push(`Lezárt kérdés: ${x.q.who ? x.q.who + ': ' : ''}${x.q.text}`); }
  return t ? [`${y.id} ${t}`, d] : ['', []];
}
const sortH = a => { a.h = a.h.map((e, i) => [e, i]).sort(([x, i], [y, j]) => (x.o || x.b || '').localeCompare(y.o || y.b || '') * ((x.o || x.b) && (y.o || y.b) ? 1 : 0) || i - j).map(p => p[0]); };

// Párbeszéd: mezők -> ok(értékek) hibaszöveget ad vissza, vagy semmit
function ask(title, body, okText, ok) {
  const d = $('dlg'); d.innerHTML = `<form><h2>${esc(title)}</h2>${body}<p class="err" role="alert"></p><div class="row"><button type="button" class="btn" value="no">Mégse</button><button class="btn p">${esc(okText)}</button></div></form>`;
  const f = d.firstChild; f.querySelector('[value=no]').onclick = () => d.close();
  f.onsubmit = async ev => { ev.preventDefault(); const e = await ok(Object.fromEntries(new FormData(f)), f); if (e) f.querySelector('.err').textContent = e; else d.close(); };
  pickName(f); if (f.querySelector('#nl')) { f.tabIndex = -1; f.setAttribute('autofocus', ''); } // ne a billentyűzet jöjjön fel elsőre, hanem a névlista látsszon
  d.showModal(); return f;
}
// Kiadás után: dátum, kép és térkép egy üzenetben. Név nem kerül bele. A kép előre elkészül, mert megosztani csak közvetlenül koppintásra lehet.
async function sendCard(id, title, closed) {
  const a = find(id), d = $('dlg'), o = last(a)?.o || '', big = a.a4 && (outer(a) || !a.ph), key = big ? 'a4:' + id : id, has = a.a4 || a.ph;
  const text = [`${id} – ${a.town}`, o && `Kiadva: ${show(o)}`, a.g ? `Térkép: ${mapLink(a)}` : dest(a) ? `Útvonal: ${navUrl(dest(a))}` : ''].filter(Boolean).join('\n'), what = [has && (big ? 'a nagy térkép képe' : 'a kártya képe'), o && 'a kiadás dátuma', (a.g || dest(a)) && (a.g ? 'az élő térkép linkje' : 'az útvonal linkje')].filter(Boolean);
  d.innerHTML = `<form><h2>${esc(title)}</h2><p>Egy üzenetben megy: ${what.join(', ').replace(/, ([^,]*)$/, ' és $1')}. Név nem kerül bele.</p>${has ? '<div class="sendpic" aria-hidden="true"></div>' : ''}<p class="mut">Ha a kép mellől hiányzik a szöveg, illeszd be: a vágólapra is kimásolom.</p><div class="row"><button type="button" class="btn" value="no">Most nem</button><button class="btn p" ${has ? 'disabled' : ''}>${has ? 'Kép készül…' : 'Küldés a hírnöknek'}</button></div></form>`;
  const f = d.firstChild, b = f.querySelector('.p'); let pic = null, url = '';
  f.querySelector('[value=no]').onclick = () => d.close();
  d.addEventListener('close', () => { if (url) URL.revokeObjectURL(url); closed?.(); }, {once: true});
  f.onsubmit = ev => {
    ev.preventDefault(); const copied = navigator.clipboard?.writeText(text).then(() => true, () => false) || Promise.resolve(false), fn = id + (big ? '_A4' : '') + '.jpg';
    send({...(pic && {files: [new File([pic], fn, {type: 'image/jpeg'})]}), title: `${id} – ${a.town}`, text}, async () => { if (pic) download(pic, fn); const c = await copied; closed = null; d.close(); toast((pic ? 'A kép a letöltések közé került. ' : '') + (c ? 'A szöveget a vágólapra másoltam.' : 'A szöveget nem sikerült a vágólapra másolni.')); }, () => d.close());
  };
  d.showModal(); if (!has) return;
  try { const raw = await read('photos', s => s.get(key)); if (raw) pic = await poster(a, raw, o); } catch { /* kép nélkül is elküldhető */ }
  if (!f.isConnected) return; const el = f.querySelector('.sendpic');
  if (pic) { url = URL.createObjectURL(pic); const im = new Image(); im.alt = ''; im.src = url; el.replaceChildren(im); } else { el.remove(); toast('A képet nem sikerült elkészíteni, csak a szöveg megy.'); }
  b.disabled = false; b.textContent = 'Küldés a hírnöknek';
}
// Házak javítása: a megkezdett munka az eszközön marad, a kapott javítást előbb átnézed
let incoming = null;
const hkey = id => 'hazjavitas-sajat:' + id, hdraft = id => { try { return Terkep.cleanH(JSON.parse(localStorage.getItem(hkey(id)))); } catch { return []; } }, hkeep = (id, l) => { try { l ? localStorage.setItem(hkey(id), JSON.stringify(l)) : localStorage.removeItem(hkey(id)); } catch { /* piszkozat nélkül is megy */ } };
function takeHomes(r) {
  const a = find(r.slice(1).join('/')); if (!S.areas.length) return false; let l = Terkep.unpackH(r[0] || ''); history.replaceState(null, '', a?.g ? '#terkep/' + encodeURIComponent(a.id) : '#home');
  if (!a?.g) { setTimeout(() => toast('Ehhez a javításhoz nincs területed vagy betöltött határod.')); return true; }
  const ring = Terkep.decode(a.g); l = l.filter(p => Terkep.away(ring, p) < 300); if (!l.length) setTimeout(() => toast('A javítás üres vagy hiányos. Kérd el újra.')); else if (JSON.stringify(Terkep.mergeH(a.hj || [], l)) === JSON.stringify(a.hj || [])) setTimeout(() => toast('Ezek a javítások már át vannak vezetve.')); else incoming = {id: a.id, l}; return true;
}
async function saveHomes(id, l) {
  const a = find(id), old = structuredClone(a), show2 = () => { if (route() === 'terkep/' + id) map?.setHomes(find(id).hj || []); else render(); };
  if (l.length) a.hj = Terkep.cleanH(l); else delete a.hj; const [x, d] = diff(old, a); if (!x) { S.areas[S.areas.indexOf(a)] = old; return toast('Nem változott semmi.'); } const k = note(x, d, id);
  if (!await save()) return false; toast('Házak elmentve.', async () => { S.areas[S.areas.findIndex(y => y.id === id)] = old; unnote(k); await save(); show2(); toast('Visszavonva.'); });
}
function editHomes(a, inc) {
  const id = a.id, d = inc ? null : hdraft(id), marks = inc ? Terkep.mergeH(a.hj || [], inc) : d.length ? d : a.hj || [];
  if (map.editHomes({panel: $('hp'), marks, empty: true, fresh: inc, okText: inc ? 'Átvezetem' : 'Mentés', intro: inc ? `Érkezett: ${Terkep.countH(inc, Terkep.inner(a.g))}. Kék ${Terkep.inner(a.g) ? 'keret' : 'karika'} jelzi őket. Koppintva módosíthatod, aztán vezesd át.` : '', draft: inc ? null : l => hkeep(id, l), cancel: () => hkeep(id), ok: async l => { if (await saveHomes(id, l) === false) return false; hkeep(id); }}) && d?.length) toast('Folytathatod, ahol abbahagytad.');
}
// Célpontok szerkesztése a térképen: a térkép nem töltődik újra, csak a pontok
async function savePts(id, l, msg) {
  const a = find(id), old = structuredClone(a), show2 = () => { if (route() === 'terkep/' + id) map?.setPoints(spots(find(id))); else render(); };
  a.pts = Terkep.clean(l); a.pe = true; const [x, d] = diff(old, a); if (!x) { S.areas[S.areas.indexOf(a)] = old; return show2(); } const k = note(x, d, id);
  if (!await save()) return; show2(); toast(msg, async () => { S.areas[S.areas.findIndex(y => y.id === id)] = old; unnote(k); await save(); show2(); toast('Visszavonva.'); });
}
const ptEdit = id => { const all = () => find(id).pts || [], at = p => all().findIndex(q => q[0] === p[0] && q[1] === p[1] && q[2] === p[2]), field = v => `<label for="ptn">A pont neve</label><input id="ptn" name="n" maxlength="40" autocomplete="off" value="${esc(v)}"><p class="mut">Akivel megosztod, ezt látja. Ne írj bele nevet, inkább azt, miről ismerhető fel: „sárga ház a dűlő végén”.</p>`; return {
  add(c) { if (all().length >= Terkep.MAX - 1) return toast(`Egy területhez legfeljebb ${Terkep.MAX - 1} pont adható.`); if ($('dlg').open) return; ask('Új célpont', field(''), 'Hozzáadás', v => { if (!v.n.trim()) return 'Adj nevet a pontnak.'; savePts(id, [...all(), [...c, v.n]], 'Pont hozzáadva.'); }); },
  move(p, c) { const i = at(p); savePts(id, all().map((q, j) => j === i ? [...c, q[2]] : q), 'Pont áthelyezve.'); },
  open(p) {
    const i = at(p); if (i < 0) return;
    const f = ask(`${i + 1}. pont`, field(p[2]) + `<div class="row">${i ? '<button type="button" class="btn" id="ptf">Legyen az első</button>' : ''}<button type="button" class="btn d" id="ptd">Törlés</button></div>`, 'Mentés', v => { if (!v.n.trim()) return 'Adj nevet a pontnak.'; savePts(id, all().map((q, j) => j === i ? [q[0], q[1], v.n] : q), 'Pont elmentve.'); });
    f.querySelector('#ptd').onclick = () => { $('dlg').close(); savePts(id, all().filter((_, j) => j !== i), 'Pont törölve.'); };
    if (i) f.querySelector('#ptf').onclick = () => { $('dlg').close(); savePts(id, [p, ...all().filter((_, j) => j !== i)], 'Mostantól ez az első pont.'); };
  }}; };
const fName = v => `<label for="n">Kinél</label><input id="n" name="n" autocomplete="off" autocapitalize="words" placeholder="Keresés vagy új név" value="${esc(v)}"><div class="names" id="nl" ${v ? 'hidden' : ''}></div>`;
// Névválasztó: a böngésző saját ajánlója telefonon megbízhatatlan. Koppintásra kitölt, gépelésre szűr.
const bare = s => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
function pickName(f) {
  const i = f.querySelector('#n'), l = f.querySelector('#nl'); if (!l) return; const all = allNames().filter(n => n !== NONAME), out = {}; for (const a of live()) if (really(a) && last(a).n) out[last(a).n] = (out[last(a).n] || 0) + 1;
  const draw = () => {
    const q = all.includes(i.value) ? '' : bare(i.value), hit = all.filter(n => !q || bare(n).split(/\s+/).some((_, k, w) => w.slice(k).join(' ').startsWith(q)) || bare(n).includes(q));
    l.innerHTML = hit.map(n => `<button type="button" data-n="${esc(n)}" aria-pressed="${n === i.value}"><span>${esc(n)}</span>${out[n] ? `<small>${out[n]} van nála</small>` : ''}</button>`).join('') || (q ? '<p class="mut">Nincs ilyen név a listában. Új névként kerül be.</p>' : ''); l.hidden = !l.innerHTML;
  };
  l.onclick = e => { const b = e.target.closest('button'); if (!b) return; i.value = b.dataset.n; l.hidden = true; f.querySelector('.err').textContent = ''; };
  i.oninput = i.onclick = draw; if (!l.hidden) draw();
}
const fDate = (k, t, v) => `<label for="${k}">${t}</label><input id="${k}" name="${k}" type="date" value="${esc(v)}">`;
const fMark = v => `<label for="mk">Jel</label><select id="mk" name="m">${Object.entries(MARKS).map(([k, t]) => `<option value="${k}" ${k === (v || '') ? 'selected' : ''}>${t}</option>`).join('')}</select>`;
const fWork = v => `<label class="ck"><input type="checkbox" name="w" ${v ? 'checked' : ''}>Bemunkálta</label>`;
const future = (...d) => d.some(x => x > today()) ? 'A dátum nem lehet a jövőben.' : '';

const same = (a, b) => a.toLocaleLowerCase('hu') === b.toLocaleLowerCase('hu');
const person = () => route().split('/').slice(1).join('/');
const acts = {
  newp() {
    ask('Új hírnök', '<label for="pn">Név</label><input id="pn" name="n" autocomplete="off">', 'Felvétel', async v => {
      const n = v.n.trim().replace(/\s+/g, ' '), e = allNames().find(x => same(x, n)); if (!n || n === NONAME) return 'Írd be a nevét.'; if (e) return `Már van ilyen hírnök: ${e}.`;
      S.people.push(n); note(`Új hírnök: ${n}`); if (await save()) { location.hash = 'p/' + encodeURIComponent(n); toast(`${n} felvéve.`); }
    });
  },
  ren() {
    const old = person(); let sure = '';
    ask('Név átírása', `<p class="mut">Az összes bejegyzésben átíródik.</p><label for="pn">Új név</label><input id="pn" name="n" autocomplete="off" value="${esc(old)}">`, 'Átírás', async v => {
      const n = v.n.trim().replace(/\s+/g, ' '), e = allNames().find(x => x !== old && same(x, n)); if (!n || n === NONAME) return 'Írd be az új nevet.'; if (n === old) return 'Ez a mostani neve.';
      if (e && sure !== n) { sure = n; return `Már van ${e} nevű hírnök. Ha ugyanaz az ember, nyomd meg újra az Átírás gombot, és összevonom őket.`; }
      const to = e || n;
      const hit = S.areas.filter(a => a.q?.who === old || a.h.some(x => x.n === old));
      await bulk(() => { for (const a of S.areas) { for (const x of a.h) if (x.n === old) x.n = to; if (a.q?.who === old) a.q.who = to; } S.people = [...new Set(S.people.map(x => x === old ? to : x))]; }, `${old} mostantól: ${to}`, () => location.replace('#emberek'), hit.length ? ['Érintett területek: ' + hit.sort(byId).map(a => a.id).join(', ')] : []);
      location.replace('#p/' + encodeURIComponent(to));
    });
  },
  async delp() { const n = person(); await bulk(() => { S.people = S.people.filter(x => x !== n); }, `${n} törölve.`); location.replace('#emberek'); },
  nums() {
    const f = $('nums'), l = live().filter(a => a.town === box.town), bad = [];
    for (const [s, a, b] of f.value.matchAll(/(\d+)(?:\s*[-–]\s*(\d+))?/g)) for (let i = +a; i <= Math.min(+(b || a), +a + 500); i++) { const x = l.find(x => +num(x) === i); if (x) box.has.add(x.id); else bad.push(i); }
    keepBox(); render(); if (bad.length) toast(`Nincs ilyen számú terület: ${bad.slice(0, 10).join(', ')}`);
  },
  unbox() { box.has.clear(); keepBox(); render(); },
  cmp() { box.cmp = true; render(); scrollTo(0, 0); }, uncmp() { box.cmp = false; render(); },
  async fix() {
    const t = box.town, l = live().filter(a => a.town === t); let n = 0;
    const names = {ki: 'Nincs meg', be: 'Bent van, nincs visszaírva', found: 'Meglett', gone: 'Mégis kint van'}, more = Object.entries(names).map(([k, x]) => [x, l.filter(a => judge(a) === k).map(a => a.id)]).filter(([, i]) => i.length).map(([x, i]) => `${x}: ${i.join(', ')}`);
    await bulk(() => { for (const a of l) { const k = judge(a); if (k === 'be' || k === 'ki') { a.q = question(a, k); n++; } else if (k === 'found' || k === 'gone') delete a.q; } S.inv[t] = today(); }, `${t}: leltár rögzítve.`, null, more.length ? more : ['Nem volt új eltérés.']);
    try { localStorage.removeItem('leltar:' + t); } catch {} box = {town: '', has: new Set(), cmp: false}; location.replace(n ? '#kerdes' : '#leltar');
  },
  give(a) {
    const id = a.id; ask(`${a.id} kiadása`, fName('') + fDate('o', 'Elvitte', today()) + fMark(''), 'Kiadás', v => {
      if (!v.n.trim()) return 'Írd be, ki viszi el.'; if (!v.o) return 'Add meg a dátumot.';
      if (v.o < lastReturn(a)) return `Korábbi, mint az utolsó visszahozatal (${show(lastReturn(a))}).`;
      if (future(v.o)) return future(v.o);
      const msg = `${id} kiadva: ${v.n.trim()}`; change(a, a => { a.h.push({n: v.n.trim(), m: v.m, o: v.o, b: ''}); if (a.q) delete a.q; }, msg).then(ok => { if (!ok) return; const back = undo; sendCard(id, `${id} kiadva`, () => { if (isOut(find(id))) toast(msg, back); }); });
    });
  },
  ret(a) {
    const e = last(a);
    ask(`${a.id} visszavétele`, `<p>${esc(who(e))}, elvitte ${show(e.o)}</p>` + fDate('b', 'Visszahozta', a.q?.t === 'be' ? '' : today()) + fWork(true) + fMark(e.m), 'Visszavétel', v => {
      if (!v.b) return 'Add meg a dátumot.'; if (v.b < e.o) return 'Korábbi, mint az elvitel dátuma.'; if (future(v.b)) return future(v.b);
      change(a, a => { const l = last(a); l.b = v.b; l.m = v.m; if (v.w) delete l.w; else l.w = false; delete a.q; }, `${a.id} visszavéve.`);
    });
  },
  edit(a, el) { entry(a, +el.dataset.i); }, add(a) { entry(a, -1); },
  found(a) { change(a, a => { delete a.q; }, `${a.id}: tisztázva.`); },
  reopen(a) { change(a, a => { last(a).b = ''; delete last(a).w; delete a.q; }, `${a.id} újra kint: ${last(a).n}`); },
  off(a) { change(a, a => { if (a.off) delete a.off; else a.off = true; }, a.off ? `${a.id} visszaállítva.` : `${a.id} megszűntként jelölve.`); },
  zoom4(a) { acts.zoom(a, null, photo?.full4); },
  zoom(a, _, big) {
    if (!big && !a.ph) return acts.img(); if (!(big ||= photo?.full)) return;
    const v = $('view'); v.className = ''; v.innerHTML = '<img alt="Területkártya nagyban"><button>Bezárás</button>'; const im = v.firstChild; im.src = URL.createObjectURL(big);
    // Koppintásra a megérintett pont körül nagyít
    im.onclick = e => { const b = im.getBoundingClientRect(), k = Math.min(b.width / im.naturalWidth, b.height / im.naturalHeight), w = im.naturalWidth * k, h = im.naturalHeight * k, x = (e.clientX - b.left - (b.width - w) / 2) / w, y = (e.clientY - b.top - (b.height - h) / 2) / h; if (v.classList.toggle('z')) v.scrollTo(x * im.offsetWidth - innerWidth / 2, y * im.offsetHeight - innerHeight / 2); }; v.lastChild.onclick = () => v.close(); v.onclose = () => { URL.revokeObjectURL(im.src); v.innerHTML = ''; }; v.showModal();
  },
  kul(a) { change(a, a => { const v = !outer(a); if (v === OUTER.has(a.id)) delete a.k; else a.k = v; }, `${a.id}: ${outer(a) ? 'már nem külterület' : 'külterület'}.`); },
  pics() { $('fpics').value = ''; $('fpics').click(); },
  img() { $('fimg').value = ''; $('fimg').click(); },
  delimg(a) { ask('Törlöd a képet?', `<p>${esc(a.id)} fényképe végleg törlődik erről az eszközről.</p>`, 'Törlés', async () => { delete a.ph; note(`${a.id} képe törölve`, [], a.id); await save(p => { p.delete(a.id); p.delete('kis:' + a.id); }); render(); }); },
  sendcard(a) { sendCard(a.id, `${a.id} elküldése`); },
  share4(a) { acts.share(a, null, 'share4'); },
  share(a, _, key = 'share') {
    const pic = photo?.[key], fn = a.id + (key === 'share4' ? '_A4' : '') + '.jpg'; if (!pic) return toast('A kép még töltődik, próbáld újra.');
    send({files: [new File([pic], fn, {type: 'image/jpeg'})], title: `${a.id} – ${a.town}`, text: `${a.id} – ${a.town}` + (a.g ? `\nTérkép: ${mapLink(a)}` : a.loc ? `\nÚtvonal: ${navUrl(a.loc)}` : '')}, () => download(pic, fn));
  },
  here() { map?.locate(); },
  ptedit(a, b) { const on = b.getAttribute('aria-pressed') !== 'true'; b.setAttribute('aria-pressed', on); b.textContent = on ? 'Kész' : a.pts?.length ? 'Pontok szerkesztése' : 'Célpont hozzáadása'; $('pth').hidden = !on; map.setEditing(on); if (on) toast('Új pont: nyomd hosszan a térképet. Áthelyezés: húzd arrébb a pontot. Név vagy törlés: koppints rá.'); },
  hedit(a) { if ($('pte').getAttribute('aria-pressed') === 'true') acts.ptedit(a, $('pte')); editHomes(a); },
  hpaste() { ask('Kapott javítás', '<label for="hp1">Illeszd be a teljes üzenetet</label><input id="hp1" name="t" autocomplete="off">', 'Megnyitás', v => { const m = v.t.match(/#javitas\/([\w.-]+\/[^\s]+)/); if (!m) return 'Ebben nincs javítás. Másold ki a teljes üzenetet.'; setTimeout(() => location.hash = 'javitas/' + m[1]); }); },
  hlist() { download(new Blob([JSON.stringify({app: 'teruletek-hazjavitas', date: today(), areas: Object.fromEntries(S.areas.filter(a => a.hj?.length).map(a => [a.id, a.hj]))})], {type: 'text/plain'}), 'hazjavitasok.txt'); toast('A hazjavitasok.txt a letöltések közé került.'); },
  pthere(a) { const h = map?.here(); if (h) return ptEdit(a.id).add(h); map?.locate(); toast('Várd meg, amíg megjelenik a helyed, aztán nyomd meg újra.'); },
  msg(_, b) {
    const p = b.dataset.p, {text, own} = kindMsg(p), d = $('dlg'), copy = async t => { try { await navigator.clipboard.writeText(t); d.close(); toast('Az üzenetet kimásoltam.'); } catch { const e = d.querySelector('textarea'); e.focus(); e.select(); toast('Nem sikerült kimásolni. Jelöld ki, és másold kézzel.'); } };
    d.innerHTML = `<form><h2>Üzenet: ${esc(p)}</h2><label for="msgt">Átírhatod, mielőtt elküldöd</label><textarea id="msgt" rows="9">${esc(text)}</textarea>${own.length ? `<p class="mut">Ezt külön is kérdezd meg, ha kell: ${own.map(a => `${esc(a.id)}: ${esc(a.q.text)}`).join(' ')}</p>` : ''}<div class="row"><button type="button" class="btn" value="no">Mégse</button><button type="button" class="btn" value="share">Küldés</button><button class="btn p">Másolás</button></div></form>`;
    const f = d.firstChild, t = () => f.querySelector('textarea').value; f.tabIndex = -1; f.setAttribute('autofocus', ''); f.querySelector('[value=no]').onclick = () => d.close(); f.querySelector('[value=share]').onclick = () => send({text: t()}, () => copy(t()), () => d.close()); f.onsubmit = e => { e.preventDefault(); copy(t()); }; d.showModal();
  },
  sharemap(a) { const u = mapLink(a); send({title: `${a.id} – ${a.town}`, text: `${a.id} – ${a.town}\nTérkép: ${u}`}, async () => { await navigator.clipboard.writeText(u); toast('A térkép linkjét a vágólapra másoltam.'); }); },
  borders() { $('fhat').value = ''; $('fhat').click(); },
  sharenav(a) { send({title: `${a.id} – ${a.town}`, text: `${a.id} – ${a.town}\nÚtvonal: ${navUrl(dest(a))}`}, async () => { await navigator.clipboard.writeText(navUrl(dest(a))); toast('A linket a vágólapra másoltam.'); }); },
  loc(a) {
    const f = ask('Kiindulópont', `<p class="mut">Állj a helyszínre, és kérd a mostani helyet, vagy illessz be egy Google Térkép-linket vagy koordinátát.</p><div class="row"><button type="button" class="btn" id="here">Mostani helyem</button></div><label for="loc">Link vagy koordináta</label><input id="loc" name="loc" placeholder="46.8750, 19.2160" autocomplete="off" value="${esc(a.loc)}">`, 'Mentés', v => {
      const p = parseLoc(v.loc); if (p === null) return 'Ezt nem ismerem fel. Google Térkép-linket vagy két számot írj be.';
      change(a, a => { if (p) a.loc = p; else delete a.loc; }, 'Kiindulópont elmentve.');
    });
    f.querySelector('#here').onclick = () => { const e = f.querySelector('.err'); e.textContent = 'Helymeghatározás…'; navigator.geolocation.getCurrentPosition(p => { f.loc.value = `${p.coords.latitude.toFixed(6)}, ${p.coords.longitude.toFixed(6)}`; e.textContent = `Pontosság: kb. ${Math.round(p.coords.accuracy)} m`; }, () => e.textContent = 'Nem sikerült. Engedélyezd a helyhozzáférést.', {enableHighAccuracy: true, timeout: 15000}); };
  },
  pick() { $('fbak').value = ''; $('fbak').click(); },
  async pack() {
    $('packed').innerHTML = '<p>Mentés készül…</p>';
    const photos = {}; for (const [k, own] of S.areas.flatMap(a => [[a.id, a.ph], ['a4:' + a.id, a.a4]])) if (own === true) { const b = await read('photos', s => s.get(k)); if (b) photos[k] = await new Promise(ok => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(b); }); }
    // .txt: a Chrome megosztója a .json fájlt nem engedi át
    pack = new File([JSON.stringify({app: 'teruletek', v: 1, saved: today(), mCounts: S.mCounts, people: S.people, inv: S.inv, areas: S.areas, photos})], `teruletek-mentes-${today()}.txt`, {type: 'text/plain'});
    if ($('packed')) $('packed').innerHTML = `<div class="st"><p><b>Kész a mentés</b>${esc(pack.name)}, ${(pack.size / 1048576).toFixed(1).replace('.', ',')} MB, ${Object.keys(photos).length} saját képpel. Küldd el vagy töltsd le, addig nincs biztonságban.</p><div class="row"><button class="btn p" data-do="packshare">Küldés (Drive, email…)</button><button class="btn" data-do="packdl">Letöltés</button></div></div>`;
  },
  packshare() { send({files: [pack], title: pack.name}, () => acts.packdl(), saved); },
  packdl() { download(pack, pack.name); saved(); },
  xlsx() {
    const d = x => x ? {d: x} : '';
    download(makeXlsx([
      {name: 'Állapot', widths: [18, 10, 20, 24, 12, 20, 20, 16, 18, 12], rows: [['Település', 'Terület', 'Állapot', 'Kinél', 'Elvitte', 'Utoljára visszahozva', 'Utoljára bemunkálva', '4 hónapnál régebben kint', '1 éve nem bemunkált', 'Külterület'], ...[...S.areas].sort(byId).map(a => [a.town, a.id, a.off ? 'Megszűnt' : a.q?.t === 'be' ? 'Bent, nincs visszaírva' : a.q?.t === 'ki' ? 'Nem található' : isOut(a) ? 'Kint' : 'Bent', isOut(a) ? last(a).n : '', d(isOut(a) && last(a).o), d(lastReturn(a)), d(lastWork(a)), !a.off && isLate(a) ? 'igen' : '', !a.off && isYear(a) ? 'igen' : '', outer(a) ? 'igen' : ''])]},
      {name: 'Előzmények', widths: [18, 10, 24, 8, 12, 12, 14], rows: [['Település', 'Terület', 'Név', 'Jel', 'Elvitte', 'Visszahozta', 'Bemunkálta'], ...[...S.areas].sort(byId).flatMap(a => a.h.map(e => [a.town, a.id, e.n, e.m, d(e.o), d(e.b), e.b ? (e.w === false ? 'nem' : 'igen') : '']))]}
    ]), `teruletek-${today()}.xlsx`);
  },
  newarea() {
    ask('Új terület', `<label for="tw">Település</label><input id="tw" name="town" list="tws" autocomplete="off"><datalist id="tws">${towns().map(t => `<option value="${esc(t)}">`).join('')}</datalist><label for="aid">Terület száma</label><input id="aid" name="id" placeholder="SZA44" autocomplete="off">`, 'Felvétel', async v => {
      const id = v.id.trim().toUpperCase(), town = v.town.trim(); if (!id || !town) return 'Mindkét mezőt töltsd ki.'; if (id.includes('/')) return 'A számban nem lehet / jel.'; if (find(id)) return 'Már van ilyen terület.';
      S.areas.push({id, town, h: []}); note(`Új terület: ${id}`, [town], id); if (await save()) location.hash = 't/' + encodeURIComponent(id);
    });
  }
};
function entry(a, i) {
  const e = a.h[i] || {n: '', m: '', o: '', b: ''};
  const f = ask(i < 0 ? 'Bejegyzés pótlása' : 'Bejegyzés javítása', fName(e.n) + fDate('o', 'Elvitte', e.o) + fDate('b', 'Visszahozta', e.b) + fWork(e.w !== false) + fMark(e.m) + (i < 0 ? '' : '<div class="row"><button type="button" class="btn d" id="del">Bejegyzés törlése</button></div>'), 'Mentés', v => {
    if (!v.o && !v.b) return 'Legalább egy dátum kell.'; if (v.o && v.b && v.b < v.o) return 'A visszahozatal korábbi, mint az elvitel.'; if (future(v.o, v.b)) return future(v.o, v.b);
    if (i < 0 && !v.b && v.o) return 'Pótlásnál a visszahozatal is kell. Új elvitelhez a Kiadás gombot használd.';
    const x = {n: v.n.trim(), m: v.m, o: v.o, b: v.b}; if (!v.w) x.w = false;
    // A kint lévő bejegyzésnek az utolsónak kell maradnia, különben a terület tévesen bent lévőnek látszana
    const t = {h: [...a.h]}, was = isOut(a) && i !== a.h.length - 1 ? last(a) : null; if (i < 0) { if (was) t.h.splice(-1, 0, x); else t.h.push(x); } else t.h[i] = x; sortH(t);
    if (was && last(t) !== was) return `Ez későbbi, mint a mostani elvitel (${show(was.o)}). Előbb a mostani visszahozatalát írd be.`;
    if (x.o && !x.b && last(t) !== x && (e.b || !e.o || i === a.h.length - 1)) return 'Ide visszahozatal is kell, mert van ennél későbbi bejegyzés.';
    change(a, a => { if (i < 0) { if (isOut(a)) a.h.splice(-1, 0, x); else a.h.push(x); } else a.h[i] = x; if (a.q?.t === 'be' && !isOut(a)) delete a.q; }, 'Bejegyzés elmentve.');
  });
  const del = f.querySelector('#del'); if (del) del.onclick = () => { $('dlg').close(); change(a, a => { a.h.splice(i, 1); if (a.q?.t === 'be' && !isOut(a)) delete a.q; }, 'Bejegyzés törölve.'); };
}
async function saved() { S.last = today(); backedUp(); if (await save()) { render(); toast('Mentés rögzítve.'); } }
function download(b, name) { const u = URL.createObjectURL(b), l = document.createElement('a'); l.href = u; l.download = name; document.body.append(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); }
async function send(data, fallback, done) {
  if (!navigator.share || (data.files && !navigator.canShare?.({files: data.files}))) return fallback();
  try { await navigator.share(data); done?.(); } catch (e) { if (e.name !== 'AbortError') fallback(); }
}
// Kiindulópont: "szélesség, hosszúság" vagy Google Térkép-link. '' = törlés, null = hibás
function parseLoc(s) {
  s = s.trim(); if (!s) return '';
  const ok = (a, b) => Math.abs(a) <= 90 && Math.abs(b) <= 180 ? `${+a}, ${+b}` : null;
  let m = s.match(/^(-?\d+(?:\.\d+)?)[,;\s]+(-?\d+(?:\.\d+)?)$/); if (m) return ok(m[1], m[2]);
  s = s.match(/https:\/\/\S+/)?.[0]; if (!s) return null; let u; try { u = new URL(s); } catch { return null; }
  if (!/^(maps\.app\.goo\.gl|goo\.gl|(www\.|maps\.)?google\.[a-z.]{2,6})$/.test(u.hostname)) return null;
  m = decodeURIComponent(s).match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) || decodeURIComponent(s).match(/(?:[?&](?:q|query|destination)=|@)(-?\d+\.\d+),\s*(-?\d+\.\d+)/);
  return m ? ok(m[1], m[2]) : u.href;
}
const navUrl = Terkep.nav;

$('fimg').onchange = async ev => {
  const f = ev.target.files[0], a = area(); if (!f || !a) return;
  try {
    const j = await shrink(f, 1600, .82), k = await shrink(j, 320, .8); note(`${a.id} képe ${a.ph ? 'lecserélve' : 'hozzáadva'}`, [], a.id); a.ph = true;
    if (await save(p => { p.put(j, a.id); p.put(k, 'kis:' + a.id); })) { render(); toast('Kép elmentve.'); }
  } catch { toast('Ezt a képet nem tudom megnyitni.'); }
};
// ---- Képek betöltése egyben: zip vagy több kijelölt kép, a fájlnév adja a területet ----
async function unzip(f) {
  const view = async (a, b) => new DataView(await f.slice(a, b).arrayBuffer()), at = Math.max(0, f.size - 65557), t = await view(at, f.size); let e = t.byteLength - 22;
  while (e >= 0 && t.getUint32(e, true) !== 0x06054b50) e--; if (e < 0) throw 0;
  const n = t.getUint16(e + 10, true), start = t.getUint32(e + 16, true), c = await view(start, start + t.getUint32(e + 12, true)), out = [];
  for (let i = 0, p = 0; i < n; i++) {
    const m = c.getUint16(p + 10, true), size = c.getUint32(p + 20, true), nl = c.getUint16(p + 28, true), off = c.getUint32(p + 42, true), name = new TextDecoder().decode(new Uint8Array(c.buffer, p + 46, nl));
    out.push({name, get: async () => { const h = await view(off, off + 30), s = off + 30 + h.getUint16(26, true) + h.getUint16(28, true), b = f.slice(s, s + size); if (m && m !== 8) throw 0; return new Response(m ? b.stream().pipeThrough(new DecompressionStream('deflate-raw')) : b).blob(); }});
    p += 46 + nl + c.getUint16(p + 30, true) + c.getUint16(p + 32, true);
  }
  return out;
}
// 'SZA36_A4.jpg' -> a terület és a kép fajtája
function target(name) {
  const m = name.normalize('NFC').split('/').pop().match(/^(\p{L}+)[ _-]*0*(\d+)([ _-]+A4)?(?: ?\(\d+\))?\.(jpe?g|png|webp)$/iu); if (!m) return;
  const a = S.areas.find(a => { const x = a.id.match(/^(\p{L}+)0*(\d+)$/u); return x && x[1].toUpperCase() === m[1].toUpperCase() && x[2] === m[2]; }); return a && {id: a.id, f: m[3] ? 'a4' : 'ph'};
}
$('fpics').onchange = async ev => {
  const files = [...ev.target.files]; if (!files.length) return; let all = [];
  if (!S.areas.length) return toast('Előbb töltsd be az adatfájlt.');
  try { for (const f of files) all.push(...(/\.zip$/i.test(f.name) || /zip/.test(f.type) ? await unzip(f) : [{name: f.name, get: async () => f}])); }
  catch { return toast('Ezt a zip fájlt nem tudom megnyitni.'); }
  all = all.filter(x => !/\/$|__MACOSX|(^|\/)\._|\.DS_Store$/.test(x.name));
  const hit = all.map(x => ({...x, to: target(x.name)})), ok = hit.filter(x => x.to), bad = hit.filter(x => !x.to), n4 = ok.filter(x => x.to.f === 'a4').length, own = ok.filter(x => find(x.to.id)[x.to.f] === true);
  if (!ok.length) return toast('Egyik fájlnévből sem derül ki, melyik területé.');
  ask('Képek betöltése', `<p><b>${ok.length} kép</b> beazonosítva${n4 ? `, ebből ${n4} nagy térkép` : ''}. A nyilvántartás nem változik.</p>${own.length ? `<p>Saját fotót cserél le: ${own.map(x => esc(x.to.id)).join(', ')}</p>` : ''}${bad.length ? `<p>Kihagyva, mert a nevéből nem derül ki a terület: ${bad.slice(0, 8).map(x => esc(x.name)).join(', ')}${bad.length > 8 ? ` és még ${bad.length - 8}` : ''}</p>` : ''}`, 'Betöltés', () => { pour(ok); });
};
async function pour(l) {
  let n = 0; const fail = []; navigator.storage?.persist?.();
  for (let i = 0; i < l.length; i += 8) {
    toast(`Képek betöltése: ${i} / ${l.length}`); const got = [];
    for (const x of l.slice(i, i + 8)) try {
      let b = await x.get(); const u = new Uint8Array(await b.slice(0, 3).arrayBuffer()), jpg = u[0] === 255 && u[1] === 216 && u[2] === 255;
      if (jpg && b.size < 4e6) { b = new Blob([await b.arrayBuffer()], {type: 'image/jpeg'}); (await createImageBitmap(b)).close(); } else b = await shrink(b, x.to.f === 'a4' ? 3400 : 1800, .85);
      got.push([x.to, b]);
    } catch { fail.push(x.name); }
    for (const [t] of got) { const a = find(t.id); if (a) a[t.f] = 'k'; }
    if (!await save(p => { for (const [t, b] of got) { p.put(b, t.f === 'a4' ? 'a4:' + t.id : t.id); if (t.f === 'ph') p.delete('kis:' + t.id); } })) return;
    n += got.length;
  }
  render(); toast(`${n} kép betöltve.${fail.length ? ` Nem sikerült: ${fail.slice(0, 5).join(', ')}` : ''}`);
}
const str = (x, n = 300) => typeof x === 'string' ? x.slice(0, n) : '', dt = x => /^\d{4}-\d\d-\d\d$/.test(x) ? x : '';
const point = x => typeof x === 'string' && /^-?\d/.test(x) && parseLoc(x) || '';
$('fhat').onchange = async ev => {
  const f = ev.target.files[0]; if (!f) return; if (!S.areas.length) return toast('Előbb töltsd be az adatfájlt.'); let d;
  try { d = JSON.parse(await f.text()); if (d.app !== 'teruletek-hatarok' || !d.areas) throw 0; } catch { return toast('Ez nem határfájl, vagy sérült.'); }
  let n = 0, m = 0; for (const a of S.areas) { const x = d.areas[a.id]; if (x && Terkep.ok(x.g)) { a.g = x.g; const p = point(String(x.p || '')); if (p) a.gp = p; else delete a.gp; if (Array.isArray(x.pts) && !a.pe) { a.pts = Terkep.clean(x.pts); m += a.pts.length; } n++; } }
  if (!n) return toast('Egyik terület sem szerepel a fájlban.');
  const t = `${n} terület határa${m ? ` és ${m} célpont` : ''} betöltve`; note(t); if (await save()) { render(); toast(t + '.'); }
};
$('fbak').onchange = async ev => {
  const f = ev.target.files[0]; if (!f) return; let d, areas, photos;
  try {
    d = JSON.parse(await f.text()); if (d.app !== 'teruletek' || !Array.isArray(d.areas) || !d.areas.length) throw 0;
    areas = d.areas.map(a => { const x = {id: str(a.id, 20), town: str(a.town, 60), h: a.h.map(e => ({n: str(e.n), m: e.m in MARKS ? e.m : '', o: dt(e.o), b: dt(e.b), ...(e.w === false && {w: false})}))}; if (!x.id || !x.town) throw 0; if (a.off) x.off = true; if (typeof a.k === 'boolean') x.k = a.k; if (a.q && ['be', 'ki', 'info'].includes(a.q.t)) x.q = {t: a.q.t, who: str(a.q.who), text: str(a.q.text, 1000)}; const l = a.loc && parseLoc(str(a.loc, 2000)); if (l) x.loc = l; const old = find(x.id), [g, gp] = Terkep.ok(a.g) ? [a.g, point(a.gp)] : [old?.g, old?.gp]; if (g) { x.g = g; if (gp) x.gp = gp; } const from = Array.isArray(a.pts) ? a : old; if (Array.isArray(from?.pts)) { x.pts = Terkep.clean(from.pts); if (from.pe === true) x.pe = true; } const hj = Terkep.cleanH(Array.isArray(a.hj) ? a.hj : old?.hj); if (hj.length) x.hj = hj; return x; });
    photos = await Promise.all(Object.entries(d.photos || {}).filter(([k, v]) => areas.some(a => a.id === k || 'a4:' + a.id === k) && /^data:image\/jpeg;base64,/.test(v)).map(async ([k, v]) => [k, new Blob([Uint8Array.from(atob(v.split(',')[1]), c => c.charCodeAt(0))], {type: 'image/jpeg'})]));
    // Ami kép már ezen az eszközön van, és a mentés nem hoz helyette másikat, megmarad
    const mine = new Map(photos), have = new Set(await read('photos', s => s.getAllKeys()));
    for (const a of areas) for (const [k, f] of [[a.id, 'ph'], ['a4:' + a.id, 'a4']]) if (mine.has(k)) a[f] = true; else if (have.has(k)) a[f] = find(a.id)?.[f] || 'k';
  } catch { return toast('Ez nem területkártya-mentés, vagy sérült a fájl.'); }
  const go = async () => { S = {areas, people: (Array.isArray(d.people) ? d.people : []).map(x => str(x)).filter(Boolean), inv: Object.fromEntries(Object.entries(d.inv || {}).filter(([, v]) => dt(v))), mCounts: d.mCounts !== false, last: today(), changes: 0, log: []}; if (await save(p => { for (const [k, b] of photos) { p.put(b, k); p.delete('kis:' + k); } })) { navigator.storage?.persist?.(); location.hash = 'home'; render(); toast(`Betöltve: ${areas.length} terület.`); } };
  if (!S.areas.length) return go();
  ask('Lecseréled a mostani adatokat?', `<p>A fájlban ${areas.length} terület és ${photos.length} kép van${d.saved ? `, mentve ${esc(show(dt(d.saved)))}` : ''}.</p><p>Ami most az eszközön van, elvész${S.changes ? `, köztük ${S.changes} még nem mentett változás` : ''}.</p>`, 'Csere', go);
};
// Húzás: jobbra kiadás, balra visszavétel. A gombok a részletes lapon is megvannak.
let sw = null, swiped = 0;
document.addEventListener('pointerdown', e => { const w = e.target.closest?.('.sw'); if (w && e.isPrimary && !e.button && !find(w.dataset.id)?.off) sw = {w, c: w.lastChild, x: e.clientX, y: e.clientY, d: 0}; });
document.addEventListener('pointermove', e => {
  if (!sw) return; const d = e.clientX - sw.x, dir = sw.w.classList.contains('isout') ? -1 : 1;
  if (!sw.on) { if (Math.abs(e.clientY - sw.y) > 12) return sw = null; if (Math.abs(d) < 12) return; sw.on = true; sw.c.style.transition = 'none'; }
  sw.d = d * dir > 0 ? Math.min(150, Math.abs(d)) : 0; sw.c.style.transform = `translateX(${sw.d * dir}px)`;
});
const drop = e => { if (!sw) return; const {w, c, d, on} = sw; sw = null; if (!on) return; swiped = Date.now(); c.style.transition = c.style.transform = ''; if (e.type === 'pointerup' && d > 90) { const a = find(w.dataset.id); navigator.vibrate?.(10); acts[isOut(a) ? 'ret' : 'give'](a); } };
document.addEventListener('pointerup', drop); document.addEventListener('pointercancel', drop); document.addEventListener('dragstart', e => e.target.closest?.('.sw') && e.preventDefault());
document.addEventListener('click', ev => {
  if (Date.now() - swiped < 80) return;
  const b = ev.target.closest('[data-go],[data-do],[data-chip],[data-box]'); if (!b) return;
  if (b.dataset.box) { const i = b.dataset.box, on = !box.has.has(i); box.has[on ? 'add' : 'delete'](i); b.setAttribute('aria-pressed', on); keepBox(); $('cnt').textContent = `${box.has.size} / ${b.parentNode.children.length} bejelölve`; return; }
  if (b.dataset.go) location.hash = b.dataset.go.split('/').map(encodeURIComponent).join('/');
  else if (b.dataset.do) acts[b.dataset.do](area(), b);
  else { ui[b.dataset.chip] = b.dataset.v; render(); }
});
$('m').addEventListener('input', e => { if (e.target.id === 'q') { ui.q = e.target.value; $('res').innerHTML = results(); thumbs(); } if (e.target.id === 'pq') { ui.pq = e.target.value; $('pres').innerHTML = folk(); } });
$('m').addEventListener('change', async e => { if (e.target.id === 'mc') { S.mCounts = e.target.checked; note(S.mCounts ? 'Beállítás: a meghívós munka is számít' : 'Beállítás: a meghívós munka nem számít'); await save(); render(); } });
$('back').onclick = () => history.length > 1 ? history.back() : location.hash = 'home';
$('toast').lastChild.onclick = () => { const u = undo; undo = null; $('toast').style.display = 'none'; u?.(); };
addEventListener('hashchange', () => { $('dlg').open && $('dlg').close(); $('view').open && $('view').close(); travel(); });
let day = today(); document.addEventListener('visibilitychange', () => { if (!document.hidden && day !== today()) { day = today(); if (!$('dlg').open && !document.body.classList.contains('mapv')) render(); } });
if (chan) chan.onmessage = async () => { await load(); if (!$('dlg').open && !document.body.classList.contains('mapv')) render(); };
(async () => {
  try { db = await open(); await load(); render(); }
  catch (e) { $('m').innerHTML = '<div class="note"><b>A böngésző nem engedi az adattárolást.</b><p>Ne inkognitó ablakban nyisd meg, és Chrome-ot használj.</p></div>'; }
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
