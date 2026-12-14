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
// A pain, stiffness or weakness the person entered ({ area, level 0..10, kind }) raises its area to at least level/10;
// an older entry on an old pair id (map.aliases) raises both sides.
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
  for (const pain of pains ?? []) {
    const level = clamp((Number(pain?.level) || 0) / 10);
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
//   1. Each entry for where it hurts, stiff or weak ({ area }), in the order the person added them, adds every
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

// The kinds of entry that make sense for an area (Dinis, 13 Dec 2026, R8-08 and R10-07): body-map.json gives each area
// its "kinds" (organs: pain only; stiffness on joints and the back; weakness on limbs and joints). An area without the
// field allows all three, so an older or overridden map still works.
export const ALL_KINDS = Object.freeze(['pain', 'stiff', 'weak']);
export function kindsFor(map, areaId) {
  const k = map?.areas?.find(a => a.id === areaId)?.kinds;
  return Array.isArray(k) && k.length ? ALL_KINDS.filter(x => k.includes(x)) : [...ALL_KINDS];
}
