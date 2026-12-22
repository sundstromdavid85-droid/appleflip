// Läser HELA annonstexten mening för mening och hittar fel, lås, bedrägeririsk och skick.
// Varje fynd citerar meningen det kommer från, så att appen kan visa sammanhanget.
import { normalize } from './parser.js';

// Negationer som tar udden av ett substantiv ("inga sprickor", "utan skador", "inte låst").
// Negationen måste stå NÄRA (högst ett ord emellan, eller en uppräkning "inga repor eller sprickor").
// "inte så tydlig spricka" / "knappt synlig spricka" är INTE negation – sprickan finns.
const NEG_FULL = /^(inga|ingen|inget|utan|ej|inte|aldrig|noll|fri från|fritt från|helt fri från|aldrig haft|aldrig varit|inte en enda|nästan inga|inga som helst|utan några|borttag\w*|avstängd\w*|avstängt|avaktiver\w*|frånkopplad\w*|utloggad\w*)$/;
// Gradadverb mellan negation och substantiv betyder att felet FINNS ("inte så tydlig spricka")
const INTENSIFIER = /^(så|särskilt|speciellt|jätte|super|alltför|riktigt|väldigt|direkt|nämnvärt)$/;
const CONJ = /^(eller|och|samt|el|el\.|,|\/|&)$/;
function negatedBefore(before) {
  const tok = before.replace(/[,/]/g, ' $& ').trim().split(/\s+/).filter(Boolean);
  for (let i = tok.length - 1; i >= Math.max(0, tok.length - 8); i--) {
    for (const span of [3, 2, 1]) {
      if (i - span + 1 < 0) continue;
      if (!NEG_FULL.test(tok.slice(i - span + 1, i + 1).join(' '))) continue;
      const between = tok.slice(i + 1);
      if (between.some(w => INTENSIFIER.test(w))) return false;
      const conj = between.filter(w => CONJ.test(w)).length;
      const words = between.length - conj;
      // "inga sprickor", "inga synliga sprickor", "inga repor eller sprickor"
      return words <= 1 + conj * 2;
    }
  }
  return false;
}
const NEG_AFTER = /^[^.!?]{0,4}(:|-)?\s?(nej|inga|ingen|0|finns (inte|ej)|förekommer (inte|ej)|borttag\w*|avstängt|avstängd|avaktiverat|är av\b|är borttaget)\b/;
// "mindre skador", "kosmetiska skador", "små märken" = kosmetiskt, inte defekt
const COSMETIC_BEFORE = /\b(små|mindre|ytliga|ytlig|kosmetiska|kosmetisk|lätta|lite|några få|få|minimala|knappt synliga|obetydliga)[\s/]+([\wåäö]+(\s|\/|\soch\s|\s?,\s?)+){0,2}$/;
// Reparerad hos Apple / auktoriserad verkstad = inte en kvarvarande defekt
const APPLE_REPAIRED = /\b(av apple|hos apple|apple ?-?auktoriserad\w*|auktoriserad (verkstad|serviceverkstad|service)|apple store|apple ?-?verkstad|originaldel\w* från apple)\b/;

