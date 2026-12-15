// The body map's scores (Dinis, 13 Dec 2026: "connect each question to one or more areas of the body so that every
// answer changes something"). Pure functions, no DOM and no network: the same answers always give the same colours.
// An illustration for reflection, not a diagnosis: the weights in site/data/body-map.json are this template's own.

const clamp = n => Math.min(1, Math.max(0, n));

// Merge a partial override (the same shape as body-map.json) into the map: an area replaces the area with its id,
// a question's list replaces that question's list, and levels replace levels.
export function mergeMap(map, override) {
  if (!override) return map;
  const areas = map.areas.map(a => override.areas?.find(o => o.id === a.id) ?? a);
  for (const o of override.areas ?? []) if (!areas.some(a => a.id === o.id)) areas.push(o);
  const out = { ...map, areas, questions: { ...map.questions, ...override.questions }, levels: override.levels ?? map.levels };
  if (override.aliases) out.aliases = { ...map.aliases, ...override.aliases };
  return out;
}

// Left and right (Dinis, 13 Dec 2026: "my pain is on my right knee, not my left knee"). Each paired area is two areas,
// left_<x> and right_<x>, the person's own sides. The seven old pair ids (knees, hips, ...) stay readable through the
// map's "aliases": an entry saved under "knees" before the split stands for both knees. New entries use side ids only.
// The words for an old pair id, so an older entry reads as what it was.
export const PAIR_LABELS = Object.freeze({ shoulders: 'Shoulders (both)', arms: 'Arms (both)', elbows: 'Elbows (both)',
  wrists_hands: 'Wrists and hands (both)', hips: 'Hips (both)', knees: 'Knees (both)', ankles_feet: 'Ankles and feet (both)' });
const own = (o, k) => o != null && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
// The areas an entry's id stands for: itself when it is an area, both sides when it is an old pair id, else none.
export function areasFor(map, id) {
  if (map?.areas?.some(a => a.id === id)) return [id];
  const list = own(map?.aliases, id) ? map.aliases[id] : null;
  return Array.isArray(list) ? list.filter(x => map.areas.some(a => a.id === x)) : [];
}
// Every id an entry read back may carry: the areas and the old pair ids.
export function readableIds(map) {
  return [...(map?.areas ?? []).map(a => a.id), ...Object.keys(map?.aliases ?? {})];
}
// An entry's area in words: "Right knee", or "Knees (both)" for an old pair id.
export function areaLabel(map, id) {
  const area = map?.areas?.find(a => a.id === id);
  if (area) return area.label;
  const sides = areasFor(map, id);
  if (!sides.length) return id;
  return PAIR_LABELS[id] ?? sides.map(x => map.areas.find(a => a.id === x).label).join(' and ');
}

// How far one answer is from good, 0 (good) to 1 (not good), in the "better" direction.
// Numbers and scales: inside the question's typical range is 0; outside it, the distance to the nearer edge of the
// typical range over the room left to min or max. With no typical range, a straight line from min to max.
// Yes or no: Yes is 1 when lower is better, No is 1 when higher is better.
// Choices: the options run from best to worst when higher is better (as in questions.json), so the first is 0.
export function badness(q, value, better = 'high') {
  if (value === undefined || value === null || value === '') return null;
  const high = better !== 'low';
  if (q.type === 'boolean') return (value === true) === high ? 0 : 1;
  if (q.type === 'choice') {
    const i = q.options.findIndex(o => o.value === value);
    if (i < 0) return null;
    const n = q.options.length - 1 || 1;
    return clamp(high ? i / n : (n - i) / n);
  }
  const v = Number(value);
  if (!Number.isFinite(v) || !Number.isFinite(q.min) || !Number.isFinite(q.max) || q.max === q.min) return null;
  const t = q.typical;
  if (t) {
    if (high) return v >= t.min ? 0 : clamp((t.min - v) / ((t.min - q.min) || 1));
    return v <= t.max ? 0 : clamp((v - t.max) / ((q.max - t.max) || 1));
  }
  const norm = clamp((v - q.min) / (q.max - q.min));
  return high ? 1 - norm : norm;
}

