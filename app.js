import { dealCard, kr, ago, esc, FAMILY_LABEL, ICONS, REVIEW_CATS, reviewRank } from './cards.js';
import { seal } from './seal.js';
import { setSwappiePrices, mergePrices, mountSwappie, quoteFor } from './swappie.js';

const CFG = window.APPLEFLIP || {};
const $ = s => document.querySelector(s);
const state = { feed: null, tab: 'deal', family: 'all', cat: 'all', sort: localStorage.getItem('af-sort') || 'score' };
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

// ---------- Service worker (offline + push + automatiska uppdateringar) ----------
let swReg = null;
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').then(r => { swReg = r; r.update(); refreshNotifUi(); });
  // Ny version publicerad -> ladda om en gång
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!reloaded) { reloaded = true; location.reload(); } });
}

// ---------- Data ----------
async function load() {
  try {
    const r = await fetch('data/deals.json?t=' + Date.now(), { cache: 'no-store' });
    state.feed = await r.json();
    localStorage.setItem('af-feed', JSON.stringify(state.feed));
  } catch {
    const c = localStorage.getItem('af-feed');
    if (c) state.feed = JSON.parse(c);
  }
  render();
}

function renderStatus() {
  const f = state.feed;
  if (!f) return;
  const last = f.lastScan?.finished;
  const fresh = last && Date.now() - last < 75 * 60000;
  const clock = last ? new Date(last).toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' }) : '';
  const day = last && new Date(last).toDateString() !== new Date().toDateString() ? new Date(last).toLocaleDateString('sv-SE', { day: 'numeric', month: 'short' }) + ' ' : '';
  $('#status').innerHTML = last
    ? `${fresh ? '<span class="live"></span>' : ''}Skannat ${day}${clock}${f.nextScan && f.nextScan > Date.now() ? ` · nästa om ${Math.max(1, Math.round((f.nextScan - Date.now()) / 60000))} min` : ''}`
    : 'Ingen skanning än';
}

function render() {
  renderStatus();
  const f = state.feed;
  const list = $('#list');
  if (!f) { list.innerHTML = '<div class="skeleton"></div><div class="skeleton"></div>'; return; }
  setSwappiePrices(mergePrices(f.swappie, JSON.parse(localStorage.getItem('af-swappie') || '{}')));
  const deals = f.deals || [];
  $('#cDeal').textContent = deals.filter(d => d.status === 'deal').length || '';
  $('#cReview').textContent = deals.filter(d => d.status === 'review').length || '';
  const inTab = deals.filter(d => d.status === state.tab);
  let items;
  if (state.tab === 'review') {
    // Granska: filtrera på orsak, "kan bli deal" först
    const cats = REVIEW_CATS.map(([k, label, fn]) => [k, label, inTab.filter(fn).length]).filter(c => c[2]);
    if (state.cat !== 'all' && !cats.some(c => c[0] === state.cat)) state.cat = 'all';
    $('#families').innerHTML = [['all', 'Alla', inTab.length], ...cats].map(([k, label, n]) => `<button class="chip" data-cat="${k}" aria-pressed="${state.cat === k}">${label} <span class="count">${n}</span></button>`).join('');
    const fn = REVIEW_CATS.find(c => c[0] === state.cat)?.[2];
    items = inTab.filter(d => !fn || fn(d));
  } else {
    const fams = [...new Set(inTab.map(d => d.family))];
    if (state.family !== 'all' && !fams.includes(state.family)) state.family = 'all';
    $('#families').innerHTML = fams.length > 1 ? ['all', ...fams].map(f => `<button class="chip" data-fam="${f}" aria-pressed="${state.family === f}">${f === 'all' ? 'Alla' : FAMILY_LABEL[f] || f} <span class="count">${f === 'all' ? inTab.length : inTab.filter(d => d.family === f).length}</span></button>`).join('') : '';
    items = inTab.filter(d => state.family === 'all' || d.family === state.family);
  }
  const sorters = { swappie: (a, b) => (quoteFor(b).profit ?? -1e9) - (quoteFor(a).profit ?? -1e9), score: (a, b) => b.score - a.score, profit: (a, b) => b.profit - a.profit, new: (a, b) => (b.published || b.firstSeen || 0) - (a.published || a.firstSeen || 0) };
  items.sort(state.tab === 'review' && state.sort === 'score' ? (a, b) => reviewRank(a) - reviewRank(b) : sorters[state.sort]);
  if (!items.length) {
    list.innerHTML = `<div class="empty">${ICONS.search}<h3>${state.tab === 'deal' ? 'Inga deals just nu' : 'Inget att granska'}</h3><p>${state.tab === 'deal' ? `Datorn letar var ${f.rules?.intervalMin || 30}:e minut efter Apple-produkter med minst ${kr(f.rules?.minProfit || 500)} vinst. Du får en notis när något dyker upp.` : 'Deals med osäkerhet (t.ex. misstänkt lågt pris) hamnar här.'}</p></div>`;
    return;
  }
  list.innerHTML = items.map(d => dealCard(d)).join('');
}

