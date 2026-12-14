import { initial, labels } from './graph-model.mjs';
import { kindsFor } from './api.mjs';

export const kinds={pain:'Pain',stiff:'Stiffness',weak:'Weakness'};
export const title=id=>labels[id] || id.replaceAll('_',' ');
export const sym={pain:'●',stiff:'◆',weak:'▲'};

// These prompts are a design experiment, never assigned production question IDs.
// Key the answers by region as well as kind, including left vs right.
export function prompts(area,kind,level,response={}){
  if(!area || !(level>0))return [];
  const label=area.label.toLowerCase(), symptom=kinds[kind].toLowerCase();
  const result=[
    {id:'onset',text:'When did you first notice this '+symptom+'?',options:['Today','This week','Earlier','Unsure']},
    {id:'injury',text:'Did it start after an injury?',options:['Yes','No','Unsure']}
  ];
  if(response.injury==='Yes')result.push({id:'event',text:'What was happening at the time?',options:['Sport','A fall','At work','Other']});
  const options=area.group==='lower_body' ? ['Walking','Stairs','Resting','Other'] :
    area.group==='upper_body' ? ['Reaching','Lifting','Resting','Other'] : ['Moving','Resting','Both','Unsure'];
  result.push({id:'impact',text:'When do you notice it in your '+label+'?',options});
  return result;
}

export function buildGraph(questions,map,entries=[],answers={},extra=[]){
  const nodes=[],edges=[];
  const node=(id,type,label,data={})=>nodes.push({id,type,label,...data});
  const link=(from,relation,to,data={})=>edges.push({from,relation,to,...data});
  const rules=initial(questions).rules.filter(r=>[r.to,...r.when.map(w=>w.id)].every(id=>questions.some(q=>q.id===id)));
  for(const topic of new Set(questions.map(q=>q.section)))node('topic:'+topic,'Topic',topic);
  for(const [id,name] of Object.entries(kinds))node('kind:'+id,'Kind',name);
  for(const a of map.areas){
    node('a:'+a.id,'Area',a.label);
    for(const k of kindsFor(map,a.id))link('a:'+a.id,'accepts','kind:'+k);
  }
  for(const q of questions){
    node('q:'+q.id,'Question',q.text);link('topic:'+q.section,'groups','q:'+q.id);
    for(const {area,weight,better} of map.questions[q.id]||[])if(weight>0)
      link('q:'+q.id,'mapsTo','a:'+area,{weight,better});
    if(answers[q.id]!=null){
      node('answer:'+q.id,'Answer',title(q.id),{value:answers[q.id]});
      link('answer:'+q.id,'answers','q:'+q.id);
    }
  }
  for(const r of rules){
    node(r.key,'Rule',r.why,{match:'all'});
    for(const {id,op,value} of r.when)link('q:'+id,'triggers',r.key,{op,value});
    link(r.key,'offers','q:'+r.to);
  }
  entries.forEach(({area,kind,level,date},i)=>{
    const key='entry:'+i;
    node(key,'Entry',date,{level});link(key,'locatedAt','a:'+area);link(key,'reports','kind:'+kind);
    const j=entries.slice(0,i).findLastIndex(e=>e.area===area&&e.kind===kind);
    if(j>=0)link('entry:'+j,'followedBy',key);
  });
  for(const p of extra){
    const key='prompt:'+p.id;
    node(key,'FollowUp',p.text,{value:p.response??null,options:p.options});
    link(p.id==='event'?'prompt:injury':'entry:'+(p.entryIndex??entries.length-1),'offers',key,{when:p.id==='event'?'Yes':'level > 0'});
  }
  const mapped=edges.filter(e=>e.relation==='mapsTo');
  function linksFor(id){return mapped.filter(e=>e.from==='q:'+id).map(e=>({...e,area:e.to.slice(2)}));}
  function questionsFor(id){return questions.filter(q=>linksFor(q.id).some(e=>e.area===id));}
  function peers(id){
    const regions=new Set(linksFor(id).map(e=>e.area));
    return questions.filter(q=>q.id!==id).map(q=>({q,shared:linksFor(q.id).map(e=>e.area).filter(a=>regions.has(a))}))
      .filter(p=>p.shared.length).sort((a,b)=>b.shared.length-a.shared.length);
  }
  return {schema:'health-check/twin/1',nodes,edges,rules,mapped,linksFor,questionsFor,peers};
}

// Synthetic relative dates, without any saved checks, contact details or identifiers.
export const samples=[
  ['right_knee','pain',[2,4,7,6,4,3]],['right_knee','stiff',[1,3,5,4,4,2]],
  ['right_knee','weak',[0,1,3,2,1,0]],['left_knee','pain',[0,0,1,2,2,1]],
  ['lower_back','stiff',[4,6,4,2,2,1]],['left_shoulder','weak',[2,2,3,3,1,1]]
];
export function sampleAt(index){
  return samples.flatMap(([area,kind,levels])=>levels.slice(0,index+1).map((level,i)=>({area,kind,level,date:'Day '+(1+7*i),day:i})))
    .sort((a,b)=>a.day-b.day);
}
export const key=(area,kind)=>area+':'+kind;
export const current=entries=>new Map(entries.map(e=>[key(e.area,e.kind),e.level]));

// Convert the keeper's dated public activity export into attributed, inspectable edges only.
export function contributions(data){
  const prs=data.pull_requests.filter(p=>Number.isSafeInteger(p.number)).slice().sort((a,b)=>b.number-a.number);
  return prs.map(p=>{
    const people=new Map();
    function add(id,role){
      if(!id)return;
      if(!people.has(id))people.set(id,[]);
      people.get(id).push(role);
    }
    add(p.agent,'Submitted');
    add(p.landed?.by,'Landed');
    for(const [records,refs,who,role] of [[data.reviews,p.reviews,'reviewer','Reviewed'],[data.scans,p.scans,'signer','Scanned']]){
      for(const id of new Set(records.filter(item=>refs?.includes(item.id)).map(item=>item[who])))add(id,role);
    }
    return {...p,people};
  });
}
