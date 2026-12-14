import { QUESTIONS_URL, BODY_MAP_URL, kindsFor, scores, formatValue } from './api.mjs';
import { profileAnswers } from './sample-profiles.mjs';
import { valid } from './graph-model.mjs';
import { buildGraph, current, key, kinds, prompts, sampleAt, sym, contributions, title } from './twin-graph.mjs';
import { shapes, sizes } from './twin-mesh.mjs';
import { twinView } from './twin-view.mjs';

const h=(tag,attrs={},...kids)=>{
  const el=tag.startsWith(':')?document.createElementNS('http://www.w3.org/2000/svg',tag.slice(1)):document.createElement(tag);
  for(const [k,v] of Object.entries(attrs)){
    if(k.startsWith('on'))el.addEventListener(k.slice(2),v);
    else if(v!=null)el.setAttribute(k,String(v));
  }
  el.append(...kids.flat(Infinity).filter(x=>x!=null&&x!==false));
  return el;
};
const div=(name,...kids)=>h('div',{class:name},...kids);
const text=(s,tag='p')=>h(tag,{},s);
const hint=s=>h('p',{class:'ob-hint'},s);
const cap=s=>h('span',{class:'ob-cap'},s);
const link=(href,s)=>h('a',{href},s);
const btn=(name,onclick,id,pressed,cls='')=>h('button',{type:'button',onclick,'data-id':id,'aria-pressed':pressed,class:cls},name);
const choices=(label,pairs,active,change)=>{
  const el=h('select',{'aria-label':label,'data-id':label,onchange:e=>change(e.target.value)},
    pairs.map(([id,name])=>h('option',{value:id},name)));
  el.value=active;return el;
};
const colours=['#78d4ff','#c0a4ff','#ffc06b','#7af2cb','#ff9aba'];
const tint=i=>colours[i%colours.length];
const repo='https://github.com/SovereignWebsite/Site__Template__Health-Check/';
const modes={body:'Body links',network:'Questions',rules:'If / then',history:'Timeline',agents:'Agents'};

// HTML controls stay readable and keyboard accessible. Only the threads are decorative SVG.
function stream(left,right,edges,headings){
  const svg=h(':svg',{'aria-hidden':true,class:'ob-wires'});
  const board=div('ob-flow',svg,div('ob-col',left),div('ob-col',right));
  function connect(){
    const box=board.getBoundingClientRect();
    if(!box.width)return;
    const coord=(n,e)=>{const r=n.getBoundingClientRect();return [r[e]-box.left,r.top+r.height/2-box.top];};
    const threads=[];
    for(const [a,b,colour,weight,active] of edges){
      if(!left[a]||!right[b])continue;
      const [x,y]=coord(left[a],'right'),[u,v]=coord(right[b],'left'),k=(u-x)*.51;
      const d='M'+x+' '+y+' C'+(x+k)+' '+y+' '+(u-k)+' '+v+' '+u+' '+v;
      const line=(width,opacity)=>h(':path',{d,fill:'none',stroke:colour,'stroke-width':width,opacity});
      threads.push(line(5+weight*7,active?.11:.035),line(1+weight*3,active?.94:.24));
      for(const [cx,cy] of [[x,y],[u,v]])threads.push(h(':circle',{cx,cy,r:3.2,fill:colour}));
    }
    svg.replaceChildren(...threads);
  }
  return {root:div('ob-network',div('ob-headings',headings.map(cap)),board),connect,board};
}
function datum(label,sub,fn,id,active,index=0){
  const el=btn([text(label,'strong'),text(sub,'small')],fn,id,active,'ob-node');
  el.style.setProperty('--node',tint(index));return el;
}

