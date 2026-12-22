// Produkttolkning: avgör exakt vilken Apple-produkt en annons gäller, och om den är
// olämplig att flippa (trasig, låst, tillbehör, köpes, flera st, kopia ...).
// Allt är medvetet konservativt: hellre missa en deal än skicka en felaktig.

const STORAGE_GB = [16, 32, 64, 128, 256, 512, 1024, 2048, 4096, 8192];
const RAM_GB = [4, 8, 12, 16, 18, 24, 32, 36, 48, 64, 96, 128, 192];

export function normalize(s) {
  return (' ' + String(s || '') + ' ')
    .toLowerCase()
    .replace(/[\u00a0\u2009\u202f]/g, ' ')
    .replace(/[–—]/g, '-')
    .replace(/i\s?-?phone/g, 'iphone')
    .replace(/i\s?-?pad/g, 'ipad')
    .replace(/mac\s?-?book/g, 'macbook')
    .replace(/air\s?-?pods/g, 'airpods')
    .replace(/home\s?-?pod/g, 'homepod')
    .replace(/(iphone|ipad|series|ultra|watch|mini|air|pro|max|plus|se|gen)(\d)/g, '$1 $2')
    .replace(/(\d)(pro|max|plus|mini|gb|tb|mm|st\b)/g, '$1 $2')
    .replace(/pro\s*-?\s*max/g, 'pro max')
    .replace(/\s+/g, ' ');
}

// ---------- hjälpfunktioner ----------
const NEG = /\b(inga|ingen|inget|utan|ej|inte|aldrig|noll|0|fri från|free of|no)\b[^.,;!?\n]{0,22}$/;
// Hittar term, men ignorerar träffar som föregås av en negation ("inga sprickor", "utan skador").
function hasTerm(text, re) {
  const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
  let m;
  while ((m = g.exec(text))) {
    const before = text.slice(Math.max(0, m.index - 30), m.index);
    if (!NEG.test(before)) return m[0].trim();
    if (m.index === g.lastIndex) g.lastIndex++;
  }
  return null;
}

function storagesIn(t) {
  const out = new Set();
  const re = /(\d{1,4}(?:[.,]\d)?)\s?(tb|gb|g)\b/g;
  let m;
  while ((m = re.exec(t))) {
    let v = parseFloat(m[1].replace(',', '.'));
    if (m[2] === 'tb') v = v * 1024;
    out.add(Math.round(v));
  }
  return [...out];
}

// Lagringsvärden (filtrerar bort RAM-angivelser för datorer).
function pickStorage(t, { allowSmall = false } = {}) {
  const vals = storagesIn(t).filter(v => STORAGE_GB.includes(v) && (allowSmall || v >= 64));
  // "ram"-märkta värden bort
  const ramMarked = ramValues(t);
  const s = vals.filter(v => !ramMarked.includes(v) || v >= 256);
  const uniq = [...new Set(s)];
  if (uniq.length === 1) return uniq[0];
  return uniq.length === 0 ? null : 'ambiguous';
}

function ramValues(t) {
  const out = [];
  const re = /(\d{1,3})\s?gb\s?(?:ram|minne|unified|unifierat|arbetsminne|memory)|(?:ram|minne|arbetsminne)\s?:?\s?(\d{1,3})\s?gb/g;
  let m;
  while ((m = re.exec(t))) out.push(parseInt(m[1] || m[2], 10));
  // mönster "16/512", "16gb/512gb", "16 gb + 512 gb"
  const re2 = /\b(\d{1,2})\s?(?:gb)?\s?[\/+|]\s?(\d{3,4}|[1-8])\s?(gb|tb)?\b/g;
  while ((m = re2.exec(t))) {
    const a = parseInt(m[1], 10);
    if (RAM_GB.includes(a) && (m[3] || parseInt(m[2], 10) >= 128)) out.push(a);
  }
  return [...new Set(out)].filter(v => RAM_GB.includes(v));
}

function pickRam(t) {
  const r = ramValues(t);
  if (r.length === 1) return r[0];
  if (r.length > 1) return 'ambiguous';
  // Lösa små GB-värden (8 gb, 16 gb) i datortitlar = RAM
  const small = storagesIn(t).filter(v => RAM_GB.includes(v) && v <= 64 && v !== 32 && v !== 64);
  const u = [...new Set(small)];
  return u.length === 1 ? u[0] : null;
}

function pickChip(t) {
  const m = [...t.matchAll(/\bm\s?([1-5])\b(?:\s?-?\s?(pro|max|ultra))?/g)];
  const chips = [...new Set(m.map(x => 'm' + x[1] + (x[2] || '')))];
  if (chips.length === 1) return chips[0];
  return chips.length ? 'ambiguous' : null;
}

function pickYear(t) {
  const ys = [...new Set([...t.matchAll(/\b(20(?:0[89]|1\d|2[0-6]))\b/g)].map(m => +m[1]))];
  return ys.length === 1 ? ys[0] : (ys.length ? 'ambiguous' : null);
}

