// Reads OpenStreetMap opening_hours ("Mo-Fr 09:00-17:00; Sa 10:00-14:00; Su off", "24/7",
// "Tu-Su 11:30-14:30,17:30-22:00", "18:00-02:00") well enough to say whether a place is open at a time.
// Returns true / false, or null when there are no hours or the format is beyond this reader
// (month or date rules, sunrise/sunset, comments): unknown, never a guess.
const DAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const cache = new Map();

function parse(spec) {
  if (cache.has(spec)) return cache.get(spec);
  let week = null;
  try { week = parseRules(spec); } catch { week = null; }
  cache.set(spec, week); return week;
}

function parseRules(spec) {
  const s = String(spec || '').trim();
  if (!s) return null;
  if (/^24\/7$/.test(s)) return Array.from({ length: 7 }, () => [[0, 1440]]);
  // anything with months, dates, weeks, sun times or comments: don't guess
  if (/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec|week|sunrise|sunset|dawn|dusk|SH|easter)\b|"|\[/i.test(s)) return null;
  const week = Array.from({ length: 7 }, () => null);   // null = not covered by any rule
  for (let rule of s.split(/\s*(?:;|\|\|)\s*/)) {
    rule = rule.trim(); if (!rule) continue;
    if (/^PH\b/.test(rule)) continue;                      // public holiday rules: ignored
    const m = rule.match(/^((?:(?:Mo|Tu|We|Th|Fr|Sa|Su)(?:\s*-\s*(?:Mo|Tu|We|Th|Fr|Sa|Su))?\s*,?\s*)+)?(?:,?\s*PH)?\s*(.*)$/);
    if (!m) return null;
    const days = m[1] ? daySet(m[1]) : [0, 1, 2, 3, 4, 5, 6];
    const rest = m[2].trim();
    if (/^(off|closed)$/i.test(rest)) { days.forEach(d => week[d] = []); continue; }
    if (/^open$/i.test(rest) || rest === '00:00-24:00' || rest === '00:00-00:00') { days.forEach(d => week[d] = [[0, 1440]]); continue; }
    const spans = [];
    for (const part of rest.split(/\s*,\s*/)) {
      const t = part.match(/^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})\+?$/) || part.match(/^(\d{1,2}):(\d{2})\+$/);
      if (!t) return null;
      const a = +t[1] * 60 + +t[2]; let b = t[3] != null ? +t[3] * 60 + +t[4] : a + 240;   // "17:00+" = open-ended
      if (b <= a) b += 1440;                                                              // past midnight
      spans.push([a, b]);
    }
    if (!spans.length) return null;
    days.forEach(d => week[d] = spans);
  }
  return week.some(x => x) ? week.map(x => x || []) : null;
}

function daySet(str) {
  const out = new Set();
  for (const part of str.split(/\s*,\s*/).filter(Boolean)) {
    const [a, b] = part.split(/\s*-\s*/).map(x => DAYS.indexOf(x.trim()));
    if (a < 0) continue;
    if (b == null || b < 0) { out.add(a); continue; }
    for (let d = a; ; d = (d + 1) % 7) { out.add(d); if (d === b) break; }
  }
  return [...out];
}

// open at this moment (local time)?
export function openAt(spec, t) {
  const week = parse(spec); if (!week) return null;
  const d = new Date(t), day = d.getDay(), m = d.getHours() * 60 + d.getMinutes();
  if (week[day].some(([a, b]) => m >= a && m < b)) return true;
  const prev = week[(day + 6) % 7];                         // still open from last night
  if (prev.some(([a, b]) => b > 1440 && m < b - 1440)) return true;
  return false;
}

// open when you arrive and for at least `mins` after (so we don't send you somewhere about to close)
export function openFor(spec, arrive, mins = 30) {
  const a = openAt(spec, arrive); if (a !== true) return a;
  return openAt(spec, arrive + Math.max(10, mins) * 60000 - 60000);
}

// When a place lists no hours, assume the usual hours for its kind (a café at 4 am is a safe "no").
const TYPICAL = {
  'Café': 'Mo-Su 07:00-16:00', Restaurant: 'Mo-Su 11:30-22:00', Takeaway: 'Mo-Su 10:30-23:00', 'Food court': 'Mo-Su 10:00-21:00',
  Market: 'Mo-Su 08:00-14:00', 'Ice cream': 'Mo-Su 11:00-22:00', Pub: 'Mo-Su 11:00-24:00', Bar: 'Mo-Su 16:00-24:00',
  Museum: 'Mo-Su 10:00-17:00', Gallery: 'Mo-Su 10:00-17:00', Zoo: 'Mo-Su 09:00-17:00', Aquarium: 'Mo-Su 09:30-17:00', 'Theme park': 'Mo-Su 10:00-17:00',
};
export const typical = kind => TYPICAL[kind] || '';
// open from arrival for the visit, using the listed hours or, failing that, the usual hours for the kind
export function likelyOpenFor(place, arrive, mins = 30) {
  const listed = openFor(place.oh, arrive, mins);
  return listed !== null ? listed : openFor(typical(place.kind), arrive, mins);
}
