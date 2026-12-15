import { deskFigure } from './desk-figure.mjs';
import { areaQuestions } from './area-questions.mjs';
import { areasFor, levelsFor, rangeFor, bandWord, BANDS } from './api.mjs';
import { portrait, intensity } from './me-portrait.mjs';

const day = date => new Date(date).toLocaleDateString('en-GB', { day:'numeric', month:'short' });
const time = date => new Date(date).toLocaleTimeString('en-GB', { hour:'2-digit', minute:'2-digit', second:'2-digit' });
// The column caption has room for hours and minutes on a phone; the button's name keeps the seconds.
const clock = date => new Date(date).toLocaleTimeString('en-GB', { hour:'2-digit', minute:'2-digit' });
// A saved entry (B14) is named by its time on the day it was made, and by its day after that.
const sameDay = date => new Date(date).toDateString() === new Date().toDateString();
const entryWhen = date => sameDay(date) ? clock(date) : day(date);
// One rating per area (B18, v0.9): a rating is found by its area alone, whatever its band.
const same = (p, key) => p.area === key.area;
// With the map, an older entry on an old pair id ("knees", before left and right) reads for each side it stands for.
const valueAt = (entries, key, map) => (entries?.find(p => same(p, key)) ??
  (map ? entries?.find(p => p.area !== key.area && areasFor(map, p.area).includes(key.area)) : undefined))?.level;
// A rating in words with its band: "8/10, pain".
const rated = n => n + '/10 · ' + bandWord(n);
export function readingsFor(visits, key, map) {
  return visits.map(v => ({ at:v.at, source:v.source, level:valueAt(v.pains,key,map) }))
    .sort((a,b) => Date.parse(a.at)-Date.parse(b.at));
}

export function changeText(series, value) {
  const known = series.filter(s => s.level != null);
  const last = known.at(-1);
  if (!last) return value == null ? 'Choose a number to see it on the map.' : 'First rating for this area.';
  // R10-06: hours and minutes, as the reading's caption under Over time shows it.
  const timed = last.source === 'Entry' && sameDay(last.at);
  const when = last.source === 'Entry' ? entryWhen(last.at) : day(last.at);
  const earlier = last.level + (timed ? '/10 at ' : '/10 on ') + when;
  if (value == null) return 'Last reported ' + earlier + '.';
  const delta = value-last.level;
  if (!delta) return 'Unchanged since ' + when + ' (' + value + '/10).';
  return Math.abs(delta) + (Math.abs(delta) === 1 ? ' point ' : ' points ') +
    (delta > 0 ? 'higher' : 'lower') + ' than ' + earlier + '.';
}

function examples() {
  return [3,6,8,5].map((level,i) => {
    const date = new Date();
    date.setDate(date.getDate() - (4-i)*2);
    return { at:date.toISOString(), source:'Sample', pains:[{area:'right_knee',kind:'pain',level}] };
  });
}