export function mountObservatory(root,questions,map,editor){
  const base=initialState();
  function initialState(){return {area:'right_knee',qid:'steps_estimate',kind:'pain',day:5,shape:'neutral',size:'regular',angle:0,inside:false,mode:'body',agent:0,
    entries:[],replies:{},answers:{},rule:'R9'};}
  let state={...base},observer,timer,records,failed=false,loading=false;
  const team=()=>records?.prs||[];
  const requestTeam=async()=>{
    if(loading)return;
    loading=true;failed=false;
    try{
      const res=await fetch(new URL('../data/agents.json',import.meta.url));
      if(!res.ok)throw Error('Missing export');
      const data=await res.json();
      records={date:data.generated_at,agents:data.agents,prs:contributions(data)};
    }catch{failed=true;}
    loading=false;if(state.mode==='agents')render();
  };
  let graph,area,values,series,answers,questionsHere,selected,suggestions,levels;
  const label=id=>map.areas.find(a=>a.id===id)?.label||id;
  // Review HC59-1: the canvas is an image with a name, plus fallback text for anything that cannot draw it.
  const canvas=h('canvas',{width:600,height:940,tabindex:0,role:'img','aria-label':'Digital Me. Drag or use left and right keys to rotate. Use Body area to select a point.'},
    'Digital Me body figure. Use the Body area list to choose a point and the Rotate slider to turn it.');
  const twin=twinView(canvas,choose,rotate);
  const caption=div('ob-facing'),angle=h('input',{type:'range',min:0,max:360,'aria-label':'Rotate Digital Me',oninput:e=>rotate(+e.target.value,state.inside)});
  const where=div('ob-where'), controls=div('ob-turn',...['Front','Back','Inside'].map((v,i)=>btn(v,()=>{
    rotate(i===1?180:0,i===2);
    if(!area||state.inside!==(area.group==='organ')||(!i&&area.id.endsWith('_back'))||(i===1&&area.id==='chest'))
      choose(['chest','lower_back','brain'][i]);
  },v)));
  // Display settings stay local to this view, separate from answers and graph export.
  const appearance=div('ob-appearance');
  function figureControls(){
    const setting=(label,field,options)=>h('label',{},label,
      choices('Figure '+field,Object.entries(options),state[field],value=>{
        state[field]=value;
        rotate(state.angle,state.inside);
        announce.textContent=shapes[state.shape]+' · '+sizes[state.size]+' · '+(area?.label||'No selection');
      }));
    appearance.replaceChildren(setting('Shape','shape',shapes),setting('Size','size',sizes));
  }
  const sidebar=div('ob-avatar',where,appearance,controls,div('ob-stage',canvas),div('ob-rotate',caption,angle),
    div('ob-legend',Object.keys(kinds).map(k=>h('span',{class:'ob-'+k},sym[k]+' '+kinds[k]))));
  const stage=div('ob-graph'),inspector=div('ob-inspector'),stats=div('ob-stats'),footer=div('ob-footer');
  const tabs=Object.entries(modes).map(([id,label])=>btn(label,()=>{stop();state.mode=id;render();},'mode-'+id));
  const announce=h('span',{role:'status',class:'ob-reader'});
  const nav=div('ob-tabs',tabs);
  const tools=div('ob-tools',choices('Colour theme',[['night','Midnight'],['lagoon','Lagoon'],['plum','Plum']],'night',t=>root.setAttribute('data-theme',t)),
    btn('Reset',()=>{stop();state=initialState();render();},'reset'));
  const heading=div('ob-top',div('ob-title',cap(editor?'HEALTH CHECK  /  ADMIN':'HEALTH CHECK  /  LAB'),h('h2',{},'Digital Me Observatory')),nav,tools);
  const layout=div('ob-space',sidebar,stage,inspector);
  root.replaceChildren(heading,stats,layout,footer,announce);
  function stop(){clearInterval(timer);timer=null;}
  function rotate(n,inside){
    state.angle=n;state.inside=inside;angle.value=Math.round(n);
    const orientation=inside?'Inside':n>90&&n<270?'Back':'Front';
    caption.textContent=Math.round(n)+'°';
    for(const b of controls.children)b.setAttribute('aria-pressed',String(b.textContent===orientation));
    canvas.setAttribute('aria-label','Digital Me. '+shapes[state.shape]+', '+sizes[state.size]+'. Drag or use left and right keys to rotate. Use Body area to select a point.');
    twin.draw({angle:n,inside,shape:state.shape,size:state.size,selected:state.area,values,linked:graph.linksFor(state.qid).map(l=>l.area)});
  }
  function choose(id,manual=false){
    stop();state.area=id;
    if(id){
      const a=map.areas.find(a=>a.id===id);
      if(!manual){
        state.inside=a.group==='organ';
        if(state.inside || id==='chest')state.angle=0;
        else if(id.endsWith('_back'))state.angle=180;
        else if(Math.abs(Math.cos(state.angle*Math.PI/180))<.6)state.angle=0;
      }
      const allowed=kindsFor(map,id);
      if(!allowed.includes(state.kind))state.kind=allowed[0];
      const qs=graph.questionsFor(id);
      if(!qs.some(q=>q.id===state.qid))state.qid=qs[0]?.id;
    }
    render();
  }
  function focusQ(id,mode=state.mode){
    stop();state.qid=id;state.mode=mode;
    const links=graph.linksFor(id);
    if(!links.some(e=>e.area===state.area)&&links.length)choose(links[0].area);
    else render();
  }
  function go(mode){stop();state.mode=mode;render();}
  function latest(){return state.day===5 && state.cut==null;}
  function load(){
    area=map.areas.find(a=>a.id===state.area);
    const extra=state.day===5?state.entries.slice(0,state.cut??state.entries.length):[];
    series=[...sampleAt(state.day),...extra];
    values=current(series);
    const k=key(state.area,state.kind),level=values.get(k);
    const reply=state.replies[k]||{};
    suggestions=latest()?prompts(area,state.kind,level,reply).map(p=>({...p,response:reply[p.id]})):[];
    answers={...profileAnswers(questions,[2,3,2,4,4,5][state.day]),...(latest()?state.answers:{})};
    graph=buildGraph(questions,map,series,answers,suggestions.map(p=>({...p,entryIndex:series.findLastIndex(e=>e.area===state.area&&e.kind===state.kind)})));
    selected=questions.find(q=>q.id===state.qid);
    questionsHere=area?graph.questionsFor(area.id):[];
    levels=scores(answers,questions,map,Array.from(values,([pair,level])=>{const [area,kind]=pair.split(':');return {area,kind,level};}));
  }
  function mountFlow(flow,...extras){
    stage.append(flow.root,...extras);
    if(typeof ResizeObserver!=='undefined'){
      observer=new ResizeObserver(flow.connect);observer.observe(flow.board);
      for(const b of flow.board.querySelectorAll('button'))observer.observe(b);
    }
    if(typeof requestAnimationFrame==='function')requestAnimationFrame(flow.connect);
  }
  function bodyLinks(){
    if(!area){stage.append(text('Select a point on Digital Me','h3'),hint('Choose a body area to trace its questions.'));return;}
    stage.append(div('ob-heading',text(area.label,'h3'),cap(questionsHere.length+' linked questions')));
    if(!questionsHere.length || !selected){stage.append(hint('No active question links for this area. Use the mapping editor to add one.'));return;}
    const ids=[...new Set([area.id,...graph.linksFor(state.qid).map(l=>l.area)])];
    const left=questionsHere.map((q,i)=>datum(title(q.id),formatValue(q,answers[q.id]),()=>focusQ(q.id),'q-'+q.id,q.id===state.qid,i));
    const right=ids.map(id=>datum(label(id),'',()=>choose(id),'a-'+id,id===area.id,Math.max(0,questionsHere.indexOf(selected))));
    const edges=questionsHere.flatMap((q,i)=>graph.linksFor(q.id).filter(e=>ids.includes(e.area)).map(e=>[i,ids.indexOf(e.area),tint(i),e.weight,q.id===state.qid]));
    mountFlow(stream(left,right,edges,['Linked answers','Areas for '+title(state.qid)]),hint('Thicker lines have more weight. Choose an answer to trace its other areas.'));
  }
  function peers(){
    if(!selected)return;
    const rel=graph.peers(selected.id);
    stage.append(div('ob-heading',text('Question network','h3'),cap(rel.length+' neighbours')));
    // A chord view. Each spoke represents a set intersection, never a causal link.
    const svg=h(':svg',{viewBox:'0 0 500 416',class:'ob-orbit','aria-label':'Shared areas with '+title(selected.id),role:'group'});
    const orbit=rel.map(({q,shared},i)=>{
      const a=i*Math.PI*2/rel.length-Math.PI/2;
      return {q,shared,x:250+176*Math.cos(a),y:208+172*Math.sin(a)};
    });
    const circle=(cx,cy,r,fill,stroke)=>h(':circle',{cx,cy,r,fill,stroke});
    svg.append(circle(250,208,174,'none','#314660'),circle(250,208,110,'none','#2a394e'));
    orbit.forEach(({x,y,shared,q},i)=>{
      const next=graph.peers(q.id);
      for(const other of orbit.slice(i+1))if(next.some(n=>n.q===other.q&&n.shared.length>=2))
        svg.append(h(':path',{d:'M'+x+' '+y+' Q250 208 '+other.x+' '+other.y,fill:'none',stroke:'#7292c4',opacity:.19}));
      svg.append(h(':path',{d:'M250 208 L'+x+' '+y,stroke:tint(i),'stroke-width':1+Math.min(6,shared.length),opacity:.68}));
    });
    svg.append(circle(250,208,63,'#142d40','#82e3ce'));
    const word=(x,y,s,sz=15)=>h(':text',{x,y,fill:'#efffff','font-size':sz,'text-anchor':'middle','font-weight':650},s);
    svg.append(word(250,206,title(selected.id)),word(250,227,graph.linksFor(selected.id).length+' areas',14));
    orbit.forEach(({x,y,q,shared},i)=>{
      const fn=()=>focusQ(q.id);
      const g=h(':g',{tabindex:0,role:'button','data-id':'star-'+q.id,'aria-label':title(q.id)+', shares '+shared.map(label).join(', '),
        onclick:fn,onkeydown:e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();fn();}}},
        h(':title',{},q.text),circle(x,y,20,'#101d32',tint(i)),word(x,y+5,''+(i+1)));
      svg.append(g);
    });
    stage.append(svg,hint('Spoke width counts shared areas. Faint chords connect neighbours sharing two or more areas.'),
      div('ob-pairs',rel.map(({q,shared},i)=>btn([text((i+1)+' · '+title(q.id),'strong'),text(shared.map(label).join(' · '),'small')],()=>focusQ(q.id),'peer-'+q.id))));
  }
  function rules(){
    const ref=key(state.area,state.kind);
    const severity=values.get(ref);
    const source=area?area.label+' · '+kinds[state.kind].toLowerCase():'Select a region';
    const route=div('ob-branch',cap('Proposed branch · '+source),
      btn(severity==null?'Try a rating':severity+' / 10',()=>go('body'),'rate-link'),
      suggestions.length?div('ob-steps',suggestions.map(p=>btn([text(p.text,'strong'),text(p.response||'Unanswered','small')],()=>go('body'),'prompt-'+p.id))):
        hint(latest()?'The follow-ups are hidden until the rating is above zero.':'Return to the latest sample to test the branch.'));
    stage.append(route);
    const rule=graph.rules.find(r=>r.key===state.rule)||graph.rules[0];
    stage.append(text('Question paths','h3'),hint('Rehearsal rules. All conditions in a row must match before an unanswered question is offered.'));
    if(!rule)return;
    const condition=c=>title(c.id)+' '+c.op+(c.value==null?'':' '+c.value);
    const left=graph.rules.map((r,i)=>datum(r.when.map(condition).join(' + '),r.key,()=>{state.rule=r.key;render();},r.key,rule===r,i));
    const ids=[...new Set(graph.rules.map(r=>r.to))];
    const right=ids.map(id=>datum(title(id),'',()=>focusQ(id,'network'),'ruleTarget-'+id,id===rule.to));
    mountFlow(stream(left,right,graph.rules.map((r,i)=>[i,ids.indexOf(r.to),tint(i),.6,r===rule]),['If','Then offer']));
  }
  function history(){
    const tracked=series.filter(e=>e.area===state.area&&e.kind===state.kind);
    stage.append(text((area?.label||'Select an area')+' · '+kinds[state.kind],'h3'),hint('Fictional readings on a 0 to 10 scale. A gap means no reading.'));
    const rows=[...sampleAt(5),...state.entries].filter(e=>e.area===state.area&&e.kind===state.kind);
    if(!rows.length){stage.append(hint('No sample yet. Add a rating to begin.'));return;}
    const svg=h(':svg',{viewBox:'0 0 480 276',role:'img','aria-label':rows.map(r=>r.date+' '+r.level+'/10').join(', ')});
    for(let i=0;i<=10;i+=2){
      const y=240-i*21;
      svg.append(h(':path',{d:'M34 '+y+'H463',stroke:'#435468'}),h(':text',{x:5,y:y+5,fill:'#ccd8ed','font-size':14},i+''));
    }
    const points=rows.map((r,i)=>[45+400*i/Math.max(rows.length-1,1),240-r.level*21]);
    svg.append(h(':polyline',{points:points.join(' '),stroke:'#6bd8d2','stroke-width':3,fill:'none'}));
    rows.forEach((r,i)=>{
      const [cx,cy]=points[i];
      svg.append(h(':circle',{cx,cy,r:r===rows[tracked.length-1]?9:5,fill:i<tracked.length?'#85f5d8':'#52637e',stroke:'#091928'}));
    });
    const latest=tracked.at(-1),diff=latest&&latest.level-tracked[0].level;
    stage.append(svg,div('ob-pairs',rows.map((r,i)=>btn(r.date+' · '+r.level+'/10',()=>{const pos=state.entries.indexOf(r);seek(r.day,false,r.day===5&&state.entries.length&&pos<state.entries.length-1?pos+1:null);},'point-'+i,i===tracked.length-1))),
      hint(tracked.length>1?Math.abs(diff)+' points '+(diff===0?'of change':diff>0?'higher':'lower')+' since the first reading.':'Choose another day to compare.'));
  }
  function agents(){
    const prs=team(),item=prs[state.agent];
    stage.append(text('Agent handovers','h3'));
    if(!item){
      if(failed)stage.append(hint('The public export could not load.'),btn('Try again',()=>{requestTeam();render();},'retry'));
      else if(!records){stage.append(hint('Reading the public agent export…'));requestTeam();}
      else stage.append(hint('No pull requests in this snapshot.'));
      inspector.append(link('../../admin/agents/','Development activity'));
      return;
    }
    const names=[...new Set(prs.flatMap(p=>[...p.people.keys()]))];
    const start=Math.floor(state.agent/6)*6;
    const group=prs.slice(start,start+6);
    const authors=names.map((name,i)=>datum(name,prs.filter(p=>p.people.has(name)).length+' PRs',
      ()=>{state.agent=prs.findIndex(p=>p.people.has(name));render();},'author'+i,item.people.has(name),i));
    const changes=group.map((p,i)=>datum('#'+p.number+' · '+(p.head_subject||p.branch).slice(0,55),p.landed?'Landed':'Submitted',
      ()=>{state.agent=i+start;render();},'change'+p.number,p===item,names.indexOf(p.agent)));
    const edges=group.flatMap((p,i)=>[...p.people.keys()].map(n=>[names.indexOf(n),i,tint(names.indexOf(n)),.45,p===item]));
    stage.append(hint('Select an agent to find their latest PR. Bright lines connect everyone credited on the selected change.'));
    mountFlow(stream(authors,changes,edges,['Agents on PRs','Contributions']),
      div('ob-heading',start>0&&btn('Newer changes',()=>{state.agent=start-6;render();},'newer'),
        cap((start+1)+' to '+(start+group.length)+' of '+prs.length),
        start+6<prs.length&&btn('Older changes',()=>{state.agent=start+6;render();},'older')));
    inspector.append(cap('Pull request '+item.number),text(item.head_subject||item.branch,'h3'),
      link(repo+'pull/'+item.number,'Read the pull request'),
      ...Array.from(item.people,([name,roles])=>div('ob-line',cap(roles.join(' · ')),
        link('../../admin/agents/?agent='+encodeURIComponent(name),name))),
      item.landed && /^[a-f0-9]{40}$/.test(item.landed.sha)?link(repo+'commit/'+item.landed.sha,'Landed · '+item.landed.sha.slice(0,7)):'',
      div('ob-line',link('../../admin/agents/','All agents and activity'),link('https://maestro.agent.sovereignweb.site/observatory/','Maestro Observatory')));
  }
  function rate(n){
    stop();state.day=5;state.cut=null;
    const k=key(area.id,state.kind);
    if(!n)delete state.replies[k];
    state.entries.push({area:area.id,kind:state.kind,level:n,day:5,date:'Edit '+(state.entries.length+1)});
    render();
  }
  function examine(){
    if(!area){inspector.append(hint('Choose a body area on the figure or from the list.'));return;}
    const k=key(area.id,state.kind),n=values.get(k);
    inspector.append(cap(latest()?'Test an entry':'Earlier sample'),text(area.label,'h3'),
      div('ob-kinds',kindsFor(map,area.id).map(t=>btn([text(sym[t]+' '+kinds[t],'span'),text(values.get(key(area.id,t))??'–','strong')],
        ()=>{state.kind=t;render();},'kind-'+t,t===state.kind,'ob-'+t))),
      hint('Rate '+kinds[state.kind].toLowerCase()+' from 0 to 10. Only fictional entries are used.'));
    if(latest())inspector.append(div('ob-scale',Array.from({length:11},(_,i)=>btn(i+'',()=>rate(i),'level-'+i,n===i))));
    else inspector.append(btn('Return to latest',()=>seek(5),'latest'));
    if(latest()){
      inspector.append(div('ob-heading',cap('Proposed follow-ups'),text(suggestions.length+'','strong')));
      if(suggestions.length)inspector.append(btn('Trace this branch',()=>go('rules'),'trace',undefined,'ob-trace'));
      if(!suggestions.length)inspector.append(hint('A rating above zero opens questions for this symptom.'));
      for(const p of suggestions){
        inspector.append(h('label',{class:'ob-prompt'},p.text,choices(p.id,[['','Choose an answer'],...p.options.map(o=>[o,o])],p.response||'',v=>{
          const reply=state.replies[k]??={};
          if(v)reply[p.id]=v;else delete reply[p.id];
          if(p.id==='injury'&&v!=='Yes')delete reply.event;
          render();
        })));
      }
    }
    if(levels[area.id]!=null)inspector.append(hint('Template score '+levels[area.id].toFixed(2)+' / 1 · illustrative only. It combines weighted answers with the highest reported intensity.'));
  }
  function inspectQ(){
    if(!selected)return;
    const q=selected,links=graph.linksFor(q.id);
    inspector.append(cap(q.section+' · '+q.type),text(q.text,'h3'),text('Sample answer · '+formatValue(q,answers[q.id])));
    if(latest()){
      const change=v=>{if(valid(q,v)){state.answers[q.id]=v;render();}};
      const opts=q.type==='choice'?q.options.map(o=>[o.value,o.label]):q.type==='boolean'?[['true','Yes'],['false','No']]:null;
      if(opts)inspector.append(choices('Sample answer',opts,String(answers[q.id]),v=>change(q.type==='boolean'?v==='true':v)));
      else inspector.append(h('label',{},'Change sample · '+q.min+' to '+q.max,
        h('input',{type:'number',min:q.min,max:q.max,step:q.step||1,value:answers[q.id],'data-id':'answer',onchange:e=>{
          if(e.target.value===''||!valid(q,e.target.valueAsNumber)){e.target.value=answers[q.id];announce.textContent='Outside the question range. Previous value restored.';}
          else change(e.target.valueAsNumber);
        }})));
    }
    inspector.append(div('ob-line',cap('Mapped areas · weight'),links.map(e=>btn([text(label(e.area),'span'),text(e.weight+' · '+e.better,'small')],()=>{
      state.mode='body';choose(e.area);
    },'mapped-'+e.area,state.area===e.area,'ob-row'))));
    const ruleLinks=graph.rules.filter(r=>r.when.some(c=>c.id===q.id)||r.to===q.id);
    if(ruleLinks.length)inspector.append(div('ob-line',cap('Related rules'),ruleLinks.map(r=>btn(r.key+' · '+r.why,()=>{state.rule=r.key;go('rules');},'view-'+r.key))));
  }
  function seek(i,auto=false,cut=null){
    if(!auto)stop();state.day=i;state.cut=cut;render();
  }
  function render(){
    observer?.disconnect();
    const focus=root.contains(document.activeElement)?document.activeElement.getAttribute('data-id'):null;
    load();
    const {mode,day}=state;
    const agent=mode==='agents';
    layout.setAttribute('data-mode',mode);sidebar.hidden=agent;
    tabs.forEach((t,i)=>t.setAttribute('aria-pressed',String(Object.keys(modes)[i]===mode)));
    figureControls();
    where.replaceChildren(choices('Body area',[['','Choose an area'],...map.areas.map(a=>[a.id,a.label])],state.area||'',v=>choose(v||null)));
    rotate(state.angle,state.inside);
    const byId=questions.map(q=>[q.id,title(q.id)]);
    stats.replaceChildren(...(agent?[cap(records?'Snapshot · '+records.date.slice(0,16).replace('T',' ')+' UTC':'Public snapshot'),text(records?team().length+' PRs · '+records.agents.length+' agents in the directory':'Loading activity','strong')]:
      [cap(editor?'Admin · current mapping':'Lab · default mapping'),text(questions.length+' questions','strong'),text(map.areas.length+' areas','strong'),text(graph.mapped.length+' links','strong'),
      choices('Question',[['','Find a question'],...byId],state.qid||'',id=>{if(id)focusQ(id,'network');})]));
    stage.replaceChildren();inspector.replaceChildren();footer.replaceChildren();
    if(agent)agents();
    else {
      if(mode==='body'){
        bodyLinks();
        if(selected&&area&&questionsHere.includes(selected)){
          const entry=graph.linksFor(selected.id).find(e=>e.area===area.id);
          stage.append(div('ob-focus',cap('Question · '+selected.section),text(selected.text),
            hint('Weight '+entry.weight+' · '+(entry.better==='high'?'Higher':'Lower')+' scores better in this template.'),
            btn('Explore shared questions',()=>go('network'),'explore'),
            editor?btn('Edit mapping',()=>editor(selected.id,area.id),'edit'):link('../../admin/digital-me/','Mapping editor')));
        }
        examine();
      } else if(mode==='network'){
        if(!selected){state.qid=questions[0].id;return render();}
        peers();inspectQ();
      } else if(mode==='rules'){
        rules();
        const r=graph.rules.find(r=>r.key===state.rule)||graph.rules[0];
        if(r)inspector.append(cap('Rehearsal · '+r.key),text(r.why,'h3'),...r.when.map(w=>btn(title(w.id)+' '+w.op+' '+(w.value??''),()=>focusQ(w.id,'network'),'from-'+w.id)),
          text('Then offer'),btn(questions.find(q=>q.id===r.to).text,()=>focusQ(r.to,'network'),'to'),
          div('ob-line',link('../../visit/#graph','Open the rule editor')));
        inspector.append(div('ob-line',cap('Injury branch · proposal'),text('A positive rating opens a short follow-up. Choose Yes for an injury to reveal the event question.'),btn('Try the branch',()=>go('body'),'branch')));
      } else {history();examine();}
      const play=btn(timer?'Pause':'Replay',()=>{
        if(timer){stop();render();return;}
        state.day=0;state.cut=null;
        timer=setInterval(()=>{if(state.day===4)stop();seek(state.day+1,true);},1400);render();
      },'play');
      footer.append(play,cap('Sample day '+(1+day*7)),h('input',{type:'range','aria-label':'Sample week',min:0,max:5,value:day,'data-id':'day',onchange:e=>seek(+e.target.value)}),
        btn('Latest',()=>seek(5),'now'),btn('Graph JSON',()=>{
          const url=URL.createObjectURL(new Blob([JSON.stringify(graph,null,2)],{type:'application/json'}));
          const a=link(url,'Download');a.download='digital-me-example.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
        },'export'));
    }
    announce.textContent=agent?(team()[state.agent]?.head_subject||'Agent activity'):[area?.label,selected?.text,values.get(key(state.area,state.kind))!=null?kinds[state.kind]+' '+values.get(key(state.area,state.kind))+' of 10':'',suggestions.length+' follow-ups'].join(' · ');
    if(focus)Array.from(root.querySelectorAll('[data-id]')).find(el=>el.getAttribute('data-id')===focus)?.focus({preventScroll:true});
  }
  render();
  return {update(m){map=m;if(!map.areas.some(a=>a.id===state.area))state.area=null;
    if(!map.questions[state.qid]?.some(e=>e.area===state.area&&e.weight>0))state.qid=questions.find(q=>map.questions[q.id]?.some(e=>e.area===state.area&&e.weight>0))?.id;
    render();}};
}

async function standalone(root){
  try{
    const [doc,map]=await Promise.all([QUESTIONS_URL,BODY_MAP_URL].map(async url=>{
      const r=await fetch(url);if(!r.ok)throw Error('Missing catalogue');return r.json();
    }));
    mountObservatory(root,doc.questions,map);
  }catch{root.replaceChildren(text('Unable to open the graph. Check the catalogue and reload.'),link('../../admin/digital-me/','Open the mapping editor'));}
}
if(typeof document!=='undefined'){
  const root=document.getElementById('twin-lab');
  if(root)standalone(root);
}
