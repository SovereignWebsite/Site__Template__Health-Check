import {labPortrait} from './portrait.mjs';
import {areas,bodyId,caption,display,latest,localDay,paired,questions,recordBook,series,where} from './points.mjs';

const $=id=>document.getElementById(id);
function el(tag,attrs={},...children) {
  const node=document.createElement(tag);
  for (const [key,v] of Object.entries(attrs)) {
    if (key==='click') node.addEventListener('click',v);
    else if (v!=null) node.setAttribute(key,v);
  }
  node.append(...children.flat().filter(child=>child!=null));
  return node;
}
const btn=(name,click,attrs={})=>el('button',{type:'button',click,...attrs},name);
const option=(val,label)=>el('option',{value:val},label);
const fmt=(day,long=false)=>new Date(day+'T12:00:00').toLocaleDateString('en-GB',
  {day:'numeric',month:'short',year:long?'numeric':undefined});
const press=(node,value)=>node.setAttribute('aria-pressed',String(value));
const state={area:'knees',side:'left',view:'front',shape:'male',zoom:false};
const book=recordBook();
const map=labPortrait(document,choose);
const key=()=>({area:bodyId(state.area,state.side),kind:'pain'});
const areaName=()=>caption(state.area,state.side);
const qFor=p=>questions.find(q=>q.id===p.kind);
const name=p=>p.area ? caption(where(p.area).region,where(p.area).side)+(p.kind==='pain'?' pain':' · activity impact') : qFor(p).text;
const say=text=>{$('notice').textContent=text;};
let draft=null, inspecting=null, filter='Body', managing=false;
const selected=new Set();
// Switching side, view or shape never commits or discards an unfinished rating.
const drafts=new Map();
const draftKey=()=>state.area+'/'+state.side;
function remember() {
  if (draft!=null) drafts.set(draftKey(),{value:draft,date:$('date').value});
}
function clearDraft() {
  drafts.delete(draftKey());
  draft=null;
  $('date').value=localDay();
}
$('discard').onclick=()=>{
  clearDraft();
  paint();
  scale[0].focus({preventScroll:true});
};

$('art').append(map.figure);
$('area').append(...Object.entries(areas).map(([v,label])=>option(v,label)));
$('date').max=$('date').value=localDay();
$('shape').onchange=()=>{state.shape=$('shape').value;paint();};
$('zoom').onclick=()=>{state.zoom=!state.zoom;paint();};
$('fold').onclick=()=>{
  $('figure').hidden=!$('figure').hidden;
  $('fold').textContent=$('figure').hidden?'Show map':'Fold map';
  $('fold').setAttribute('aria-expanded',String(!$('figure').hidden));
};
function choose(area,side) {
  remember();
  Object.assign(state,{area,side});
  if (area.endsWith('_back')) state.view='back';
  if (area==='chest') state.view='front';
  const pending=drafts.get(draftKey());
  draft=pending?.value??null;
  inspecting=null;
  $('date').value=pending?.date??localDay();
  say('');
  paint();
}
$('area').onchange=()=>choose($('area').value,paired($('area').value)?state.side||'left':null);
for (const side of ['left','right']) $(side).onclick=()=>choose(state.area,side);
for (const view of ['front','back']) $(view).onclick=()=>{
  state.view=view;
  if (state.area.endsWith('_back') && view==='front') choose('chest',null);
  else if (state.area==='chest' && view==='back') choose('upper_back',null);
  else paint();
};

const scale=Array.from({length:11},(_,value)=>btn(String(value),()=>{
  draft=value;
  say('');
  paint();
},{'aria-label':value+' out of 10'}));
$('scale').append(...scale);
$('latest').onclick=()=>{inspecting=null;paint();$('scrub').focus({preventScroll:true});};
$('scrub').oninput=()=>{inspecting=series(book.entries,key())[Number($('scrub').value)]?.id??null;paint();};