// entries(): the saved entries for where it hurts (B14), [{ at, source: 'Entry', pains: [{ area, kind, level }] }],
// read on every paint, so a rating saved a moment ago is already there; latest(): the latest rating of each area
// (one per area, B18), [{ area, kind, level }], from saved checks and entries; saving: the live save status, shown under the scale;
// undo: { label() -> text or null, run() } puts back the rating before the last one (a new entry; nothing is deleted).
// state.area null: no area is chosen (a tap on the figure away from every area clears the choice).
export function meDesk(doc, h, { body, state, saved, live, load, next, initialArea,
  questions, answers, previous, onQuestion, entries = () => [], latest = null, saving = null, undo = null }) {
  const div = (cls,...children) => h('div',{class:cls},...children);
  const label = str => h('span',{class:'me-label'},str);
  const button = (text, fn, attrs = {}) => h('button',{type:'button',onclick:fn,...attrs},text);
  const press = (b, active) => b.setAttribute('aria-pressed',String(active));
  const title = id => body.map.areas.find(a=>a.id===id)?.label || id || '';
  const map = portrait(doc, select);
  // A tap on the figure that is not on an area clears the choice (Dinis, 14 Dec 2026: "click other places in the thing
  // and lose the selection"). An area's own tap reaches its region first.
  map.figure.addEventListener?.('click', e => {
    if (e?.target?.closest?.('[data-part]') || state.area == null) return;
    state.area = null;
    past = null;
    offset = 0;
    paint();
  });
  const linked = areaQuestions(h, { questions, map: body.map, previous, onQuestion });
  if (body.map.areas.some(a => a.id === initialArea)) {
    state.area = initialArea;
    state.view = map.viewFor(state.area, state.view);
  }
  // The previous reading is a visual reference. Missing observations stay missing,
  // including on a single saved visit. A previous rating never becomes an answer.
  function baselines() {
    const baseline = new Map();
    const put = p => {
      if (p.level == null) return;
      for (const id of areasFor(body.map,p.area)) baseline.set(id,p.level);
    };
    if (latest) latest().forEach(put);
    else for (const row of saved.filter(row => row.source === 'Visit').sort((a,b) => Date.parse(a.at) - Date.parse(b.at))) (row.pains || []).forEach(put);
    return baseline;
  }
  let past = null, offset = 0;
  const field = h('select',{'aria-label':'Body area',onchange:e=>e.target.value && select(e.target.value)},
    h('option',{value:'',hidden:true},'Choose an area'), body.map.areas.map(a=>h('option',{value:a.id},a.label)));
  const views = ['Front','Back','Inside'].map(v=>button(v,()=>{
    state.view=v;
    state.angle=v==='Back'?180:0;
    if (map.viewFor(state.area,v)!==v) select({Front:'chest', Back:'lower_back', Inside:'heart'}[v]);
    else paint();
  }));
  // One scale from 0 to 10 for every area (B18, Dinis, 14 Dec 2026): 0 to 2 weakness, 3 to 6 stiffness, 7 to 10 pain.
  // There is no switch between pain, stiffness and weakness: the number says which. An area that uses only part of
  // the scale (body-map.json "range": the head, pain only) offers only those numbers; the others stay in place,
  // disabled, so each band keeps its numbers.
  const scale = Array.from({length:11},(_,i)=>button(String(i),()=>rate(i),{
    'data-intensity':i,'data-band':BANDS.find(b=>i<=b.max).id,'aria-label':i+' out of 10, '+bandWord(i,{lower:true})
  }));
  // R10-02: the numbers are named "7 out of 10, pain"; the group says which area they rate.
  // The keeper (review HC76): each band is its own group of numbers with its label beneath (0 to 2 Weakness, 3 to 6
  // Stiffness, 7 to 10 Pain), so a label always sits under its own numbers however the row wraps (visit.css .me-band).
  const scaleBox = h('div',{class:'me-scale',role:'group'},BANDS.slice().sort((a,b)=>a.min-b.min).map(b=>
    h('div',{class:'me-band','data-band':b.id},
      h('div',{class:'me-band-keys'},scale.slice(b.min,b.max+1)),
      h('span',{class:'me-band-label','aria-hidden':'true'},h('b',{},b.label),' '+b.min+' to '+b.max))));
  const score = h('strong',{}), question=h('h3',{}), trend=h('p',{class:'me-change',role:'status'});
  // Show the latest matching saved visit or entry beside the current answer. A sample
  // or a missing value must never be labelled as saved.
  const nowLabel=h('span',{class:'me-origin'}), where=h('span',{class:'me-where',hidden:true});
  const savedLabel=button('',()=>{
    const series=history(), current=latestEntry(series);
    const i=series.findLastIndex(p=>(p.source==='Visit'||p.source==='Entry') && p.level!=null && p!==current);
    if (i<0) return;
    past=series[i];
    offset=Math.max(0,series.length-i-4);
    paint();
    today.focus?.({preventScroll:true});
  },{class:'me-prior'});
  const summary=h('span',{class:'me-current'}), context=h('p',{class:'me-caption'});
  // R11-01: the "3–7 of 7" range is announced when the ‹ › buttons page the readings.
  const story=div('me-story'), range=h('span',{'aria-live':'polite'}), notice=h('span',{class:'me-message',role:'status'});
  // R10-01: Clear and Return to now disable or hide themselves, which would drop keyboard focus to the page;
  // focus moves to the reading now selected under "Over time" instead.
  const clear = button('Clear rating',()=>{rate(null); focusSelected();},{class:'me-link'});
  const today = button('Return to now',()=>{past=null; offset=0; paint(); focusSelected();},{class:'me-back'});
  // R11-01: at the first or last page the button pressed disables itself; focus moves to the other one, not the page.
  const page = (step, from, to) => { offset+=step; paint(); if (from.disabled && !to.disabled) to.focus?.({preventScroll:true}); };
  const prev = button('‹',()=>page(1,prev,more),{'aria-label':'Older readings'});
  const more = button('›',()=>page(-1,more,prev),{'aria-label':'Newer readings'});
  const samples = live ? [] : examples();
  const sample = !live && button('Try sample history',()=>{
    state.samples=!state.samples;
    select('right_knee');
  },{class:'me-link'});
  // Each rating is saved as an entry as soon as it is made (B14); the status says where it is.
  const record = saving || h('span',{class:'me-record',hidden:true});
  // Undo the last rating (Dinis, 14 Dec 2026: "I can't seem to undo it"): a new entry puts the value before back.
  const undoButton = button('Undo',()=>{ undo?.run(); past=null; offset=0; paint(); focusSelected(); },{class:'me-link me-undo',hidden:true});
  function focusSelected() {
    [...story.children].find(b=>b.getAttribute?.('aria-pressed')==='true' && !b.disabled)?.focus?.({preventScroll:true});
  }
  function select(id) {
    if (id == null) {
      state.area=null;past=null;offset=0;notice.textContent='';paint();return;
    }
    state.area=id;
    state.view=map.viewFor(id,state.view);
    past=null;
    offset=0;
    notice.textContent='';
    paint();
  }
  function rate(level) {
    if (state.area == null) return;
    const rest=body.pains.filter(p=>!same(p,state));
    if (level != null && !levelsFor(body.map,state.area).includes(level)) return;
    if (level != null) rest.push({area:state.area,level});
    body.setPains(rest);
    past=null;
    offset=0;
    notice.textContent='';
    paint();
  }
  function history() {
    // Samples are a rehearsal overlay, never inserted into the draft, store or report.
    const fixtures=(!live && state.samples && state.area==='right_knee') ? samples : [];
    const logs=entries().filter(v=>valueAt(v.pains,state)!=null);
    return readingsFor([...fixtures,...saved,...logs],state,body.map);
  }
  // The newest saved entry for this area, when it is the rating now in the draft.
  function latestEntry(series) {
    const entry=body.pains.find(p=>same(p,state));
    const last=series.at(-1);
    return entry && last?.source==='Entry' && last.level===entry.level ? last : null;
  }
  // The latest saved value of this area (T-18 point 3): from latest() (saved checks and every entry, a
  // cleared rating included) when the visit gives it, else from the readings. null when nothing is saved: never 0.
  function savedNow(series) {
    if (latest) {
      const list=latest();
      const p=list.find(p=>p.area===state.area) ?? list.find(p=>p.area!==state.area && areasFor(body.map,p.area).includes(state.area));
      return p?.level!=null ? { level:p.level, at:p.at } : null;
    }
    const p=series.findLast(p=>(p.source==='Visit'||p.source==='Entry') && p.level!=null);
    return p ? { level:p.level, at:p.at } : null;
  }
  const figure=deskFigure(doc,h,map,state,select,views);
  function paint() {
    const {area,view}=state;
    const series=history(), draft=valueAt(body.pains,state);
    const active=past ? past.level : draft;
    const logged=latestEntry(series);
    const baseline=baselines();
    field.value=area ?? '';
    views.forEach((b,i)=>press(b,['Front','Back','Inside'][i]===view));
    const offered=area==null ? [] : levelsFor(body.map,area), scope=rangeFor(body.map,area);
    scale.forEach((b,i)=>{press(b,i===active);b.disabled=!!past||!offered.includes(i);b.setAttribute('data-offered',String(area==null||offered.includes(i)));});
    scaleBox.setAttribute('aria-label',area==null ? 'Choose a body area first' : title(area)+', '+scope.min+' to '+scope.max);
    const values = new Map(body.pains.map(p=>[p.area,p.level]));
    const references = new Set();
    if (!past) for (const [id, n] of baseline) if (!values.has(id)) {
      values.set(id, n);
      references.add(id);
    }
    // One mark per area carrying its one value (Dinis, 14 Dec 2026: "those dots above are weird":
    // the extra symptom marks of PR #23 above each ring were removed; the ring keeps its colour and the dashed ring for
    // the last saved rating).
    figure.render(view,area,past ? new Map([[area,past.level]]) : values,title(area),references);
    linked?.show(past ? null : area, typeof answers === 'function' ? answers() : answers);
    // T-18 point 3: a saved value leads ("Right knee · 3/10 · 12 Dec"), with a smaller "Add a rating" when the draft has
    // none; only an area with nothing saved says "No rating yet". Each value names its band (B18): "8/10 · Pain".
    const now=area==null || past ? null : savedNow(series);
    const dated=at=>Number.isFinite(Date.parse(at)) ? ' · '+day(at) : '';
    summary.replaceChildren(area==null ? 'No area chosen' : past ? day(past.at)+' · '+title(area)+' · '+rated(active) :
      draft!=null ? title(area)+' · '+rated(draft)+(logged ? dated(logged.at) : '') :
      now ? title(area)+' · '+rated(now.level)+dated(now.at) : title(area)+' · No rating yet');
    if (area!=null && !past && draft==null && now) summary.append(h('small',{class:'me-add'},'Add a rating'));
    question.textContent=area==null ? 'Tap a body area to rate it.' : past ? past.source+' · '+day(past.at)+(past.source==='Sample'?'':' · '+time(past.at)) :
      'How does it feel?';
    score.textContent=active ?? '–';
    // T-18 point 4: the rating just saved is the Latest, and says where it is saved.
    nowLabel.textContent=past ? 'Earlier reading' : logged ? 'Latest' : 'Draft';
    where.textContent=!past && logged ? (live ? 'saved in your Drive' : 'saved in this tab') : '';
    where.hidden=!where.textContent;
    const visit=series.findLast(p=>(p.source==='Visit'||p.source==='Entry') && p.level!=null && p!==logged);
    // Its space is kept when there is nothing to show, so the scale never moves between areas (Dinis, 14 Dec 2026).
    const noPrior=!!past || !visit;
    savedLabel.setAttribute('data-empty',String(noPrior));
    savedLabel.disabled=noPrior;
    savedLabel.setAttribute('aria-hidden',String(noPrior));
    savedLabel.textContent=visit ? (logged ? (visit.source==='Entry' ? 'Previous entry · ' : 'Previous check · ') : 'Last saved · ')+visit.level+'/10 · '+new Date(visit.at).toLocaleDateString(
      'en-GB',{day:'numeric',month:'short',year:'numeric'})+' ↗' : 'Last saved';
    context.textContent=
      (references.size ? 'Dashed rings show the last saved rating for each area. A solid ring shows a new rating.' :
        past ? 'Showing the selected earlier reading.' : 'The colours show your own ratings.');
    const earlier = past ? series.slice(0,series.findIndex(p=>p.at===past.at&&p.source===past.source)) :
      logged ? series.slice(0,-1) : series;
    trend.textContent=changeText(earlier,active);
    today.hidden=!past;
    clear.hidden=!!past;
    clear.disabled=draft==null;
    const undoText=!past && undo?.label?.();
    undoButton.hidden=!undoText;
    if (undoText) undoButton.setAttribute('aria-label','Undo: '+undoText);
    if (sample) {
      sample.hidden=area!=='right_knee';
      sample.textContent=state.samples?'Hide sample history':'Try sample history';
    }
    const all=series.concat(logged ? [] : [{source:'Now',level:draft}]);
    const count=5;
    offset=Math.max(0,Math.min(offset,all.length-count));
    const end=all.length-offset, start=Math.max(0,end-count);
    prev.disabled=start===0;
    more.disabled=offset===0;
    prev.hidden=more.hidden=all.length<=count;
    range.textContent=all.length>count ? (start+1)+'–'+end+' of '+all.length : '';
    const points=all.slice(start,end).map((p,i)=>{
      const now=p.source==='Now', current=now||logged&&i+start===all.length-1;
      const caption=now?'Now':p.source==='Entry'?entryWhen(p.at):day(p.at);
      const marker=h('span',{class:'me-bar','data-height':p.level??'empty'});
      marker.style?.setProperty('--me-colour',intensity(p.level));
      const selected=past ? past.at===p.at && past.source===p.source : current;
      const btn=button([h('b',{},p.level??'–'),marker,h('span',{},caption),
        h('small',{},now?'Draft':p.source)],()=>{
        past=current?null:p;
        paint();
        story.children[i]?.focus?.({preventScroll:true});
      },{'aria-pressed':String(!!selected),'aria-label':p.source+' '+(now?'':day(p.at)+' '+(p.source==='Sample'?'':time(p.at)+' '))+
          (p.level==null?'unrated':p.level+' of 10'),disabled:!now && p.level==null});
      return btn;
    });
    story.replaceChildren(...(area==null ? [] : points));
    if (area==null) {
      // No area chosen: nothing to show over time until one is.
      trend.textContent='Choose a body area to see its readings.';
      prev.hidden=more.hidden=true;
      range.textContent='';
      nowLabel.textContent='';
      where.textContent='';
      where.hidden=true;
    }
  }
  const root=h('section',{class:'me-desk','aria-label':'Digital Me'},
    div('me-top',div('me-intro',h('h2',{},'Digital Me'),h('p',{class:'me-caption'},'Tap a body area, then choose a number.')),next),
    div('me-columns',
      div('me-portrait',div('me-views',views,figure.toggle),figure.node,summary),
      div('me-recording',
        div('me-field',field),
        context,
        div('me-heading',question,div('me-score',nowLabel,score,h('span',{},' / 10'),where)),
        savedLabel,
        scaleBox,
        linked?.root,
        div('me-series',div('me-top',label('Over time'),div('me-page',range,prev,more)),trend,story),
        div('me-actions',record,undoButton,clear,today,load || sample),
        notice,
        h('p',{class:'me-caption'},live?
          'Each rating is saved as an encrypted entry in a spreadsheet in your Drive as soon as you choose it. A full check also saves all 18 answers together.':
          'Fictional visit. Each rating is kept as an entry in this tab only, not saved to Drive, and clears on reload. Sample points are for comparison only.'))));
  paint();
  return root;
}
