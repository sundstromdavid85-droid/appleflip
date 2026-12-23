// Swappie-pris: vad du får om du säljer till Swappie i stället för själv. Delas av datorn, desktop-appen och iPhone-appen.
// Swappie har ingen öppen prislista och blockerar automatiska hämtningar, så priset läses av en människa på
// Swappies sida (länken går direkt till rätt modell) och sparas sedan för alla annonser med samma modell och lagring.

export const GRADES = { max: 'Första siffran (högst)', top: 'Som ny', good: 'Bra skick', worn: 'Synligt använd' };
// "max" = siffran som syns innan man beskrivit skicket. Den är alltid ett tak, aldrig ett exakt pris.
const ORDER = ['max', 'top', 'good', 'worn'];
export const STALE_DAYS = 14;   // äldre än så: visas som gammalt
export const EXPIRE_DAYS = 45;  // äldre än så: används inte alls

const IPAD = {
  'ipad g9': '9-2021-10.2', 'ipad g10': '10-2022-10.9', 'ipad g11': '11-2025-11',
  'ipad air g4': 'air-4-2020-10.9', 'ipad air m1': 'air-5-2022-10.9', 'ipad air m2 11"': 'air-6-2024-11', 'ipad air m2 13"': 'air-6-2024-13',
  'ipad air m3 11"': 'air-7-2025-11', 'ipad air m3 13"': 'air-7-2025-13', 'ipad air m4 11"': 'air-8-2026-11', 'ipad air m4 13"': 'air-8-2026-13',
  'ipad mini g6': 'mini-6-2021-8.3', 'ipad mini g7': 'mini-7-2024-8.3',
  'ipad pro 2020 11"': 'pro-2020-11', 'ipad pro 2020 12.9"': 'pro-2020-12.9', 'ipad pro m1 11"': 'pro-2021-11', 'ipad pro m1 12.9"': 'pro-2021-12.9',
  'ipad pro m2 11"': 'pro-2022-11', 'ipad pro m2 12.9"': 'pro-2022-12.9', 'ipad pro m4 11"': 'pro-2024-11', 'ipad pro m4 13"': 'pro-2024-13',
  'ipad pro m5 11"': 'pro-2025-11', 'ipad pro m5 13"': 'pro-2025-13',
};
const IPHONES = new Set(['12', '12-mini', '12-pro', '12-pro-max', '13', '13-mini', '13-pro', '13-pro-max', '14', '14-plus', '14-pro', '14-pro-max',
  '15', '15-plus', '15-pro', '15-pro-max', '16', '16e', '16-plus', '16-pro', '16-pro-max', '17', '17e', '17-pro', '17-pro-max', '18-pro', '18-pro-max', 'air', 'se-2022']);