function paint() {
  const {area,side,view,zoom}=state;
  const records=book.entries;
  const list=series(records,key());
  const index=list.findIndex(p=>p.id===inspecting);
  const point=index>=0 ? list[index] : list.at(-1);
  const editing=index<0 && draft!=null;
  const value=editing?draft:point?.value;
  const previous=editing?list.at(-1):index>=0?list[index-1]:list.at(-2);
  const marks=[];
  // A previous reading shows only that observation. No present-day marker is carried back in time.
  if (index<0) for (const id of Object.keys(areas)) for (const s of paired(id)?['left','right']:[null]) {
    if (id===area && s===side) continue;
    const last=latest(records,{area:bodyId(id,s),kind:'pain'});
    if (last) marks.push({area:id,side:s,level:last.value});
  }
  if (value!=null) marks.push({area,side,level:value});
  map.render({...state,marks});
  $('area').value=area;
  $('side').hidden=!paired(area);
  for (const id of ['front','back','left','right']) press($(id),id===view||id===side);
  press($('zoom'),zoom);
  $('zoom').textContent=zoom?'Fit body':'Zoom in';
  const origin=editing?'Preview':index>=0?'Recorded':point?'Latest':'New reading';
  $('summary').textContent=areaName()+' · '+(value==null?'No rating':value+'/10')+' · '+origin;
  $('when').textContent=origin+(point && !editing?'  /  '+fmt(point.date,true):'');
  $('focus').textContent=areaName()+' pain';
  $('level').textContent=value??'–';
  $('scale').setAttribute('aria-label',areaName()+' pain, 0 to 10');
  scale.forEach((b,i)=>{press(b,value===i); b.disabled=index>=0;});
  $('date').disabled=index>=0;
  $('add').disabled=!editing;
  $('discard').hidden=!editing;
  $('latest').textContent=draft==null?'Return to latest':'Return to preview';
  $('latest').hidden=index<0;
  $('scrub').max=String(Math.max(0,list.length-1));
  $('scrub').value=String(index<0?Math.max(0,list.length-1):index);
  $('scrub').disabled=list.length<2;
  $('scrub').setAttribute('aria-valuetext',point?fmt(point.date,true)+', '+display(point):'No entries');
  const delta=value-previous?.value;
  $('change').textContent=previous && value!=null ?
    (delta===0?'Unchanged':Math.abs(delta)+' point'+(Math.abs(delta)===1?'':'s')+(delta>0?' higher':' lower'))+
      ' compared with '+display(previous)+' on '+fmt(previous.date)+'.' :
    value==null?'Choose a number to preview a first rating.':'First rating in this history.';
  if (editing && $('date').value && $('date').value < (point?.date || '')) {
    $('change').textContent='This earlier entry will sit in its own place in the timeline.';
  }
  const start=index<0?Math.max(0,list.length-5):Math.max(0,Math.min(index-2,list.length-5));
  const bars=list.slice(start,start+5).map((p,i)=>{
    const bar=el('meter',{min:0,max:10,value:p.value,'aria-hidden':'true'});
    const button=btn('',()=>{
      inspecting=p.id;
      paint();
      $('chart').querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
    },{'aria-label':fmt(p.date,true)+', '+display(p)+', '+p.source});
    button.append(el('strong',{},String(p.value)),bar,el('span',{},fmt(p.date)),el('small',{},p.source));
    press(button,!editing && point?.id===p.id);
    return button;
  });
  $('chart').replaceChildren(...bars);
  const context=$('specialist');
  context.replaceChildren();
  if ((area==='knees'||area.endsWith('_back'))&&index<0) {
    const impact={...key(),kind:'impact'};
    const last=latest(records,impact);
    context.append(el('div',{},el('strong',{},area==='knees'?'How difficult were stairs?':'How difficult was sitting?'),
      el('p',{},last?'Last rating '+display(last)+' on '+fmt(last.date):'Optional activity rating, separate from pain.')),
      btn('Rate activity',()=>edit(impact)));
  }
}
$('date').onchange=paint;
function changed(message) {
  inspecting=null;
  selected.clear();
  paint(); ledger(); say(message);
}
$('add').onclick=()=>{
  if (!$('date').reportValidity() || draft==null) return;
  const p=book.add(key(),draft,$('date').value);
  clearDraft();
  changed('Added '+name(p)+' · '+display(p)+' on '+fmt(p.date,true)+' to this example.');
  scale[p.value].focus({preventScroll:true});
};
$('undo').onclick=()=>{book.restore();changed('Undid the last change to Sam’s fictional record.');};
const filters=['Body',...new Set(questions.map(q=>q.section))];
const tabs=filters.map(f=>btn(f,()=>{filter=f;selected.clear();ledger();}));
$('tabs').append(...tabs);
$('manage').onclick=()=>{managing=!managing;selected.clear();ledger();};

