// Gemensam rendering av deal-kort för desktop-appen och iPhone-appen.
import { sellCompare } from './swappie.js';
export const kr = n => (n == null ? '–' : Math.round(n).toLocaleString('sv-SE') + ' kr');
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export function ago(ts) {
  if (!ts) return '';
  const m = Math.round((Date.now() - ts) / 60000);
  if (m < 1) return 'nyss';
  if (m < 60) return `${m} min sedan`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h sedan`;
  const d = Math.round(h / 24);
  return d === 1 ? 'i går' : `${d} dagar sedan`;
}
export const FAMILY_LABEL = { iphone: 'iPhone', ipad: 'iPad', macbook: 'MacBook', imac: 'iMac', macmini: 'Mac mini', macstudio: 'Mac Studio', watch: 'Apple Watch', airpods: 'AirPods', appletv: 'Apple TV', homepod: 'HomePod', display: 'Studio Display' };

export const ICONS = {
  external: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6"/><path d="M10 14 20 4"/><path d="M19 13v6a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h6"/></svg>',
  hide: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18M6 6l12 12"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
  pin: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>',
  truck: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7h11v9H3zM14 10h4l3 3v3h-7z"/><circle cx="7" cy="17.5" r="1.5"/><circle cx="17" cy="17.5" r="1.5"/></svg>',
};

const DEF_LABEL = { locked: 'LÅST', scam: 'BEDRÄGERIRISK', asis: 'OTESTAD', broken: 'DEFEKT', parts: 'RESERVDELAR', nonoriginal: 'EJ ORIGINAL' };
// Problem som är en pengarisk (bluff, dold defekt) – visas rött. Resten är "kolla själv" – amber.
const RISK = /bluff|bedrägeri|förskott|misstänkt|säljaren finns i|ny säljare|annat språk|ny\/oöppnad|dubblett|ligger ute igen/i;
export const isRisk = p => RISK.test(p);

// Granska-kategorier (en annons kan ha flera)
export const REVIEW_CATS = [
  ['defect', 'Defekt', d => (d.defects || []).length > 0],
  ['risk', 'Risk', d => (d.problems || []).some(isRisk)],
  ['value', 'Osäkert värde', d => (d.problems || []).some(p => /jämför|säkerhet|spretar|utpriser|olika modell|priset i texten/i.test(p))],
  ['thin', 'Tunn marginal', d => (d.problems || []).some(p => /tunn marginal/i.test(p))],
  ['old', 'Gammal', d => (d.problems || []).some(p => /legat ute/i.test(p))],
  ['info', 'Lite info', d => (d.problems || []).some(p => /information|beskrivningen|mall|kontrollerad/i.test(p))],
];
// "Kan bli deal": inga defekter, inga risker, få problem
export const reviewRank = d => ((d.defects || []).length ? 100 : 0) + ((d.problems || []).some(isRisk) ? 20 : 0) + (d.problems || []).length * 5 - (d.score || 0) / 20;

function costBreakdown(d) {
  const c = d.cost;
  const rows = [[`Pris`, kr(c.price)]];
  if (c.mode === 'frakt') {
    rows.push([`Frakt${c.exact ? '' : ' (uppskattad)'}`, kr(c.shipping)]);
    if (c.protection) rows.push([`Köpskydd${c.exact ? '' : ' (uppskattat)'}`, kr(c.protection)]);
  }
  rows.push([`Total kostnad`, kr(c.total), 'total']);
  rows.push([`Marknadsvärde (${esc(d.market.basis || '')})`, kr(d.market.value)]);
  for (const x of d.deductions || []) rows.push([`Avdrag: ${esc(x.label)}`, '−' + kr(x.amount)]);
  rows.push([`Beräknad vinst`, (d.profit >= 0 ? '+' : '') + kr(d.profit), 'total']);
  return `<table>${rows.map(r => `<tr class="${r[2] || ''}"><td>${r[0]}</td><td>${r[1]}</td></tr>`).join('')}</table>`;
}

export function dealCard(d, { actions = '' } = {}) {
  const src = d.source === 'blocket' ? '<span class="pill blocket">Blocket</span>' : d.source === 'tradera' ? '<span class="pill tradera">Tradera</span>' : '<span class="pill blue">Inklistrad</span>';
  const ship = d.cost.mode === 'frakt' ? `<span class="pill">${ICONS.truck}Frakt</span>` : `<span class="pill">${ICONS.pin}Upphämtning</span>`;
  const loc = d.location ? `<span class="pill">${esc(d.location)}</span>` : '';
  const age = d.published ? `<span class="pill">${ago(d.published)}</span>` : '';
  const ask = d.market.ask, sold = d.market.sold, trend = d.market.trend;
  // Kort "varför" på kortet, den långa versionen i den utfällbara delen
  const short = [];
  if (d.priceRank != null && ask?.n) short.push(d.priceRank >= 100 ? `Billigast av ${ask.n} annonser` : `Billigare än ${d.priceRank} % av ${ask.n} annonser`);
  if (sold?.n) short.push(`<span class="nw">Tradera-median <b>${kr(trend ? trend.median30 : sold.median)}</b></span> <span class="nw">(${trend ? trend.n30 : sold.n} st${trend ? ', fallande' : ''})</span>`);
  const long = [];
  if (d.priceRank != null && ask?.n) long.push(`Billigare än ${d.priceRank} % av ${ask.n} liknande annonser på Blocket/Tradera (median ${kr(ask.median)}).`);
  if (sold?.n) long.push(trend
    ? `Sålt på Tradera senaste 30 dagarna: median ${kr(trend.median30)} (${trend.n30} st) – priset faller, 90-dagarsmedian ${kr(trend.median90)}.`
    : `Sålt på Tradera senaste 90 dagarna: median ${kr(sold.median)} (${sold.n} st${sold.basis ? ', ' + esc(sold.basis) : ''}).`);
  const uncertain = (sold?.n || 0) < 4;
  const defects = d.defects || [];
  const problems = d.problems || [];
  const defectBlock = defects.length ? `<div class="defects">${defects.map(x => `<div class="defect"><span class="pill red">${DEF_LABEL[x.type] || 'DEFEKT'}</span><div><b>${esc(x.label)}</b><q>${esc(x.quote)}</q></div></div>`).join('')}</div>` : '';
  // Rött = defekt eller bluffrisk. Övriga problem är saker att kolla = amber.
  // Granska: säg direkt varför (första orsaken visas i en egen rad och upprepas inte bland pillsen)
  const reviewLike = d.status === 'review' || defects.length;
  const headProblem = reviewLike && !defects.length ? problems[0] : null;
  const flags = [
    ...problems.filter(p => p !== headProblem).map(p =>`<span class="pill ${isRisk(p) ? 'red' : 'amber'}">${esc(p)}</span>`),
    ...(d.warnings || []).map(w => `<span class="pill amber soft">${esc(w)}</span>`),
    d.battery != null ? `<span class="pill ${d.battery < 80 ? 'amber' : ''}">Batteri ${d.battery} %</span>` : '',
    d.condition ? `<span class="pill">${esc(d.condition)}</span>` : '',
  ].filter(Boolean).join('');
  let reason = '';
  if (reviewLike) {
    const first = defects.length ? `${DEF_LABEL[defects[0].type] || 'DEFEKT'}: ${defects[0].label}` : problems[0];
    const more = (defects.length ? defects.length - 1 + problems.length : problems.length - 1);
    const red = defects.length || problems.some(isRisk);
    if (first) reason = `<div class="review-reason ${red ? 'red' : 'amber'}"><span>${esc(first)}</span>${more > 0 ? `<em>+${more}</em>` : ''}</div>`;
  }
  const soldList = sold?.examples?.length ? `<ul class="sold-list">${sold.examples.map(e => `<li><a href="${esc(e.url)}" target="_blank" rel="noopener">${esc(e.title)}</a><span class="num">${kr(e.price)} · ${esc(e.date || '')}</span></li>`).join('')}</ul><div class="attrib">Sålda priser från Tradera.</div>` : '';
  const c = d.cost;
  const paySub = c.mode === 'frakt' ? `${kr(c.price)} + frakt${c.protection ? ' + köpskydd' : ''}` : 'upphämtning';
  const profitClass = defects.length ? '' : (uncertain || d.status === 'review') ? ' uncertain' : '';
  return `<article class="deal${defects.length ? ' has-defect' : ''}" data-id="${esc(d.id)}" data-status="${esc(d.status || '')}">
    <div class="deal-top">
      <div class="deal-img" style="background-image:url('${esc(d.image || '')}')" role="img" aria-label="${esc(d.modelName)}"></div>
      <div class="deal-head">
        <h3 class="deal-title">${esc(d.modelName)}${d.specsText ? ` <span class="spec">${esc(d.specsText)}</span>` : ''}</h3>
        <p class="deal-sub" title="${esc(d.title)}">${esc(d.title)}</p>
      </div>
      <div class="deal-profit">
        <div class="profit-label">${defects.length ? 'Vinst om hel' : uncertain ? 'Osäker vinst' : 'Vinst'}</div>
        <div class="profit num${profitClass}" ${uncertain ? 'title="Bygger bara på utpriser – för få sålda jämförelser"' : ''}>${uncertain ? '≈ ' : ''}${d.profit >= 0 ? '+' : ''}${kr(d.profit)}</div>
      </div>
      <div class="deal-meta">${src}${ship}${loc}${age}</div>
    </div>
    ${reason}
    <div class="deal-prices">
      <div><small>Du betalar</small><b class="num">${kr(c.total)}</b><em>${paySub}</em></div>
      <div><small>Säljs för ≈</small><b class="num">${kr(d.market.value)}</b><em>säkerhet ${Math.round((d.market.confidence || 0) * 100)} %</em></div>
      <div class="score-cell" title="Score 0–100: vinst, marginal, säkerhet och hur billig den är mot alla andra"><small>Score</small><span class="score" style="--s:${d.score};--c:${defects.length ? 'var(--faint)' : d.score >= 60 ? 'var(--green)' : d.score >= 40 ? 'var(--amber)' : 'var(--red)'}"><span>${d.score}</span></span></div>
    </div>
    ${sellCompare(d)}
    ${defectBlock}
    ${short.length || flags ? `<div class="deal-why">${short.length ? `<div class="why-line">${short.join(' · ')}</div>` : ''}${flags ? `<div class="flags">${flags}</div>` : ''}</div>` : ''}
    <details><summary>Visa uträkning och annonstext</summary><div class="breakdown">${long.map(l => `<p class="why-long">${l}</p>`).join('')}${costBreakdown(d)}${soldList}${d.description ? `<div class="desc"><small>Säljarens beskrivning</small><p>${esc(d.description)}</p></div>` : ''}</div></details>
    <div class="deal-actions"><a class="btn primary" href="${esc(d.url)}" target="_blank" rel="noopener">${ICONS.external}Öppna annonsen</a>${actions}</div>
  </article>`;
}