function pickSize(t, allowed) {
  const re = /\b(\d{2}(?:[.,]\d{1,2})?)\s?(?:"|”|''|tum|inch|in\b|-tum|-inch|tums|\s?″)/g;
  const out = new Set();
  let m;
  while ((m = re.exec(t))) out.add(parseFloat(m[1].replace(',', '.')));
  // "macbook pro 14" / "ipad pro 11" / "16 m1 pro" -> fristående storlek efter modellnamn
  const loose = t.match(/\b(?:air|pro|imac)\s(1[0-7](?:[.,]\d)?|2[47])\b(?!\s?(?:gb|tb|st|%|mm))/);
  if (loose) out.add(parseFloat(loose[1].replace(',', '.')));
  const closest = v => allowed.reduce((best, a) => (Math.abs(a.match - v) < Math.abs(best.match - v) ? a : best), allowed[0]);
  const mapped = [...out].map(v => { const c = closest(v); return Math.abs(c.match - v) < 0.35 ? c.size : null; }).filter(Boolean);
  const u = [...new Set(mapped)];
  return u.length === 1 ? u[0] : (u.length ? 'ambiguous' : null);
}

// ---------- uteslutningar ----------
const HARD_EXCLUDE = [
  [/\b(köpes|köper|söker|sökes|letar efter|wanted|bytes|byte mot|byte med|byta mot|byta med|byter mot|byter med|bytesaffär|bytesobjekt|önskas köpa|vill byta)\b/, 'Köpes/byte'],
  [/\b(trasig\w*|defekt\w*|sönder|spräck\w*|spruck\w*|sprick\w*|krossa\w*|kross\b|knäck\w*|vattenskad\w*|fuktskad\w*|skadad\w*|reservdel\w*|for parts|för delar|till delar|delar säljes)\b/, 'Trasig/skadad'],
  [/\b(fungerar (inte|ej)|funkar (inte|ej)|startar (inte|ej)|laddar (inte|ej)|går (inte|ej) att (starta|ladda|använda)|ur funktion|död pixel|döda pixlar|inbränd|inbränning|burn ?in|ghost ?touch|linjer i skärmen|grön linje|rosa linje|lila linje)\b/, 'Funktionsfel'],
  [/\b(face ?id|touch ?id)\s(fungerar|funkar|går) (inte|ej)|(utan|saknar|ingen|ej) (fungerande )?(face ?id|touch ?id)|(face ?id|touch ?id)\s(ur funktion|trasig|saknas|ej aktiv)/, 'Face ID/Touch ID fel'],
  [/\b(icloud ?-?låst|icloud ?lock|aktiveringslås\w*|activation lock|låst till (icloud|apple ?id|konto)|mdm|firmware ?lock|efi ?lock|bios ?lås|lösenordslåst|spärrad|svartlist\w*|blacklist\w*|operatörslåst|carrier locked|simlåst|sim-låst|låst till (telia|tele2|telenor|tre|3)|glömt (lösenord|koden|kod))\b/, 'Låst/spärrad'],
  [/\b(kopia|replika|replica|1:1|clone|klon|fake|fejk|oäkta|ej äkta|inte äkta|typ airpods|airpods-liknande|liknande airpods|lookalike|motsvarande|alternativ till)\b/, 'Kopia/ej äkta'],
  [/\b(\d+|två|tre|fyra|fem|flera)\s?(st|stycken|x)\b(?!\s?(skal|laddare|kabl\w*|fodral|armband|skärmskydd|glas))|\bx\s?[2-9]\b|\b(paket|lot|parti|bundle of|grossist|lager)\b/, 'Flera enheter'],
  [/\b(uthyres|hyr ut|hyres|att hyra)\b/, 'Uthyrning'],
  [/\b(bytt skärm|ej original ?skärm|inte original ?skärm|ej äkta skärm|non-?genuine|okänd del|unknown part|tredjepartsskärm|kopieskärm|aftermarket)\b/, 'Ej originaldelar'],
  [/\b(endast|bara|enbart|only)\s(kartong|lådan|låda|box|förpackning|kvitto|laddfodral|fodral|laddetui|case|vänster|höger|left|right|en lur|lur|kabel|laddare|stativ|fot|tangentbord)\b|\btom (kartong|låda|förpackning)\b/, 'Endast del/kartong'],
  [/\b(vänster|höger) (lur|airpod|hörlur)\b|\b(left|right) airpod\b|\benstaka lur\b|\bsaknar (en|ena|vänster|höger) (lur|airpod)/, 'Enstaka lur'],
];

// Tillbehörsannonser: "Skal till iPhone 15", "Laddare för MacBook"
const ACCESSORY_WORDS = /\b(skal|fodral|case|cover|skärmskydd|härdat glas|glas|laddare|laddkabel|kabel|adapter|hub|dockningsstation|docka|hållare|stativ|stand|armband|band|loop|remsa|väska|sleeve|tangentbord|keyboard|mus|trackpad|penna|pencil|stylus|airtag|magsafe|plånbok|linsskydd|batteripack|powerbank|dekal|skin|sticker|grip|kåpa|ram\b|reservdel|batteri till|skärm till|display till|kartong|box)\b/;
const FOR_DEVICE = /\b(till|för|for|passar|kompatibel med|compatible with|anpassad för)\s(?:en\s|din\s|alla\s)?(?:apple\s)?(iphone|ipad|macbook|imac|mac|apple watch|watch|airpods|homepod)/;

// Tillbehör/delar som säljs separat. Matchar även sammansättningar ("tangentbordsfodral", "mobilskal").
const STRONG_ACC = /(skal|fodral|etui|case|cover|skärmskydd|härdat glas|folio|palmrest|top ?case|bottom ?case|moderkort|logic ?board|logikkort|lcd|skärmpanel|display assembly|bakglas|baksida|kameralins|flexkabel|laddport|emc ?\d{4}|keyboard|tangentbord|laddare|kabel|armband|bergsloop|sportband|sportloop|milanese|länkarmband|solo loop)(?=\b|\s|$)/g;
const BUNDLE_BEFORE = /(?:^|\s)(med|i|inkl\.?|inklusive|ink|plus|samt|och|ingår|medföljer|även|extra|\+|&)\s[^,.;:!]{0,22}$/;
const BUNDLE_AFTER = /^\s?[\w\s]{0,12}\b(ingår|medföljer|följer med|på köpet|ingar|ingå)\b/;
function accessoryOnly(t) {
  STRONG_ACC.lastIndex = 0;
  let m;
  while ((m = STRONG_ACC.exec(t))) {
    const before = t.slice(Math.max(0, m.index - 28), m.index);
    const after = t.slice(m.index + m[0].length, m.index + m[0].length + 25);
    if (BUNDLE_BEFORE.test(before) || BUNDLE_AFTER.test(after)) continue;
    // "laddare", "kabel", "armband", "tangentbord" är vanliga i vanliga annonser – räknas bara om titeln BÖRJAR med dem
    if (/^(laddare|kabel|armband|keyboard|tangentbord|bergsloop|sportband|sportloop|milanese|länkarmband|solo loop)$/.test(m[0]) && m.index > 12) continue;
    return m[0];
  }
  return null;
}

export function detectExclusions(title, description = '') {
  const t = normalize(title);
  const all = normalize(title + ' . ' + description);
  const reasons = [];
  for (const [re, why] of HARD_EXCLUDE) {
    const hit = hasTerm(all, re);
    if (hit) reasons.push(`${why} ("${hit}")`);
  }
  const acc = accessoryOnly(t);
  if (acc) reasons.push(`Tillbehör/del ("${acc}")`);
  // AirPods: enstaka lur "(L)", "Vänster", "Höger"
  if (/\bairpods\b/.test(t) && /\b(vänster|höger|left|right)\b|\((l|r)\)|\bl\s?\/\s?r\b(?!.*\bpar\b)/.test(t) && !/\bvänster och höger\b|\bbåda\b/.test(t)) reasons.push('Enstaka lur');
  // Butiksannonser med flera modeller/priser: "iPhone 16Promax/16Pro/16 ... Fr"
  if (/\d{2}\s?(pro\s?max|pro|plus|mini)?\s?\/\s?\d{2}\b(?!\s?(gb|tb))/.test(t) || /\b(fr|från|fr\.)\s*$/.test(t.trim())) reasons.push('Butiksannons med flera modeller/priser');
  // Serviceannonser
  if (/\b(söker någon som|behöver hjälp (att|med)|reparation(er)? (av|utföres)|vi (lagar|reparerar|köper)|snabb (&|och) billig\b)/.test(t)) reasons.push('Service/köpannons');
  // Tillbehör: titeln handlar om en sak "till" en Apple-enhet, eller börjar med tillbehörsord
  if (FOR_DEVICE.test(t) && ACCESSORY_WORDS.test(t)) reasons.push('Tillbehör');
  else if (/^\s*(\S+\s){0,2}?(skal|fodral|case\b|skärmskydd|laddare|kabel|adapter|armband|hållare|stativ|väska|sleeve|airtag|magsafe|penna|apple pencil|pencil)\b/.test(t) && !/\b(med|inkl|\+|och)\b/.test(t.split(/(skal|fodral|laddare|armband)/)[0] || '')) reasons.push('Tillbehör');
  return [...new Set(reasons)];
}

// Uteslutningar som går att läsa ut ur beskrivningen (inte "köper" etc. – för vanligt i vanlig text)
export function detectDescriptionExclusions(description = '') {
  const d = normalize(description);
  const reasons = [];
  if (/\b(endast|bara|enbart|only|säljer (endast|bara))\s(den\s)?(vänster|höger|left|right)\s?(lur\w*|airpod\w*|hörlur\w*)?\b|\b(vänster|höger) (lur|airpod)\b.{0,30}\b(endast|bara|säljes)\b|\bsaknar (en|ena|vänster|höger) (lur|airpod)/.test(d)) reasons.push('Enstaka lur (beskrivning)');
  if (/\b(endast|bara|enbart)\s(kartong\w*|lådan|låda|box|förpackning\w*|laddfodral\w*|laddetui\w*|fodral\w*|case)\b/.test(d)) reasons.push('Endast del/kartong (beskrivning)');
  if (/\b(söker någon som kan|behöver hjälp (att|med) (byta|laga|reparera))\b/.test(d)) reasons.push('Serviceannons');
  // Butik med prislista: ≥4 rader "– 6 490 kr"
  if ((description.match(/(?:–|-|:)\s?\d[\d\s.]{2,7}\s?(kr|:-)/gi) || []).length >= 4) reasons.push('Butiksannons med prislista (oklart vilken modell priset gäller)');
  return reasons;
}

// Varningar som inte stoppar en deal men visas.
export function detectWarnings(title, description = '') {
  const all = normalize(title + ' . ' + description);
  const w = [];
  // (kosmetik och batteriservice hanteras mening för mening i defects.js)
  if (hasTerm(all, /\b(bytt batteri|nytt batteri|batteribyte|batteriet bytt|batteri bytt)\b/)) w.push('Batteri utbytt (kan visa "okänd del")');
  if (/\b(utan laddare|ingen laddare|laddare (medföljer|ingår) (ej|inte))\b/.test(all) && !/\biphone\b/.test(all)) w.push('Utan laddare');
  if (/\b(demo|visningsex\w*|utställningsex\w*)\b/.test(all)) w.push('Demo/visningsexemplar');
  if (/\b(läs (hela )?(beskrivning\w*|annonsen|texten)|se beskrivning\w*|obs!?)\b/.test(normalize(title))) w.push('Titeln ber dig läsa beskrivningen');
  if (/\b(refurb\w*|renoverad|grade [c-d]|klass c|skick c)\b/.test(all)) w.push('Renoverad/lägre grade');
  if (/\[[^\]]{0,60}(bekräfta|fyll i|ange|lägg till|insert|confirm)[^\]]{0,60}\]/i.test(description)) w.push('AI-mall i texten – säljaren vet kanske inte specen');
  return w;
}