function dialog(title,...fields) {
  $('title').textContent=title;
  $('fields').replaceChildren(...fields);
  $('editor').showModal();
}
$('cancel').onclick=()=>$('editor').close();
function edit(subject,entry=null) {
  const q=qFor(subject);
  const current=entry||latest(book.entries,subject);
  let input;
  if (q?.options || q?.type==='boolean') {
    const choices=q.options||[{value:true,label:'Yes'},{value:false,label:'No'}];
    input=el('select',{required:''},option('','Choose…'),choices.map(o=>option(o.value,o.label)));
  } else {
    input=el('input',{type:'number',min:q?.min??0,max:q?.max??10,step:q?.step??1,required:'',inputmode:'decimal'});
  }
  input.value=current ? String(current.value) : '';
  const date=el('input',{type:'date',required:'',max:localDay(),value:entry?.date||localDay()});
  const form=el('form',{},el('p',{},name(subject)),
    el('label',{},q?.unit || (q?'Answer':'Rating from 0 to 10'),input),
    subject.kind==='impact'?el('p',{},'0 is no difficulty and 10 is the most difficulty.'):null,
    el('label',{},'Observed on',date),
    el('button',{class:'action',type:'submit'},entry?'Update entry':'Add entry'));
  form.onsubmit=e=>{
    e.preventDefault();
    const value=q?.type==='boolean'?input.value==='true':q?.options?input.value:Number(input.value);
    const p=book.add(subject,value,date.value,entry?.id);
    $('editor').close();
    if (p.kind==='pain') {
      const {region,side}=where(p.area);
      drafts.delete(region+'/'+side);
      if (region===state.area && side===state.side) clearDraft();
    }
    changed((entry?'Updated ':'Added ')+display(p)+' on '+fmt(p.date,true)+'. Other readings stay as they were.');
    $('record').focus({preventScroll:true});
  };
  dialog(entry?'Edit one entry':'Add a dated entry',form);
}

function ledger() {
  const entries=book.entries;
  $('undo').disabled=!book.canUndo;
  $('manage').textContent=managing?'Done':'Manage entries';
  $('guide').textContent=managing?'Choose entries to remove. You can undo a removal in this tab.':
    'Each row shows its own latest date. Change one reading or add an earlier one.';
  tabs.forEach((t,i)=>press(t,filter===filters[i]));
  const rows=$('rows');
  rows.replaceChildren();
  const remove=btn('Remove selected',()=>{
    const chosen=entries.filter(p=>selected.has(p.id));
    dialog('Remove '+chosen.length+(chosen.length===1?' entry?':' entries?'),
      el('p',{},'Only the listed fictional entries will be removed. Undo restores them.'),
      el('ul',{},chosen.map(p=>el('li',{},name(p)+' · '+display(p)+' · '+fmt(p.date,true)))),
      btn('Remove from example',()=>{
        book.remove(selected);
        $('editor').close();
        changed('Removed '+chosen.length+' from this example. Undo is available.');
        $('undo').focus({preventScroll:true});
      },{class:'action'}));
  });
  remove.disabled=selected.size===0;
  if (managing) rows.append(remove);
  const subjects=filter==='Body'?entries.filter(p=>p.area).filter((p,i,a)=>i===a.findIndex(other=>
    p.area===other.area&&p.kind===other.kind)):
    questions.filter(q=>q.section===filter).map(q=>({area:null,kind:q.id}));
  for (const subject of subjects) {
    const list=series(entries,subject);
    const {region,side}=where(subject.area);
    const unknown=paired(region)&&!side;
    for (const p of managing?list.reverse():[list.at(-1)]) {
      const text=name(subject);
      const line=el('div',{class:'entry'});
      const info=el('div',{},el('strong',{},text),el('p',{},p?fmt(p.date,true)+' · '+p.source:'No entry'));
      if (managing) {
        const box=el('input',{type:'checkbox','aria-label':'Select '+text+', '+display(p)+', '+fmt(p.date,true)});
        box.checked=selected.has(p.id);
        box.onchange=()=>{
          if (box.checked) selected.add(p.id); else selected.delete(p.id);
          remove.disabled=!selected.size;
          remove.textContent=selected.size?'Remove selected ('+selected.size+')':'Remove selected';
        };
        line.append(box);
      }
      line.append(info,el('b',{},p?display(p):'–'));
      const actions=el('div',{class:'actions'});
      if (subject.area&&!unknown&&subject.kind==='pain'&&!managing) actions.append(btn('View',()=>{
        choose(region,side);
        $('area').focus({preventScroll:true});
        $('body').scrollIntoView({block:'start'});
      },{'aria-label':'View '+text}));
      if (p&&!unknown) actions.append(btn('Edit',()=>edit(subject,p),{'aria-label':'Edit '+text+' on '+fmt(p.date,true)}));
      if (!managing&&!unknown) actions.append(btn('Add',()=>edit(subject),{'aria-label':'Add '+text}));
      if (unknown) actions.append(el('small',{},'Earlier record kept separately'));
      line.append(actions);rows.append(line);
    }
  }
  if (!rows.querySelector('.entry')) rows.append(el('p',{},'No entries here. Add a reading above or undo your last change.'));
}
$('record').tabIndex=-1;
choose('knees','left');
ledger();
