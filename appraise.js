// "Värdera en annons": klistra in en annons (t.ex. från Facebook Marketplace) och få marknadsvärde,
// vinst och defektflaggor. Körs helt i webbläsaren med samma tolkare som datorn använder.
import { parseListing, detectExclusions, batteryHealth, prettyModel, describeSpecs } from './lib/parser.js';
import { analyzeText, conditionLevel } from './lib/defects.js';
import { dealCard, kr, esc } from './cards.js';

let marketCache = null;
async function market(base) {
  if (marketCache && Date.now() - marketCache.at < 10 * 60000) return marketCache.data;
  const r = await fetch(base + 'data/market.json?t=' + Date.now(), { cache: 'no-store' });
  marketCache = { at: Date.now(), data: await r.json() };
  return marketCache.data;
}

function findPrice(text) {
  const m = text.match(/(\d{1,3}(?:[ .\u00a0\u202f]\d{3})+|\d{3,6})\s?(?:kr|sek|:-)/i) || text.match(/^\s*(\d{1,3}(?:[ .\u00a0\u202f]\d{3})+|\d{3,6})\s*$/m);
  return m ? parseInt(m[1].replace(/[^\d]/g, ''), 10) : null;
}

export function appraise(text, { price, shipping = 0 }, mk) {
  const lines = text.split('\n').map(s => s.trim()).filter(Boolean);
  // Titel = första raden som nämner en Apple-produkt, annars första raden
  const title = lines.find(l => /iphone|ipad|macbook|imac|mac mini|mac studio|apple watch|airpods|homepod|apple tv|studio display/i.test(l)) || lines[0] || '';
  const description = lines.filter(l => l !== title).join('\n');
  price = price || findPrice(text);
  let p = parseListing(title);
  if (!p.ok) { const p2 = parseListing(lines.slice(0, 3).join(' ')); if (p2.ok) p = p2; }
  if (p.ok && p.specs && 'storage' in p.specs && p.specs.storage == null) {
    const p3 = parseListing(title + ' ' + description.slice(0, 400));
    if (p3.ok && p3.key === p.key && typeof p3.specs.storage === 'number') p.specs.storage = p3.specs.storage;
  }
  if (!p.ok) return { error: `Kunde inte avgöra exakt modell: ${p.reason}. Ta med modell, lagring (t.ex. 128 GB) och för Mac även chip och storlek.` };
  if (!price) return { error: 'Hittade inget pris. Fyll i priset i rutan.' };
  const key = p.key + '|' + JSON.stringify(p.specs);
  const baseKey = p.key + '|' + JSON.stringify(Object.fromEntries(Object.keys(p.specs).map(k => [k, null])));
  const m = mk.table[key] || null;
  const fallback = !m && mk.table[baseKey];
  const mv = m || fallback;
  if (!mv) return { error: `Inte tillräckligt med jämförbara annonser för ${prettyModel(p.key)} ${describeSpecs(p.specs)} för ett säkert marknadsvärde.` };
  const exclusions = detectExclusions(title, '');
  const analysis = analyzeText(title, description);
  const deductions = [];
  const bh = batteryHealth(text);
  const BS = { iphone: 800, ipad: 1200, macbook: 2000, watch: 900 };
  if (bh != null && bh < 80 && BS[p.family]) deductions.push({ label: `Batterihälsa ${bh} % – batteribyte`, amount: BS[p.family] });
  const cl = conditionLevel((text.match(/skick:?\s*([^\n.]{3,40})/i) || [])[1]);
  if (cl?.level === 'worn') deductions.push({ label: 'Synligt använd (−8 %)', amount: Math.round(mv.v * 0.08) });
  const total = price + (+shipping || 0);
  const profit = mv.v - total - deductions.reduce((a, d) => a + d.amount, 0);
  const margin = profit / total;
  const problems = [...exclusions];
  if (fallback) problems.push('Värderad som basmodell (spec okänd) – konservativt');
  if (!mv.ok) problems.push('Marknadspriserna spretar – osäkert värde');
  if (price < mv.v * 0.45) problems.push('Misstänkt lågt pris – kolla efter bedrägeri eller dolda fel');
  if (total > mk.maxCost) problems.push(`Över maxbudget (${kr(mk.maxCost)})`);
  let score = profit > 0 ? Math.round(35 * Math.min(1, profit / 3000) + 25 * Math.min(1, margin / 0.4) + 25 * mv.c + 7) : 0;
  if (analysis.defects.length) score = Math.min(score, 30);
  return {
    d: {
      id: 'appraise', source: 'manual', url: '', title, image: null, location: '', published: null, family: p.family,
      model: p.key, specs: p.specs, modelName: prettyModel(p.key), specsText: describeSpecs(p.specs), condition: cl?.label || null, battery: bh,
      cost: { price, shipping: +shipping || 0, protection: 0, total, mode: +shipping ? 'frakt' : 'upphämtning', exact: true },
      market: { value: mv.v, basis: mv.b, confidence: mv.c, ask: mv.an ? { n: mv.an, median: mv.am } : null, sold: mv.sn ? { n: mv.sn, median: mv.sm } : null },
      deductions, profit, margin: Math.round(margin * 1000) / 10, score, priceRank: null,
      defects: analysis.defects, warnings: analysis.warnings.map(w => w.label), problems, description,
    },
    verdict: analysis.defects.length || exclusions.length ? 'bad' : profit >= mk.minProfit && !problems.length ? 'good' : profit >= mk.minProfit ? 'check' : 'no',
  };
}