// [typ, etikett, regex, negationskänslig]
// typ: locked | scam | asis | broken | parts | nonoriginal  (alla = defekt)  ·  cosmetic | battery (= varning)
const RULES = [
  // Låst / spärrad / kommer inte in
  ['locked', 'Kodlåst – kommer inte in', /\b(kommer|kom|kan|går)\s(ej|inte|aldrig)\s(att\s)?(in\b|komma in|låsa upp|logga in|ta sig in|öppna (den|telefonen|datorn))/, false],
  ['locked', 'Kodlåst – kod saknas', /\b(glömt|glömd|glömde|tappat bort|vet (ej|inte)|okänd|saknar)\s(bort\s)?(\w+\s)?(kod|koden|lösenord\w*|pin\w*|skärmkod\w*|lösen|apple ?id\w*|inloggning\w*)\b/, false],
  ['locked', 'Kodlåst – kod krävs', /\b(kod|koden|lösenord\w*|pin|pinkod\w*|skärmkod\w*|lösenkod\w*|passcode)\s(som\s)?(krävs|behövs|saknas|efterfrågas|frågas efter)\b|\bendast pin\b|\bpin som krävs\b/, false],
  ['locked', 'Låst till konto/iCloud', /\b(icloud ?-?låst\w*|icloud ?lock\w*|aktiveringslås\w*|activation lock|låst till (ett |en )?(icloud|apple ?id|konto|annan)|apple ?id ?-?låst|kopplad till (någon annans|ett annat|annat) (konto|apple ?id))\b/, true],
  ['locked', 'Inaktiverad/spärrad', /\b(är inaktiverad|iphone (är )?inaktiverad|ipad (är )?inaktiverad|otillgänglig|security lockout|säkerhetsspärr\w*|spärrad|svartlist\w*|blacklist\w*|imei ?-?spärr\w*|rapporterad (stulen|förlorad)|mdm|företagsprofil\w*|fjärrhanter\w*|remote management|firmware ?-?lås\w*|efi ?-?lås\w*|bios ?-?lås\w*)\b/, true],
  ['locked', 'Operatörslåst', /\b(operatörslåst|operatörs-låst|simlåst|sim ?-?låst|carrier lock\w*|låst (till|hos) (telia|tele2|telenor|tre|3|comviq|halebop|operatör\w*))\b/, true],
  // Bedrägeri / ursprung
  ['scam', 'Säljaren blev lurad / oklart ursprung', /\b(blev lurad|lurad|lurade mig|bedragen|bedrägeri|scammad|stulen|stöld|hittad|hittade den(?! inte| ej)|hittegods|upphittad)\b/, true],
  // Säljs i befintligt skick / otestad
  ['asis', 'Säljs i befintligt skick / otestad', /\b(i befintligt skick|säljes som (den|det) är|säljs som (den|det) är|as is|otestad|ej testad|inte testad|untested|vet (ej|inte) om (den|det) (fungerar|funkar|går)|okänt skick|kan (ej|inte) garantera|ingen garanti på funktion)\b/, false],
  // Funktionsfel
  ['broken', 'Funktionsfel', /\b(fungerar|funkar|startar|laddar|laddas|reagerar|svarar|tänds|slås på|känner av|läser av|kopplar upp|ansluter)\s(ej|inte|dåligt|sporadiskt|ibland inte|bara ibland|inte alltid)\b(?!\s(på (\w*bud\w*|sms|samtal|mail|meddelande\w*|frågor|byten?|dm|pm|lägre|låga)|för (byte|bud)))/, false],
  ['broken', 'Funktionsfel', /\b(går|gick)\s(ej|inte)\satt\s(starta|ladda|använda|stänga av|sätta på|slå på|återställa|uppdatera|koppla|ansluta|aktivera|parkoppla|ringa)\b/, false],
  ['broken', 'Funktionsfel', /\b(fel på|problem med|felmeddelande\w*|felkod|kräver (reparation|service|lagning|byte)|behöver (lagas|repareras|bytas|service\w*|ny skärm|nytt batteri|nya delar)|ska lagas|måste lagas|lagas|reparationsobjekt|renoveringsobjekt)\b/, true],
  ['broken', 'Skärmfel', /\b(skärmen (är|blir|förblir) (helt )?svart (men|när|efter|hela tiden|ibland|direkt|och (den )?(vibrerar|låter|ringer|går|startar|laddar))|(bara|endast|helt) svart skärm|svart skärm (men|när|hela tiden)|flimr\w*|ghost ?touch|döda pixlar|död pixel|linjer i (skärmen|displayen)|grön linje|rosa linje|lila linje|vit linje|inbränd\w*|inbränning|burn ?-?in|missfärg\w*|fläckar i (skärmen|displayen)|skuggor i (skärmen|displayen)|touchen (fungerar|funkar) (inte|ej)|lcd ?-?skad\w*)\b/, true],
  ['broken', 'Funktionsfel', /\b(slutade|slutat|har slutat)\s(att\s)?(fungera|funka|ladda|svara|reagera)|\b(strular|strulade|krånglar|krånglade|laggar|laggig|hackar|buggar ur|delvis fungerande|fungerar delvis|funkar delvis|fungerar halvbra)\b/, true],
  ['broken', 'Fläck i skärmen', /\bfläck\w*\b(?=[^.!?]{0,50}\b(skärm\w*|display\w*|bild\w*)\b)|\b(skärm\w*|display\w*)\b[^.!?]{0,50}\bfläck\w*/, true],
  ['broken', 'Fukt/fläckar i skärmen', /\b(fukt (i|in i|under|bakom) (skärmen|displayen|glaset|kameran)|fuktfläck\w*|vattenfläck\w*|kondens (i|under)|fläck(ar|en)? (i|på|under) (skärmen|displayen))\b/, true],
  ['broken', 'Glipa/svullet batteri', /\b(springa (vid|i|mellan|längs)|glipa|glapp (vid|i) (skärmen|kanten)|skärmen (lossnar|släpper|sticker upp|har lossnat|har släppt|buktar)|svullet|svullen|uppsvälld\w*|svullnad|batteriet (sväller|har svällt|buktar))\b/, true],
  ['locked', 'Låst (nämns i texten)', /\b(pga|på grund av|och|samt|även)\s[^.!?]{0,25}\blåset\b|\blåset (är|sitter|kvar)\b/, false],
  ['broken', 'Startproblem', /\b(startar om (sig|hela tiden|av sig själv)|bootloop|boot ?-?loop|fastnar på (äpplet|apple ?-?loggan|loggan)|hänger sig|överhettar\w*|stänger av sig)\b/, true],
  ['broken', 'Trasig/skadad', /\b(trasig\w*|defekt\w*|sönder|spräck\w*|spruck\w*|spricka|sprickor|sprickan|krossa\w*|knäckt\w*|skadad\w*|skador|skada på|vattenskad\w*|fuktskad\w*|vattenskada|fuktskada|böjd|bucklig|ej fungerande|icke fungerande|inte fungerande)\b/, true],
  ['broken', 'Face ID/Touch ID fel', /\b(face ?id|touch ?id|true ?depth|kamera\w*|mikrofon\w*|högtalare\w*|hörlur\w*|wi-?fi|bluetooth|nfc|gps)\s(fungerar|funkar|är)\s(ej|inte|trasig|ur funktion|sönder)\b|\b(utan|saknar|ingen|ej fungerande)\s(face ?id|touch ?id)\b/, false],
  ['broken', 'Ingen täckning/signal', /\b(ingen (täckning|signal|mottagning)|no service|söker (täckning|nätverk) hela tiden|baseband)\b/, true],
  // Reservdelar
  ['parts', 'Reservdelar', /\b(reservdel\w*|för delar|till delar|for parts|delar säljes|delningsobjekt|som reservdel)\b/, true],
  // Ej originaldelar
  ['nonoriginal', 'Utbytt skärm/baksida – kan vara ej original', /\b((?:fram|front|huvud)?skärm\w*|display\w*|baksida\w*|bakglas\w*)\s(är\s|har\s)?(tidigare\s|redan\s|en gång\s|nyligen\s)?(bytts?|utbytt|ersatt|reparerad|lagad)\b/, true],
  ['nonoriginal', 'Ej originaldelar', /\b(bytt (skärm|display|baksida|bakglas|moderkort|kamera\w*)|ny (skärm|display) (ej|inte) original|(skärm|display|batteri|delar)\s(är\s)?(ej|inte) original|ej originalskärm|tredjeparts\w*|okänd del|unknown part|non-?genuine|ej äkta (skärm|del|delar)|kopieskärm|aftermarket)\b/, false],
  // Varningar (inte defekt)
  ['cosmetic', 'Kosmetiska märken', /\b(repa|repor|repig|repad|repade|märken|bucklor|buckla|slitage|nötningar|skavanker|skav|stenskott|små märken|lite märken|bruksspår|slitna kanter)\b/, true],
  ['battery', 'Batteriet behöver service', /\b(service ?batteri|batteri ?service|byt batteri|batteriet (är |behöver )?(dåligt|bytas|slut)|dåligt batteri|batteriet håller (inte|ej|dåligt))\b/, true],
];