export function batteryHealth(text) {
  const t = normalize(text);
  const m = t.match(/(?:batteri\w*|battery|bh|kapacitet|batterikapacitet|batterihälsa|maxkapacitet|max kapacitet)[^\d%]{0,18}(\d{2,3})\s?%/) ||
            t.match(/\b(\d{2,3})\s?%\s?(?:batteri\w*|battery|bh|kapacitet|batterihälsa|hälsa|🔋)/) ||
            t.match(/🔋\s?(\d{2,3})\s?%/);
  if (!m) return null;
  const v = parseInt(m[1], 10);
  return v >= 50 && v <= 100 ? v : null;
}

// "iPhone 16 Pro Max 256" – lagring utan "GB" direkt efter modellnamnet.
function bareStorageAfterModel(t, modelRe) {
  const m = t.match(new RegExp(modelRe.source + '\\s(64|128|256|512)\\b(?!\\s?(kr|:-|sek|mm|%|st))'));
  return m ? parseInt(m[1], 10) : null; // modelRe får inte ha fångande grupper
}

// ---------- produktfamiljer ----------
function parseIphone(t) {
  // Flera olika modellnummer i titeln => tvetydig (t.ex. "iPhone 13/14")
  const nums = [...new Set([...t.matchAll(/iphone\s(\d{1,2})(?!\s?(gb|tb|st|%|mm))/g)].map(m => m[1]))];
  if (nums.length > 1) return { ambiguous: 'Flera modeller i titeln' };
  if (/iphone\s\d{1,2}\s?(?:pro|plus|max|mini|air)?\s?\/\s?(?:air|pro|max|plus|mini|\d{1,2}\b(?!\s?(gb|tb)))/.test(t)) return { ambiguous: 'Flera modeller i titeln' };
  let m = t.match(/iphone\s(\d{1,2})\s?(e)?\b\s?(pro max|pro|plus|mini|max|air)?/);
  let model;
  if (m) {
    const n = parseInt(m[1], 10);
    if (n < 6 || n > 19) return null;
    let v = m[3] || '';
    if (m[2] === 'e') v = 'e';
    if (v === 'max') v = 'pro max';
    if (n === 7 || n === 8) { if (v && v !== 'plus') return null; }
    model = `iphone ${n}${v ? ' ' + v : ''}`;
  } else if ((m = t.match(/iphone\s(xs max|xs|xr|x)\b(\smax)?/))) {
    model = `iphone ${m[1]}${m[2] && m[1] === 'xs' ? ' max' : ''}`;
  } else if (/iphone\sse\b/.test(t)) {
    if (/\b(2022|3:e|3e|tredje|3rd|se 3|gen 3|5g)\b/.test(t)) model = 'iphone se 3';
    else if (/\b(2020|2:a|2a|andra|2nd|se 2|gen 2)\b/.test(t)) model = 'iphone se 2';
    else if (/\b(2016|första|1st)\b/.test(t)) model = 'iphone se 1';
    else return { ambiguous: 'iPhone SE utan generation' };
  } else if (/iphone\sair\b/.test(t)) {
    model = 'iphone air';
  } else return null;
  let storage = pickStorage(t, { allowSmall: true });
  if (storage == null) storage = bareStorageAfterModel(t, /iphone\s(?:\d{1,2}|x[sr]?|se|air)\s?e?\b(?:\s?(?:pro max|pro|plus|mini|air))?/);
  return { family: 'iphone', model, specs: { storage } };
}