export function mountAppraiser(root, { base = './' } = {}) {
  root.innerHTML = `
    <div class="appraise">
      <label class="f-area"><span>Klistra in annonsen (titel + text) från t.ex. Facebook Marketplace</span>
        <textarea id="apText" rows="6" placeholder="iPhone 15 Pro 256 GB&#10;4 500 kr&#10;Fint skick, batterihälsa 89 %…"></textarea></label>
      <div class="ap-row">
        <label class="f-small"><span>Pris (kr)</span><input id="apPrice" inputmode="numeric" placeholder="auto"></label>
        <label class="f-small"><span>Frakt (kr)</span><input id="apShip" inputmode="numeric" placeholder="0"></label>
        <button class="btn primary" id="apGo">Värdera</button>
      </div>
      <p class="err" id="apErr" hidden></p>
      <div id="apOut"></div>
    </div>`;
  const $ = s => root.querySelector(s);
  let last = null;
  document.addEventListener('swappie', () => last?.());   // Swappie-pris öppnat/sparat: rita om resultatet
  $('#apGo').addEventListener('click', async () => {
    const err = $('#apErr'); err.hidden = true; $('#apOut').innerHTML = '';
    const text = $('#apText').value.trim();
    if (!text) { err.textContent = 'Klistra in annonsens text först.'; err.hidden = false; return; }
    try {
      const mk = await market(base);
      const r = appraise(text, { price: parseInt(($('#apPrice').value || '').replace(/\D/g, ''), 10) || null, shipping: parseInt(($('#apShip').value || '0').replace(/\D/g, ''), 10) || 0 }, mk);
      if (r.error) { err.textContent = r.error; err.hidden = false; return; }
      const V = { good: ['green', 'Bra deal'], check: ['amber', 'Lönsam – men kolla flaggorna'], no: ['', 'Inte lönsam nog'], bad: ['red', 'Defekt/olämplig – köp inte för flipp'] }[r.verdict];
      const draw = () => $('#apOut').innerHTML = `<div class="verdict ${V[0]}">${V[1]}${r.verdict !== 'bad' ? ` · ${r.d.profit >= 0 ? '+' : ''}${kr(r.d.profit)}` : ''}</div>` + dealCard(r.d).replace(/<div class="deal-actions">[\s\S]*?<\/div>\s*<\/article>/, '</article>');
      last = draw; draw();
    } catch (e) { err.textContent = 'Kunde inte hämta marknadsdata: ' + e.message; err.hidden = false; }
  });
}