// scores(answers, questions, map, pains, override) -> { areaId: 0..1 }, 0 good and 1 not good.
// Each area is the weighted mean of the answers linked to it; an area with no answer and no pain is left out.
// A rating the person entered ({ area, level 0..10 }, B18: one per area) raises its area to at least level/10; older
// separate ratings of one area count as one (foldPains: pain, else stiffness, else weakness); an older entry on an old pair id (map.aliases) raises both sides.
export function scores(answers = {}, questions = [], map, pains = [], override) {
  const m = mergeMap(map, override);
  const known = new Set(m.areas.map(a => a.id));
  const sum = {}, weight = {};
  for (const q of questions) {
    for (const link of m.questions[q.id] ?? []) {
      if (!known.has(link.area)) continue;
      const b = badness(q, answers[q.id], link.better);
      if (b === null) continue;
      const w = Number(link.weight) || 0;
      if (w <= 0) continue;
      sum[link.area] = (sum[link.area] ?? 0) + b * w;
      weight[link.area] = (weight[link.area] ?? 0) + w;
    }
  }
  const out = {};
  for (const id of Object.keys(sum)) out[id] = clamp(sum[id] / weight[id]);
  for (const pain of foldPains(pains)) {
    const level = clamp(pain.level / 10);
    for (const id of areasFor(m, pain?.area)) out[id] = Math.max(out[id] ?? 0, level);
  }
  return out;
}

// The level (colour and label) for a score; undefined for no data.
export function levelOf(score, levels) {
  if (score === undefined || score === null) return undefined;
  return levels.find(l => score <= l.max) ?? levels.at(-1);
}

// The quick check: the n questions that between them reach the most body areas (Dinis, 13 Dec 2026: "less questions
// but more effective (in terms of feedback loop)"). Greedy set cover over body-map.json: at each step take the
// question that links the most areas not yet reached, breaking ties by its total weight on those new areas, then by
// its total weight, then by its order in questions.json. Every question stays in the full check.
// The two sides of a pair (left_knee, right_knee) count half each, so splitting a pair does not tip the choice
// towards the questions about limbs: a pair still counts as much as one area did before the split.
export function quickSet(questions, map, n = 8) {
  const left = questions.slice(), chosen = [], reached = new Set();
  const share = {};
  for (const sides of Object.values(map.aliases ?? {})) for (const id of sides) share[id] = 1 / sides.length;
  const part = id => share[id] ?? 1;
  while (chosen.length < n && left.length) {
    let best = 0, bestKey = null;
    left.forEach((q, i) => {
      const links = map.questions[q.id] ?? [];
      const fresh = links.filter(l => !reached.has(l.area));
      const key = [fresh.reduce((s, l) => s + part(l.area), 0), fresh.reduce((s, l) => s + l.weight * part(l.area), 0),
        links.reduce((s, l) => s + l.weight * part(l.area), 0)];
      if (!bestKey || key[0] > bestKey[0] || (key[0] === bestKey[0] && (key[1] > bestKey[1] ||
        (key[1] === bestKey[1] && key[2] > bestKey[2])))) { best = i; bestKey = key; }
    });
    const [q] = left.splice(best, 1);
    for (const l of map.questions[q.id] ?? []) reached.add(l.area);
    chosen.push(q);
  }
  // Keep the form's own order so sections still read naturally.
  return questions.filter(q => chosen.includes(q));
}

// The quick check adapts to where it hurts (Dinis's demo, step 4: "The questionnaire adapts"). The rule, the same
// every time for the same input:
//   1. Each rating of a body area ({ area }), in the order the person added them, adds every
//      question linked to its area in body-map.json (any weight) that is not in the base quick set and not added
//      already, in the form's order, with that area as its reason.
//   2. A question added earlier stays, with its first reason, while any entry still reaches it. When none does, it
//      goes if it is unanswered and stays if it has an answer (answers are never dropped).
//   3. Questions kept from before come first, in their earlier order, then the new ones.
// adaptQuick(base, questions, map, pains, answers, previous) -> [{ q, area }]. Nothing here is saved anywhere.
export function adaptQuick(base, questions, map, pains = [], answers = {}, previous = []) {
  const inBase = new Set(base.map(q => q.id));
  const reached = new Map();
  for (const pain of pains ?? []) {
    const sides = areasFor(map, pain?.area);
    if (!sides.length) continue;
    for (const q of questions) {
      if (inBase.has(q.id) || reached.has(q.id)) continue;
      if ((map.questions[q.id] ?? []).some(l => sides.includes(l.area))) reached.set(q.id, pain.area);
    }
  }
  const answered = id => answers[id] !== undefined && answers[id] !== null && answers[id] !== '';
  const out = previous.filter(e => reached.has(e.q.id) || answered(e.q.id));
  const kept = new Set(out.map(e => e.q.id));
  for (const q of questions) if (reached.has(q.id) && !kept.has(q.id)) out.push({ q, area: reached.get(q.id) });
  return out;
}