const IPAD_SIZES = [
  { match: 7.9, size: '7.9' }, { match: 8.3, size: '8.3' }, { match: 9.7, size: '9.7' }, { match: 10.2, size: '10.2' },
  { match: 10.5, size: '10.5' }, { match: 10.9, size: '10.9' }, { match: 11, size: '11' }, { match: 12.9, size: '12.9' }, { match: 13, size: '13' },
];
function parseIpad(t) {
  if (!/\bipad\b/.test(t)) return null;
  let line = 'ipad';
  if (/ipad\s(pro)\b/.test(t)) line = 'ipad pro';
  else if (/ipad\s(air)\b/.test(t)) line = 'ipad air';
  else if (/ipad\s(mini)\b/.test(t)) line = 'ipad mini';
  const chip = pickChip(t);
  const year = pickYear(t);
  const genM = t.match(/\b(\d{1,2})\s?(?::?e|:a|a|th|nd|rd|st)?\s?(?:gen\b|gen\.|generation\w*|generationen)|(?:gen|generation)\s?(\d{1,2})\b/);
  let gen = genM ? parseInt(genM[1] || genM[2], 10) : null;
  // "iPad mini 6", "iPad Air 5", "iPad 9" (inte Pro – där är talet skärmstorlek)
  if (!gen && line !== 'ipad pro') {
    const g2 = t.match(/ipad(?:\s(?:mini|air))?\s(\d{1,2})\b(?!\s?(?:gb|tb|st|"|tum|inch|[.,]\d))/);
    if (g2) gen = parseInt(g2[1], 10);
  }
  let size = pickSize(t, IPAD_SIZES);
  if (size === 'ambiguous') return { ambiguous: 'Flera skärmstorlekar' };
  let tag = null;
  if (line === 'ipad') {
    if (/\ba16\b/.test(t) || gen === 11 || year === 2025) tag = 'g11';
    else if (gen && gen >= 5 && gen <= 10) tag = 'g' + gen;
    else if (year) tag = { 2017: 'g5', 2018: 'g6', 2019: 'g7', 2020: 'g8', 2021: 'g9', 2022: 'g10' }[year] || null;
  } else if (line === 'ipad air') {
    if (chip === 'm3' || year === 2025) tag = 'm3';
    else if (chip === 'm2' || year === 2024) tag = 'm2';
    else if (chip === 'm1' || gen === 5 || year === 2022) tag = 'm1';
    else if (gen === 4 || year === 2020) tag = 'g4';
    else if (gen === 3 || year === 2019) tag = 'g3';
    else if (gen === 2 || year === 2014) tag = 'g2';
  } else if (line === 'ipad mini') {
    if (/\ba17\b/.test(t) || gen === 7 || year === 2024) tag = 'g7';
    else if (gen === 6 || year === 2021) tag = 'g6';
    else if (gen === 5 || year === 2019) tag = 'g5';
    else if (gen === 4 || year === 2015) tag = 'g4';
  } else if (line === 'ipad pro') {
    if (chip === 'm5' || year === 2025) tag = 'm5';
    else if (chip === 'm4' || year === 2024) tag = 'm4';
    else if (chip === 'm2' || year === 2022) tag = 'm2';
    else if (chip === 'm1' || year === 2021) tag = 'm1';
    else if (year === 2020) tag = '2020';
    else if (year === 2018) tag = '2018';
    else if (year === 2017) tag = '2017';
    else if (gen && size) {
      if (size === '11') tag = { 1: '2018', 2: '2020', 3: 'm1', 4: 'm2' }[gen] || null;
      if (size === '12.9') tag = { 3: '2018', 4: '2020', 5: 'm1', 6: 'm2' }[gen] || null;
    }
    if (size === '13' && !tag) tag = null;
    if (!size && (tag === 'm4' || tag === 'm5')) size = null;
  }
  if (chip === 'ambiguous' || year === 'ambiguous') return { ambiguous: 'Tvetydig generation' };
  if (!tag) return { ambiguous: `${line} utan generation/chip` };
  if (line === 'ipad pro' && !size) return { ambiguous: 'iPad Pro utan storlek' };
  if (line === 'ipad air' && (tag === 'm2' || tag === 'm3') && !size) {
    size = '11';
    // 13" anges nästan alltid; saknas storlek antas 11" (det billigare) = konservativt
  }
  if (size === '13' && line === 'ipad pro' && (tag === 'm1' || tag === 'm2' || tag === '2018' || tag === '2020')) size = '12.9';
  // M4/M5 Pro och Air M2/M3 säljs som 11" och 13" (skärmen är 10,9/12,9 – samma modell)
  if ((line === 'ipad pro' && (tag === 'm4' || tag === 'm5')) || (line === 'ipad air' && (tag === 'm2' || tag === 'm3'))) {
    if (size === '10.9') size = '11';
    if (size === '12.9') size = '13';
  }
  const cellular = /\b(cellular|4g|5g|lte|sim|wifi ?\+ ?cell|wi-fi ?\+ ?cell)\b/.test(t) && !/\b(utan|ej|ingen) (sim|cellular|4g|5g)\b/.test(t) ? 1 : 0;
  const storage = pickStorage(t, { allowSmall: true });
  const model = `${line} ${tag}${line === 'ipad pro' || (line === 'ipad air' && size && ['m2','m3'].includes(tag)) ? ' ' + size + '"' : ''}`;
  return { family: 'ipad', model, specs: { storage, cellular } };
}

const MB_SIZES = [
  { match: 13, size: '13' }, { match: 13.3, size: '13' }, { match: 13.6, size: '13' }, { match: 14, size: '14' }, { match: 14.2, size: '14' },
  { match: 15, size: '15' }, { match: 15.3, size: '15' }, { match: 15.4, size: '15' }, { match: 16, size: '16' }, { match: 16.2, size: '16' },
];
function parseMacbook(t) {
  if (!/\bmacbook\b/.test(t)) return null;
  // Apples modellnummer avslöjar M1-maskiner som annars ser ut som "MacBook Pro 13 2020"
  if (/\ba2338\b/.test(t) && !/\bm\s?[1-5]\b/.test(t)) t = t + ' m1 ';
  if (/\ba2337\b/.test(t) && !/\bm\s?[1-5]\b/.test(t)) t = t + ' m1 ';
  if (/\b(a2251|a2289)\b/.test(t) && !/\bm\s?[1-5]\b/.test(t)) t = t + ' intel 2020 13 tum ';
  if (/\ba2179\b/.test(t) && !/\bm\s?[1-5]\b/.test(t)) t = t + ' intel 2020 13 tum ';
  if (/\ba2141\b/.test(t) && !/\bm\s?[1-5]\b/.test(t)) t = t + ' intel 2019 16 tum ';
  let line = /macbook\s(?:\w+\s)?pro\b/.test(t) ? 'macbook pro' : /macbook\s(?:\w+\s)?air\b/.test(t) ? 'macbook air' : null;
  if (!line) return { ambiguous: 'MacBook utan Air/Pro' };
  const chip = pickChip(t);
  if (chip === 'ambiguous') return { ambiguous: 'Flera chip nämns' };
  let size = pickSize(t, MB_SIZES);
  if (size === 'ambiguous') return { ambiguous: 'Flera storlekar' };
  let gen;
  if (chip) {
    // Storlek härleds där bara en finns
    if (line === 'macbook air') {
      if (chip === 'm1') size = '13';
      if (!size) size = '13'; // 15" anges nästan alltid; annars konservativt 13"
      if (chip.length > 2) return { ambiguous: 'Ogiltigt chip för Air' };
    } else {
      if (chip === 'm1' || chip === 'm2') { if (!size) size = '13'; }
      if (/m[1-5](pro|max)/.test(chip) && !size) return { ambiguous: 'MacBook Pro utan storlek' };
      if (chip === 'm3' || chip === 'm4' || chip === 'm5') size = size || '14';
    }
    gen = chip;
  } else {
    const year = pickYear(t);
    if (!year || year === 'ambiguous') return { ambiguous: 'MacBook utan chip/årtal' };
    if (year >= 2021) return { ambiguous: 'Årtal men inget chip' };
    // 2020 finns både med Intel och M1 – kräver att Intel nämns
    if (year === 2020 && !/\b(intel|i[3579]|ghz|iris|four thunderbolt|4 thunderbolt)\b|\bquad[- ]?core|\bdual[- ]?core|\d[.,]\d\s?ghz/.test(t)) return { ambiguous: 'MacBook 2020 – Intel eller M1?' };
    if (!size) return { ambiguous: 'Intel-MacBook utan storlek' };
    gen = 'intel ' + year;
  }
  const ram = pickRam(t);
  const storage = pickStorage(t);
  return { family: 'macbook', model: `${line} ${gen} ${size}"`, specs: { ram: ram === 'ambiguous' ? 'ambiguous' : ram, storage } };
}

function parseDesktopMac(t) {
  let m;
  if (/\bimac\b/.test(t)) {
    const chip = pickChip(t);
    if (chip === 'ambiguous') return { ambiguous: 'Flera chip' };
    if (chip) {
      if (!['m1', 'm3', 'm4'].includes(chip)) return { ambiguous: 'Okänt iMac-chip' };
      return { family: 'imac', model: `imac 24" ${chip}`, specs: { ram: pickRam(t), storage: pickStorage(t) } };
    }
    const year = pickYear(t);
    const size = /\b27\b|27"|27 tum/.test(t) ? '27' : /\b21[.,]5\b|21"|21 tum|\b21\b/.test(t) ? '21.5' : null;
    if (!year || year === 'ambiguous' || !size) return { ambiguous: 'iMac utan chip/årtal/storlek' };
    return { family: 'imac', model: `imac ${size}" intel ${year}`, specs: { ram: pickRam(t), storage: pickStorage(t) } };
  }
  if ((m = t.match(/\bmac\s?mini\b/))) {
    const chip = pickChip(t);
    if (!chip || chip === 'ambiguous') {
      const year = pickYear(t);
      if (year && year !== 'ambiguous' && year <= 2020 && /intel|i[357]\b/.test(t)) return { family: 'macmini', model: `mac mini intel ${year}`, specs: { ram: pickRam(t), storage: pickStorage(t) } };
      return { ambiguous: 'Mac mini utan chip' };
    }
    return { family: 'macmini', model: `mac mini ${chip}`, specs: { ram: pickRam(t), storage: pickStorage(t) } };
  }
  if (/\bmac\s?studio\b/.test(t)) {
    const chip = pickChip(t);
    if (!chip || chip === 'ambiguous' || !/(max|ultra)$/.test(chip)) return { ambiguous: 'Mac Studio utan chip' };
    return { family: 'macstudio', model: `mac studio ${chip}`, specs: { ram: pickRam(t), storage: pickStorage(t) } };
  }
  if (/\bstudio display\b/.test(t)) {
    const nano = /nano/.test(t) ? 1 : 0;
    return { family: 'display', model: 'studio display', specs: { nano } };
  }
  return null;
}

function parseWatch(t) {
  if (!/\b(apple watch|iwatch|watch (series|se|ultra))\b/.test(t)) return null;
  let model;
  let m;
  if ((m = t.match(/\bultra\s?(\d)?\b/))) {
    const g = m[1] ? parseInt(m[1], 10) : (/\b2023\b/.test(t) ? 2 : /\b2025\b/.test(t) ? 3 : /\b2022\b/.test(t) ? 1 : null);
    if (!g) return { ambiguous: 'Ultra utan generation' };
    model = `watch ultra ${g}`;
  } else if ((m = t.match(/\bse\b\s?(\d|\(?\d:?(?:a|e|nd|rd)\)?|2020|2022|2023|2025)?/))) {
    const raw = t.match(/\bse\b.{0,25}/)[0];
    let g = null;
    if (/\b(3|3:e|tredje|3rd|2025)\b/.test(raw)) g = 3;
    else if (/\b(2|2:a|andra|2nd|2022|2023)\b/.test(raw)) g = 2;
    else if (/\b(1|första|1st|2020)\b/.test(raw)) g = 1;
    if (!g) return { ambiguous: 'Watch SE utan generation' };
    model = `watch se ${g}`;
  } else if ((m = t.match(/\b(?:series|serie|s)\s?(\d{1,2})\b(?!\s?(gb|mm))/)) || (m = t.match(/apple watch\s(\d{1,2})\b(?!\s?(gb|mm))/))) {
    const g = parseInt(m[1], 10);
    if (g < 3 || g > 12) return null;
    model = `watch s${g}`;
  } else return { ambiguous: 'Apple Watch utan modell' };
  const sizes = [...new Set([...t.matchAll(/\b(38|40|41|42|44|45|46|49)\s?mm\b/g)].map(x => x[1]))];
  let size = sizes.length === 1 ? sizes[0] : null;
  if (sizes.length > 1) return { ambiguous: 'Flera storlekar' };
  if (model.startsWith('watch ultra')) size = '49';
  if (!size) return { ambiguous: 'Apple Watch utan storlek (mm)' };
  const material = /\b(titan|titanium)\b/.test(t) && !model.includes('ultra') ? ' titan' : /\b(rostfri\w*|stainless|stål|steel|hermès|hermes)\b/.test(t) ? ' stål' : '';
  const cellular = /\b(cellular|cell|4g|lte|esim|gps ?\+ ?cell\w*)\b/.test(t) ? 1 : 0;
  return { family: 'watch', model: `${model} ${size}mm${material}`, specs: { cellular } };
}

function parseAirpods(t) {
  if (!/\bairpods\b/.test(t)) return null;
  let model;
  if (/airpods max/.test(t)) model = /usb-?c|2024|lightning/.test(t) ? (/usb-?c|2024/.test(t) ? 'airpods max usb-c' : 'airpods max') : 'airpods max';
  else if (/airpods pro/.test(t)) {
    if (/\bpro\s?3\b|3:e gen|tredje gen/.test(t)) model = 'airpods pro 3';
    else if (/\bpro\s?2\b|2:a gen|andra gen|2nd gen|usb-?c|\b2023\b|\b2022\b/.test(t)) model = 'airpods pro 2';
    else if (/\b(1:a|första|1st|2019|2021)\b/.test(t)) model = 'airpods pro 1';
    else return { ambiguous: 'AirPods Pro utan generation' };
  } else {
    const m = t.match(/airpods\s?(\d)\b|(\d)\s?(?::a|:e|nd|rd|th)?\s?gen/);
    const g = m ? parseInt(m[1] || m[2], 10) : null;
    if (!g || g > 4) return { ambiguous: 'AirPods utan generation' };
    model = g === 4 ? (/\banc\b|brusreduc|noise cancel|aktiv brus/.test(t) ? 'airpods 4 anc' : 'airpods 4') : `airpods ${g}`;
  }
  return { family: 'airpods', model, specs: {} };
}

function parseTvHome(t) {
  if (/\bapple tv\b/.test(t)) {
    if (/\b(app|abonnemang|prenumeration|tv\+|tv plus|kod|gift)\b/.test(t) && !/\b4k\b/.test(t)) return null;
    let gen;
    if (/\b4k\b/.test(t)) {
      if (/\b(2022|3:e|tredje|3rd|gen 3|3 gen)\b/.test(t)) gen = '4k 3';
      else if (/\b(2021|2:a|andra|2nd|gen 2|2 gen)\b/.test(t)) gen = '4k 2';
      else if (/\b(2017|1:a|första|1st)\b/.test(t)) gen = '4k 1';
      else return { ambiguous: 'Apple TV 4K utan generation' };
    } else if (/\bhd\b|\b4:e gen|\b2015\b/.test(t)) gen = 'hd';
    else return { ambiguous: 'Apple TV utan modell' };
    return { family: 'appletv', model: `apple tv ${gen}`, specs: { storage: pickStorage(t, { allowSmall: true }) } };
  }
  if (/\bhomepod\b/.test(t)) {
    if (/homepod mini/.test(t)) return { family: 'homepod', model: 'homepod mini', specs: {} };
    if (/\b(2|2:a|andra|2nd|2023)\b/.test(t)) return { family: 'homepod', model: 'homepod 2', specs: {} };
    if (/\b(1|1:a|första|1st|2018)\b/.test(t)) return { family: 'homepod', model: 'homepod 1', specs: {} };
    return { ambiguous: 'HomePod utan generation' };
  }
  return null;
}

/**
 * Tolkar en annons. Returnerar
 *  { ok: true, family, model, specs, key }                 – identifierad
 *  { ok: false, reason }                                    – kan inte identifieras säkert
 * Uteslutningar (trasig etc.) hanteras separat i detectExclusions.
 */
export function parseListing(title, { extras = {}, hint = null } = {}) {
  const t = normalize(title);
  // Icke-Apple-produkter i "iphone"-sökningar etc.
  if (/\b(samsung|galaxy|huawei|xiaomi|oneplus|pixel|motorola|nokia|sony xperia|lenovo|asus|hp|dell|acer|surface|garmin|fitbit|jabra|bose|beats)\b/.test(t) && !/\b(apple|iphone|ipad|macbook|airpods)\b.*\b(och|\+|med)\b/.test(t)) {
    if (!/\b(iphone|ipad|macbook|imac|airpods|apple watch|homepod|apple tv)\b/.test(t)) return { ok: false, reason: 'Ej Apple' };
  }
  const tryOrder = hint === 'watch' ? [parseWatch, parseIphone, parseIpad, parseMacbook, parseDesktopMac, parseAirpods, parseTvHome]
    : [parseIphone, parseIpad, parseMacbook, parseDesktopMac, parseWatch, parseAirpods, parseTvHome];
  // Ett iPhone/iPad-ord i en MacBook-titel ("MacBook + iPhone") => flera produkter
  const families = ['iphone', 'ipad', 'macbook', 'imac', 'mac mini', 'mac studio', 'apple watch', 'airpods', 'homepod', 'apple tv']
    .filter(f => new RegExp('\\b' + f + '\\b').test(t));
  // Flera produkter för samma pris ("iPhone 14 + AirPods") går inte att värdera säkert.
  if (families.length > 1) return { ok: false, reason: 'Flera produkter i samma annons' };
  for (const fn of tryOrder) {
    const r = fn(t);
    if (!r) continue;
    if (r.ambiguous) return { ok: false, reason: r.ambiguous };
    // Komplettera lagring från Blocket-fält
    if (r.specs && 'storage' in r.specs && (r.specs.storage == null) && extras.memory_size) {
      const s = pickStorage(normalize(extras.memory_size), { allowSmall: true });
      if (typeof s === 'number') r.specs.storage = s;
    }
    for (const [k, v] of Object.entries(r.specs || {})) if (v === 'ambiguous') return { ok: false, reason: `Tvetydig ${k === 'storage' ? 'lagring' : k}` };
    r.model = r.model.replace(/\s+/g, ' ').trim();
    return { ok: true, ...r, key: r.model };
  }
  return { ok: false, reason: 'Okänd produkt' };
}

export function describeSpecs(specs = {}) {
  const parts = [];
  if (specs.ram) parts.push(`${specs.ram} GB RAM`);
  if (specs.storage) parts.push(specs.storage >= 1024 ? `${specs.storage / 1024} TB` : `${specs.storage} GB`);
  if (specs.cellular) parts.push('Cellular');
  if (specs.nano) parts.push('Nanotexturglas');
  return parts.join(' · ');
}

export function prettyModel(model) {
  return model
    .replace(/\biphone\b/, 'iPhone').replace(/\bipad\b/, 'iPad').replace(/\bmacbook\b/, 'MacBook').replace(/\bimac\b/, 'iMac')
    .replace(/\bmac mini\b/, 'Mac mini').replace(/\bmac studio\b/, 'Mac Studio').replace(/\bstudio display\b/, 'Studio Display')
    .replace(/^watch\b/, 'Apple Watch').replace(/\bairpods\b/, 'AirPods').replace(/\bapple tv\b/, 'Apple TV').replace(/\bhomepod\b/, 'HomePod')
    .replace(/\bpro max\b/, 'Pro Max').replace(/\bpro\b/g, 'Pro').replace(/\bmax\b/g, 'Max').replace(/\bplus\b/, 'Plus').replace(/\bmini\b/g, 'mini')
    .replace(/\bair\b/g, 'Air').replace(/\bultra\b/g, 'Ultra').replace(/\bse\b/, 'SE').replace(/\bs(\d+)\b/, 'Series $1')
    .replace(/\bm([1-5])(pro|max|ultra)?\b/g, (_, n, v) => 'M' + n + (v ? ' ' + v[0].toUpperCase() + v.slice(1) : ''))
    .replace(/\bg(\d+)\b/, '(gen $1)').replace(/\b4k\b/, '4K').replace(/\bxs max\b/, 'XS Max').replace(/\bxs\b/, 'XS').replace(/\bxr\b/, 'XR').replace(/\bx\b/, 'X')
    .replace(/\bintel\b/, 'Intel').replace(/\banc\b/, 'ANC').replace(/\busb-c\b/, 'USB-C').replace(/\btitan\b/, 'titan').replace(/\bstål\b/, 'stål');
}