export const DEFECT_TYPES = new Set(['locked', 'scam', 'asis', 'broken', 'parts', 'nonoriginal']);
export const TYPE_LABEL = { locked: 'Låst', scam: 'Bedrägeririsk', asis: 'Otestad', broken: 'Defekt', parts: 'Reservdelar', nonoriginal: 'Ej original', cosmetic: 'Skick', battery: 'Batteri' };

function sentences(text) {
  return String(text || '')
    .split(/(?<=[.!?])\s+|\n+|\s{2,}|•|\s-\s(?=[A-ZÅÄÖ])/)
    .map(s => s.trim())
    .filter(s => s.length > 2);
}

// Citat runt träffen (max ~180 tecken) så att rätt del av en lång mening syns
function quoteAround(text, match) {
  if (text.length <= 180) return text;
  const i = text.toLowerCase().indexOf(match.trim().split(' ')[0]);
  if (i < 0) return text.slice(0, 177) + '…';
  const start = Math.max(0, i - 70);
  return (start > 0 ? '…' : '') + text.slice(start, start + 175).trim() + (start + 175 < text.length ? '…' : '');
}

function negated(sentNorm, index, len) {
  const before = sentNorm.slice(Math.max(0, index - 50), index);
  const after = sentNorm.slice(index + len, index + len + 24);
  return negatedBefore(before) || NEG_AFTER.test(after);
}