// One scale from 0 to 10 per body area (B18, Dinis, 14 and 15 Dec 2026: "0 to 1 and 2 is weakness, 3, 4, 5, 6 is
// stiffness, 7, 8, 9, 10 is pain"). Each area has one rating, a whole number from 0 to 10, read as a spectrum; its band
// (weakness, stiffness or pain) is never stored on its own: it follows from the number (bandFor). The codes are the
// ones the older separate ratings used, so a band and an older kind read the same: 'weak', 'stiff' and 'pain'.
export const BANDS = Object.freeze([
  Object.freeze({ id: 'weak', label: 'Weakness', min: 0, max: 2 }),
  Object.freeze({ id: 'stiff', label: 'Stiffness', min: 3, max: 6 }),
  Object.freeze({ id: 'pain', label: 'Pain', min: 7, max: 10 }),
]);
// The band of a level: 'weak' (0 to 2), 'stiff' (3 to 6) or 'pain' (7 to 10); null for anything but a whole number
// from 0 to 10. Pure: the same level always gives the same band.
export function bandFor(level) {
  if (!Number.isInteger(level) || level < 0 || level > 10) return null;
  return BANDS.find(b => level <= b.max).id;
}
// The band's word, "Weakness", "Stiffness" or "Pain" (lower: true for "weakness"); '' when the level has no band.
export function bandWord(level, { lower = false } = {}) {
  const label = BANDS.find(b => b.id === bandFor(level))?.label ?? '';
  return lower ? label.toLowerCase() : label;
}
// The numbers an area may be given (body-map.json, an area's "range": [min, max], whole numbers inside 0 to 10).
// An area may use only part of the scale where the rest makes no sense: the head and the organs pain only (7 to 10),
// the neck and the back stiffness and pain (3 to 10). An area without a valid "range", or an old pair id, uses the
// whole scale. -> { min, max }
export function rangeFor(map, areaId) {
  const r = map?.areas?.find(a => a.id === areaId)?.range;
  if (Array.isArray(r) && r.length === 2 && Number.isInteger(r[0]) && Number.isInteger(r[1]) && r[0] >= 0 && r[1] <= 10 && r[0] <= r[1]) {
    return { min: r[0], max: r[1] };
  }
  return { min: 0, max: 10 };
}
// Every number an area offers, lowest first.
export function levelsFor(map, areaId) {
  const { min, max } = rangeFor(map, areaId);
  return Array.from({ length: max - min + 1 }, (_, i) => min + i);
}
// Whether a new rating of an area is allowed: a whole number inside the area's range.
export function levelAllowed(map, areaId, level) {
  const { min, max } = rangeFor(map, areaId);
  return Number.isInteger(level) && level >= min && level <= max;
}
// The bands an area's range reaches, in the older order pain, stiff, weak (the head: ['pain']). Kept from the
// separate ratings (kindsFor, R8-08 and R10-07), now worked out from the range, so older callers still get an answer.
export const ALL_KINDS = Object.freeze(['pain', 'stiff', 'weak']);
export function kindsFor(map, areaId) {
  const { min, max } = rangeFor(map, areaId);
  return ALL_KINDS.filter(k => { const b = BANDS.find(x => x.id === k); return b.max >= min && b.min <= max; });
}
// Older ratings to one per area (Dinis, 15 Dec 2026: "Don't worry about the older stiffness. You can just pick one of
// them, and actually we don't mind if we lose that data for now"). Before v0.9 an area could have a pain, a stiffness
// and a weakness rating at once. Read now, an area keeps one: its pain rating if it has one, else its stiffness, else
// its weakness, shown on the new scale as it is (a stiffness of 8 reads as 8, which is pain on the new scale). The
// others are not shown; nothing is written back. A rating with no kind (v0.9) counts by its own band. Areas keep the
// order they first appear in; the result's kind is the band of its level (bandFor). Entries that are not
// { area, level 0 to 10 } are left out.
// foldPains([{ area, level, kind? }]) -> [{ area, level, kind }]
const RANK = { weak: 0, stiff: 1, pain: 2 };
export function foldPains(pains = []) {
  const best = new Map();
  for (const p of pains ?? []) {
    if (!p || typeof p.area !== 'string' || bandFor(p.level) === null) continue;
    const rank = RANK[p.kind] ?? RANK[bandFor(p.level)];
    const was = best.get(p.area);
    if (!was || rank > was.rank) best.set(p.area, { rank, level: p.level });
  }
  return [...best].map(([area, { level }]) => ({ area, level, kind: bandFor(level) }));
}