function slug(model) {
  const m = String(model || '');
  if (m.startsWith('iphone')) {
    const s = m.replace(/^iphone /, '').replace(/^17 air$/, 'air').replace(/^se 3$/, 'se-2022').replace(/^(\d+) e$/, '$1e').replace(/ /g, '-');
    return IPHONES.has(s) ? `iphone/iphone-${s}` : null;
  }
  if (IPAD[m]) return `ipad/ipad-${IPAD[m]}`;
  const mac = m.match(/^macbook (air|pro) (m[1-5])(?:pro|max)? (13|14|15|16)"$/);
  return mac ? `macbook/macbook-${mac[1]}-${mac[2]}-${mac[3]}` : null;
}

// { key, url, missing } – null om Swappie inte köper modellen
export function swappieInfo(d) {
  const s = slug(d.model);
  if (!s) return null;
  const sp = d.specs || {}, st = typeof sp.storage === 'number' ? sp.storage : null;
  let url = `https://swappie.com/se/salja/${s}/`, key = null, missing = st ? null : 'lagringen';
  if (d.model.startsWith('iphone')) {
    if (st) { url += `${st}gb/battery/`; key = `${d.model}|${st}`; }
  } else if (d.model.startsWith('ipad')) {
    if (st) key = `${d.model}|${st}|${sp.cellular ? 'cell' : 'wifi'}`;
  } else {
    if (st && !sp.ram) missing = 'RAM-minnet';
    if (st && sp.ram) key = `${d.model}|${st}|${sp.ram}`;
  }
  return { key, url, missing };
}

export function gradeOf(condition) {
  const c = String(condition || '').toLowerCase();
  if (/som ny|nytt skick|helt ny|oanvänd/.test(c)) return 'top';
  if (/okej skick|synligt använd|acceptabelt|godtagbart|slitet/.test(c) || (/gott skick/.test(c) && !/mycket gott/.test(c))) return 'worn';
  return 'good';
}

// Kontroll av ett pris som någon matat in (från datorn eller via relät från en iPhone)
export function validEntry(e) {
  return !!e && /^(iphone|ipad|macbook) [a-z0-9 ."]{1,30}\|\d{2,4}(\|(wifi|cell|\d{1,3}))?$/.test(e.key || '') && !!slug(String(e.key).split('|')[0])
    && Object.hasOwn(GRADES, e.grade) && Number.isFinite(e.price) && e.price >= 100 && e.price <= 40000;
}

export function mergePrices(a = {}, b = {}) {
  const out = structuredClone(a || {});
  for (const [k, grades] of Object.entries(b || {})) for (const [g, v] of Object.entries(grades || {})) {
    if ((out[k]?.[g]?.at || 0) < v.at) (out[k] ||= {})[g] = v;
  }
  return out;
}

// Vad ger Swappie för den här annonsen?
export function swappieQuote(d, prices = {}, now = Date.now()) {
  const info = swappieInfo(d);
  if (!info) return { state: 'unsupported' };
  if ((d.defects || []).length) return { state: 'defect', ...info };
  if (!info.key) return { state: 'unknown', ...info };
  if (d.battery != null && d.battery < 80) return { state: 'battery', ...info };
  const all = prices[info.key] || {};
  const ok = g => all[g] && now - all[g].at < EXPIRE_DAYS * 86400000;
  const want = gradeOf(d.condition), i = ORDER.indexOf(want);
  // Rätt skick först. Annars priset för ett bättre skick, som då är ett tak ("högst"). Aldrig tvärtom som exakt.
  const g = ok(want) ? want : [...ORDER.slice(0, i)].reverse().find(ok);
  if (!g) return { state: 'missing', ...info };
  const e = all[g];
  return { state: 'ok', ...info, price: e.price, at: e.at, atMost: g !== want, stale: now - e.at > STALE_DAYS * 86400000, profit: Math.round(e.price - d.cost.total) };
}

// ---------- Visning ----------
let store = {}, openId = null;
export const setSwappiePrices = p => { store = p || {}; };
export const quoteFor = d => swappieQuote(d, store);
const kr = n => Math.round(n).toLocaleString('sv-SE') + ' kr';
const signed = n => (n > 0 ? '+' : n < 0 ? '−' : '') + kr(Math.abs(n));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Jämförelsen på kortet: sälja själv eller till Swappie
export function sellCompare(d) {
  const q = quoteFor(d), bad = (d.defects || []).length > 0, open = openId === d.id;
  const row = (cls, name, sub, get, profit) => `<div class="sell-row ${cls}"><div class="sell-name"><b>${name}</b><small>${sub}</small></div><span class="sell-get num">${get}</span>${profit}</div>`;
  const win = p => `<span class="sell-win num ${bad ? 'off' : p > 0 ? 'plus' : 'minus'}">${signed(p)}</span>`;
  const btn = label => `<button type="button" class="sell-btn" data-sw-open aria-expanded="${open}">${label}</button>`;
  const note = t => `<span class="sell-note">${t}</span>`;
  const own = row('', 'Själv', 'Blocket/Tradera', kr(d.market.value), win(d.profit));
  let sw;
  if (q.state === 'ok') {
    const day = new Date(q.at).toLocaleDateString('sv-SE', { day: 'numeric', month: 'short' });
    sw = row('', 'Swappie', `<span class="${q.stale ? 'old' : ''}">${q.stale ? 'gammalt pris, ' : 'pris '}${day}</span>`, `${q.atMost ? '<i>högst</i> ' : ''}${kr(q.price)}`, win(q.profit));
  } else if (q.state === 'missing') sw = row('wide', 'Swappie', 'inget pris sparat', btn('Hämta pris'), '');
  else if (q.state === 'defect') sw = row('wide', 'Swappie', 'lägre pris vid fel', note('räknas inte'), '');
  else if (q.state === 'battery') sw = row('wide', 'Swappie', `batteri ${esc(d.battery)} % sänker priset`, `<a class="sell-btn" href="${esc(q.url)}" target="_blank" rel="noopener">Kolla pris</a>`, '');
  else if (q.state === 'unknown') sw = row('wide', 'Swappie', `${q.missing} saknas i annonsen`, `<a class="sell-btn" href="${esc(q.url)}" target="_blank" rel="noopener">Kolla pris</a>`, '');
  else sw = row('wide', 'Swappie', 'köper inte den här modellen', note('–'), '');
  const edit = q.state === 'ok' ? `<button type="button" class="sell-edit" data-sw-open aria-expanded="${open}">Uppdatera Swappie-priset</button>` : '';
  const form = open && (q.state === 'ok' || q.state === 'missing') ? `<form class="sell-form" data-sw-form data-key="${esc(q.key)}">
      <p>1. <a href="${esc(q.url)}" target="_blank" rel="noopener">Öppna Swappie för ${esc(d.modelName)}${d.specsText ? ' ' + esc(d.specsText) : ''}</a> och läs av ”Uppskattad värdering”.</p>
      <p>2. Skriv in summan. Första siffran är det högsta du kan få. Svara på frågorna där och välj skick här för ett exaktare pris.</p>
      <div class="sell-fields"><input name="price" inputmode="numeric" autocomplete="off" placeholder="Pris i kr" aria-label="Swappies pris i kronor" required>
      <select name="grade" aria-label="Skick">${ORDER.map(g => `<option value="${g}">${GRADES[g]}</option>`).join('')}</select>
      <button class="btn primary">Spara</button></div><p class="err" hidden></p></form>` : '';
  return `<section class="sell" aria-label="Vad du kan tjäna"><div class="sell-head"><span>Sälj</span><span>Du får</span><span>Vinst</span></div>${own}${sw}${edit}${form}</section>`;
}

// Knapparna och formuläret. save(entry) sparar, redraw() ritar om listan.
export function mountSwappie(root, { save, redraw }) {
  root.addEventListener('click', e => {
    const b = e.target.closest('[data-sw-open]');
    if (!b) return;
    const id = b.closest('.deal').dataset.id;
    openId = openId === id ? null : id;
    redraw();
  });
  root.addEventListener('submit', async e => {
    const f = e.target.closest('[data-sw-form]');
    if (!f) return;
    e.preventDefault();
    // "9 354,40 kr" -> 9354
    const price = parseInt(f.price.value.replace(/[,.]\d{1,2}(?!\d).*$/, '').replace(/\D/g, ''), 10);
    const entry = { key: f.dataset.key, grade: f.grade.value, price, at: Date.now() };
    const err = f.querySelector('.err');
    if (!validEntry(entry)) { err.textContent = 'Skriv ett pris mellan 100 och 40 000 kr.'; err.hidden = false; return; }
    try { await save(entry); openId = null; redraw(); } catch (x) { err.textContent = x.message; err.hidden = false; }
  });
}