// ---------- Kontroller ----------
let appraiserMounted = false;
document.querySelectorAll('.seg button').forEach(b => b.addEventListener('click', async () => {
  const tab = b.dataset.tab;
  document.querySelectorAll('.seg button').forEach(x => x.setAttribute('aria-selected', x === b));
  const isAp = tab === 'appraise';
  $('#appraiseView').hidden = !isAp;
  $('#list').hidden = isAp;
  document.querySelector('.m-filter').hidden = isAp;
  if (isAp) {
    if (!appraiserMounted) { const { mountAppraiser } = await import('./appraise.js'); mountAppraiser($('#appraiseView'), { base: './' }); appraiserMounted = true; }
  } else { state.tab = tab; render(); }
  $('#pageTitle').textContent = { deal: 'Deals', review: 'Granska', appraise: 'Värdera' }[tab];
  window.scrollTo({ top: 0 });
}));
$('#families').addEventListener('click', e => {
  const b = e.target.closest('[data-fam],[data-cat]');
  if (!b) return;
  if (b.dataset.cat) state.cat = b.dataset.cat; else state.family = b.dataset.fam;
  render();
});
$('#sort').value = state.sort;
$('#sort').addEventListener('change', e => { state.sort = e.target.value; localStorage.setItem('af-sort', state.sort); render(); });

// ---------- Notiser ----------
const sheet = $('#sheet');
function b64ToU8(b64) { const p = '='.repeat((4 - b64.length % 4) % 4); const raw = atob((b64 + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from([...raw].map(c => c.charCodeAt(0))); }
async function currentSub() { try { return swReg ? await swReg.pushManager.getSubscription() : null; } catch { return null; } }

async function refreshNotifUi() {
  const sub = await currentSub();
  const on = !!sub && Notification.permission === 'granted';
  const canPush = 'PushManager' in window && 'Notification' in window;
  $('#notifBanner').hidden = on || localStorage.getItem('af-banner-hidden') === '1';
  $('#bellDot').hidden = on;
  $('#installHelp').hidden = !(isIOS && !standalone);
  $('#subscribeForm').hidden = on || (isIOS && !standalone) || !canPush;
  $('#subscribed').hidden = !on;
  $('#subName').textContent = localStorage.getItem('af-name') || '';
  if (!canPush && !(isIOS && !standalone)) { $('#subscribeForm').hidden = false; showErr('Den här webbläsaren stöder inte push-notiser.'); $('#subscribeBtn').disabled = true; }
}
function showErr(msg) { const e = $('#subErr'); e.textContent = msg; e.hidden = !msg; }

async function relay(msg) {
  const r = await fetch('https://ntfy.sh/' + CFG.relayTopic, { method: 'POST', body: JSON.stringify(await seal(msg, CFG.relayPublic)) });
  if (!r.ok) throw new Error('Kunde inte nå datorn (relä). Försök igen.');
}

$('#subscribeBtn').addEventListener('click', async () => {
  showErr('');
  const name = $('#name').value.trim();
  const code = $('#code').value.trim();
  if (!name) return showErr('Skriv ditt namn först.');
  if (!/^\d{6}$/.test(code)) return showErr('Gruppkoden är 6 siffror. Den står under Enheter i desktop-appen.');
  const btn = $('#subscribeBtn');
  btn.disabled = true; btn.textContent = 'Slår på…';
  try {
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') throw new Error('Du behöver tillåta notiser. Ändra i Inställningar → Notiser → AppleFlip.');
    swReg = swReg || await navigator.serviceWorker.ready;
    const sub = await swReg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToU8(CFG.vapidPublic) });
    await relay({ action: 'subscribe', name, code, sub: sub.toJSON() });
    localStorage.setItem('af-name', name);
    localStorage.setItem('af-code', code);
    await refreshNotifUi();
  } catch (e) { showErr(e.message || String(e)); }
  btn.disabled = false; btn.textContent = 'Slå på notiser';
});
$('#unsubBtn').addEventListener('click', async () => {
  const sub = await currentSub();
  if (sub) {
    try { await relay({ action: 'unsubscribe', code: localStorage.getItem('af-code'), sub: sub.toJSON() }); } catch {}
    await sub.unsubscribe();
  }
  refreshNotifUi();
});
$('#openSettings').addEventListener('click', () => { refreshNotifUi(); sheet.showModal(); });
$('#bannerBtn').addEventListener('click', () => { refreshNotifUi(); sheet.showModal(); });
$('#bannerClose').addEventListener('click', () => { localStorage.setItem('af-banner-hidden', '1'); $('#notifBanner').hidden = true; });
// Krymp headern när man scrollar – mer plats för korten
const head = document.querySelector('.m-head');
let compact = false;
window.addEventListener('scroll', () => { const c = window.scrollY > 40; if (c !== compact) { compact = c; head.classList.toggle('compact', c); } }, { passive: true });
sheet.addEventListener('click', e => { if (e.target === sheet) sheet.close(); });
$('#name').value = localStorage.getItem('af-name') || '';
$('#code').value = localStorage.getItem('af-code') || '';

// ---------- Swappie-pris ----------
// Sparas direkt på telefonen och skickas (krypterat) till datorn, som delar det med de andra.
async function saveSwappie(entry) {
  const mine = mergePrices(JSON.parse(localStorage.getItem('af-swappie') || '{}'), { [entry.key]: { [entry.grade]: { price: entry.price, at: entry.at } } });
  localStorage.setItem('af-swappie', JSON.stringify(mine));
  const code = localStorage.getItem('af-code');
  if (code) relay({ action: 'swappie', code, name: localStorage.getItem('af-name') || 'iPhone', entry }).catch(() => {});
}
mountSwappie(document.body, { save: saveSwappie, redraw: () => { render(); document.dispatchEvent(new Event('swappie')); } });

// ---------- Uppdatering ----------
document.addEventListener('visibilitychange', () => { if (!document.hidden) { load(); swReg?.update(); } });
setInterval(() => { if (!document.hidden) load(); }, 120000);
setInterval(renderStatus, 30000);
const cached = localStorage.getItem('af-feed');
if (cached) { state.feed = JSON.parse(cached); }
render();
load();
refreshNotifUi();
