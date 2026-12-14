// Bundled because the offline Lab disallows connections. A test compares these fields with questions.json.
export const questions = [
  {"id":"sleep_hours","section":"Sleep","text":"On a usual night, how many hours do you sleep?","type":"number","min":0,"max":16,"step":0.5,"unit":"hours"},
  {"id":"sleep_quality","section":"Sleep","text":"How would you rate your sleep quality?","type":"scale","min":1,"max":5,"step":1,"unit":"1 to 5"},
  {"id":"wake_rested","section":"Sleep","text":"Do you usually wake feeling rested?","type":"boolean","unit":""},
  {"id":"exercise_days","section":"Activity","text":"On how many days a week do you exercise for 30 minutes or more?","type":"number","min":0,"max":7,"step":1,"unit":"days a week"},
  {"id":"steps_estimate","section":"Activity","text":"Roughly how many steps do you walk on a usual day?","type":"number","min":0,"max":40000,"step":500,"unit":"steps a day"},
  {"id":"sitting_hours","section":"Activity","text":"How many hours a day do you spend sitting?","type":"number","min":0,"max":20,"step":0.5,"unit":"hours a day"},
  {"id":"fruit_veg_portions","section":"Food and drink","text":"How many portions of fruit and vegetables do you eat on a usual day?","type":"number","min":0,"max":15,"step":1,"unit":"portions a day"},
  {"id":"water_glasses","section":"Food and drink","text":"How many glasses of water do you drink on a usual day?","type":"number","min":0,"max":20,"step":1,"unit":"glasses a day"},
  {"id":"caffeine_drinks","section":"Food and drink","text":"How many caffeinated drinks do you have on a usual day?","type":"number","min":0,"max":15,"step":1,"unit":"drinks a day"},
  {"id":"meal_pattern","section":"Food and drink","text":"How regular are your mealtimes?","type":"choice","options":[{"value":"regular","label":"Mostly regular"},{"value":"mixed","label":"Sometimes regular"},{"value":"irregular","label":"Mostly irregular"}],"unit":""},
  {"id":"alcohol_units","section":"Habits","text":"How many units of alcohol do you drink in a usual week?","type":"number","min":0,"max":100,"step":1,"unit":"units a week"},
  {"id":"smoking","section":"Habits","text":"Do you currently smoke or vape?","type":"boolean","unit":""},
  {"id":"screen_time_hours","section":"Habits","text":"Outside work, how many hours a day do you spend on screens?","type":"number","min":0,"max":20,"step":0.5,"unit":"hours a day"},
  {"id":"stress","section":"Wellbeing","text":"Over the last two weeks, how stressed have you felt?","type":"scale","min":1,"max":5,"step":1,"unit":"1 to 5"},
  {"id":"mood","section":"Wellbeing","text":"Over the last two weeks, how would you rate your mood?","type":"scale","min":1,"max":5,"step":1,"unit":"1 to 5"},
  {"id":"energy","section":"Wellbeing","text":"How would you rate your energy on a usual day?","type":"scale","min":1,"max":5,"step":1,"unit":"1 to 5"},
  {"id":"social_contact","section":"Wellbeing","text":"How often do you talk with friends or family?","type":"choice","options":[{"value":"most_days","label":"Most days"},{"value":"weekly","label":"A few times a week"},{"value":"rarely","label":"Rarely"}],"unit":""},
  {"id":"outdoor_minutes","section":"Wellbeing","text":"How many minutes a day do you spend outdoors?","type":"number","min":0,"max":600,"step":5,"unit":"minutes a day"}
];

// The portrait works in regions and the person's own side. Every stored point uses the site's body-map ids
// (left_knee, right_knee, lower_back), as in site/api/latest/data/body-map.json; a test compares them.
// A legacy pair id (knees) stays on an unsided historical point and never appears on the left or right curve.
export const areas={knees:'Knee',hips:'Hip',shoulders:'Shoulder',arms:'Arm',elbows:'Elbow',
  wrists_hands:'Wrist and hand',ankles_feet:'Ankle and foot',lower_back:'Lower back',upper_back:'Upper back',
  head:'Head',neck:'Neck',chest:'Chest'};