/** Analys av titel + beskrivning. Returnerar { defects: [{type,label,quote}], warnings: [...] } */
export function analyzeText(title, description = '') {
  const found = [];
  const seen = new Set();
  const parts = [{ text: title, src: 'titel' }, ...sentences(description).map(s => ({ text: s, src: 'beskrivning' }))];
  for (const { text, src } of parts) {
    const n = normalize(text);
    for (const [type, label, re, negSensitive] of RULES) {
      const g = new RegExp(re.source, 'g');
      let m;
      while ((m = g.exec(n))) {
        if (negSensitive && negated(n, m.index, m[0].length)) { if (m.index === g.lastIndex) g.lastIndex++; continue; }
        // Dubbel negation: "inget som inte fungerar", "ingenting som inte funkar"
        if (!negSensitive && /\b(inget|ingenting|inga\s\w+|inte någonting)\s(som|det)\s$/.test(n.slice(Math.max(0, m.index - 24), m.index))) continue;
        // "Garanti/AppleCare/försäkring mot stöld och förlust" är ingen bluffsignal
        if (type === 'scam' && /\b(garanti\w*|applecare|försäkr\w*|skydd|stöldskydd|hitta min|find my)\b/.test(n)) continue;
        // Hypotetiskt: "om glaset går sönder", "ifall den skulle spricka"
        if (/\b(om|ifall|i fall|skulle|utifall|garanti\w*|försäkring\w*)\b[^.!?]{0,26}$/.test(n.slice(Math.max(0, m.index - 30), m.index)) && ['broken'].includes(type) && !/\bom (den|telefonen|datorn) (är|har)\b/.test(n.slice(Math.max(0, m.index - 30), m.index))) continue;
        // Kosmetiskt formulerat ("mindre skador") -> räknas som kosmetiskt
        let t = type, lab = label;
        if (type === 'broken' && /skad|märk|buckl/.test(m[0]) && COSMETIC_BEFORE.test(n.slice(Math.max(0, m.index - 30), m.index))) { t = 'cosmetic'; lab = 'Kosmetiska märken'; }
        if ((type === 'broken' || type === 'nonoriginal') && APPLE_REPAIRED.test(n)) { t = 'cosmetic'; lab = 'Reparerad hos Apple/auktoriserad verkstad'; }
        const key = t + '|' + lab;
        if (!seen.has(key)) {
          seen.add(key);
          found.push({ type: t, label: lab, quote: quoteAround(text, m[0]), src, match: m[0].trim() });
        }
        break;
      }
    }
  }
  return {
    defects: found.filter(f => DEFECT_TYPES.has(f.type)),
    warnings: found.filter(f => !DEFECT_TYPES.has(f.type)),
  };
}

// Blockets/Traderas skicksfält -> nivå
export function conditionLevel(cond) {
  const c = String(cond || '').toLowerCase();
  if (!c) return null;
  if (/funkar inte|kan fixas|defekt|ej fungerande|för reservdelar|trasig/.test(c)) return { level: 'defect', label: cond };
  if (/okej skick|synligt använd|acceptabelt|godtagbart|slitet|gott skick(?!.*mycket)/.test(c) && !/mycket gott/.test(c)) return { level: 'worn', label: cond };
  if (/nytt skick|helt ny|oanvänd|ny med/.test(c)) return { level: 'new', label: cond };
  return { level: 'good', label: cond };
}