const single={knees:'knee',hips:'hip',shoulders:'shoulder',arms:'arm',elbows:'elbow',wrists_hands:'wrist_hand',ankles_feet:'ankle_foot'};
export const paired=id=>Object.hasOwn(single,id);
// Region and side to a body-map id: left_knee, lower_back, or the legacy pair id when no side was recorded.
export const bodyId=(region,side)=>paired(region)&&side ? side+'_'+single[region] : region;
// A body-map id back to the portrait's region and side.
export function where(id) {
  const m=/^(left|right)_(.+)$/.exec(id||'');
  const region=m && Object.keys(single).find(r=>single[r]===m[2]);
  return region ? {region,side:m[1]} : {region:id,side:null};
}
export const bodyIds=Object.keys(areas).flatMap(r=>paired(r)?[bodyId(r,'left'),bodyId(r,'right')]:[r]);
export const caption=(area,side)=>side ? (side==='left'?'Left ':'Right ')+areas[area].toLowerCase() :
  paired(area) ? areas[area]+' · side unknown' : areas[area];
export const same=(a,b)=>a.area===b.area && a.kind===b.kind;
export const series=(list,key)=>list.filter(p=>same(p,key)).sort((a,b)=>a.date.localeCompare(b.date)||a.id-b.id);
export const latest=(list,key)=>series(list,key).at(-1);

export function localDay(d=new Date(),ago=0) {
  return new Date(Date.UTC(d.getFullYear(),d.getMonth(),d.getDate()-ago)).toISOString().slice(0,10);
}
export function display(p) {
  const q=questions.find(q=>q.id===p.kind);
  if (!q) return p.value+'/10';
  if (q.type==='boolean') return p.value?'Yes':'No';
  if (q.type==='choice') return q.options.find(o=>o.value===p.value).label;
  if (q.type==='scale') return p.value+'/5';
  return Number(p.value).toLocaleString('en-GB')+' '+q.unit;
}
export function valid(key,value) {
  const q=questions.find(q=>q.id===key.kind);
  if (q) {
    if (key.area!=null) return false;
    if (q.type==='boolean') return typeof value==='boolean';
    if (q.type==='choice') return q.options.some(o=>o.value===value);
    return Number.isFinite(value)&&value>=q.min&&value<=q.max&&Number.isInteger((value-q.min)/q.step);
  }
  // New points need a body-map id; an unsided legacy pair id (knees) is history only.
  if (!bodyIds.includes(key.area)||!Number.isInteger(value)||value<0||value>10) return false;
  return key.kind==='pain'||(key.kind==='impact' && ['knees','lower_back','upper_back'].includes(where(key.area).region));
}
export function recordBook(now=new Date()) {
  let items=[], sequence=0;
  const undo=[];
  const example=(area,side,value,days,kind='pain')=>items.push({area:area&&bodyId(area,side),kind,value,id:++sequence,
    date:localDay(now,days),source:'Sample'});
  [8,6,7,5,3].forEach((n,i)=>example('knees','left',n,13-i*3));
  [2,1,2,0,1].forEach((n,i)=>example('knees','right',n,13-i*3));
  [5,4,2].forEach((n,i)=>example('lower_back',null,n,9-i*4));
  example('knees',null,4,24);
  example('shoulders','right',2,4);
  const values=[7.5,4,true,4,8500,6.5,5,7,2,'regular',2,false,2.5,2,4,4,'weekly',45];
  questions.forEach((q,i)=>example(null,null,values[i],i%6+1,q.id));
  return {
    get entries(){return items.slice();},
    get canUndo(){return undo.length>0;},
    add({area=null,kind},value,date,id=null) {
      if (!valid({area,kind},value) || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
          !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10)!==date ||
          date>localDay(now)) throw Error('Choose a valid value and a date up to today.');
      const original=items.find(p=>p.id===id);
      if (id!==null && (!original || !same(original,{area,kind}))) throw Error('Choose an existing entry.');
      undo.push(items);
      const p={area,kind,value,date,id:++sequence,source:original?'Edited':'Added'};
      items=[...items.filter(row=>row.id!==id),p];
      return p;
    },
    remove(ids) {
      const keep=items.filter(p=>!ids.has(p.id));
      if (keep.length!==items.length) {undo.push(items);items=keep;}
    },
    restore(){items=undo.pop()||items;}
  };
}
