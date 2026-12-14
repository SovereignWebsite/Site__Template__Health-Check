// Lab-only study of the Digital Me portrait. Side belongs to the person, independent
// of the camera and body shape. An older unsided report never colours either limb.
const forms = {
  // height, shoulder, chest, waist, hip, knee, heel, upper arm thickness
  male:    [1,    53, 46, 34, 41, 26, 27, 12],
  female:  [.97,  45, 39, 29, 48, 25, 24, 10],
  smaller: [.87,  42, 35, 28, 38, 22, 24,  9],
  larger:  [.985, 57, 55, 53, 58, 33, 32, 16]
};
const names = {
  shoulders:'shoulder', arms:'arm', elbows:'elbow', wrists_hands:'wrist and hand',
  hips:'hip', knees:'knee', ankles_feet:'ankle and foot',
  upper_back:'upper back', lower_back:'lower back', head:'head', neck:'neck', chest:'chest'
};
const tones = ['#60e5d4','#73e4c9','#8de5b7','#ade6a3','#d5e68e','#f5df83','#ffca77','#ffac71','#ff9275','#ff7980','#ff6490'];
let sequence=0;
export function labPortrait(doc, choose) {
  const el=(tag,attrs,...children)=>{
    const n=doc.createElementNS('http://www.w3.org/2000/svg',tag);
    for (const [key,value] of Object.entries(attrs)) n.setAttribute(key,String(value));
    n.append(...children);
    return n;
  };
  const g=(attrs,...items)=>el('g',attrs,...items);
  const line=(d,stroke='#335b75',opacity=.46,width=1.1)=>el('path',{d,fill:'none',stroke,opacity,'stroke-width':width,'stroke-linecap':'round'});
  const ring=(r,attrs)=>el('circle',{cx:0,cy:0,r,...attrs});
  const text=(x,y,str,size,fill)=>el('text',{x,y,fill,'font-size':size,'text-anchor':'middle','font-weight':700},str);
  const id='hc-lab-'+(++sequence)+'-';
  const paint=name=>'url(#'+id+name+')';
  const grad=(name,stops)=>el('linearGradient',{id:id+name},...stops.map((c,i)=>
    el('stop',{offset:i/(stops.length-1),'stop-color':c})));
  const surface=(d,fill)=>el('path',{d,fill:paint(fill)});
  const defs=el('defs',{},
    grad('limb',['#5286a3','#92c3d4','#c2e8ef','#84b8cf','#4e849e']),
    grad('torso',['#5489a6','#a4d5e3','#d2f2f1','#a4d5e3','#5489a6']),
    grad('head',['#6093ad','#d9f5f6','#add9e6','#5284a5']));
  const figure=el('svg',{class:'lab-portrait',viewBox:'0 0 300 470',role:'img',focusable:'false',
    preserveAspectRatio:'xMidYMid meet','font-family':'system-ui,sans-serif'});
  const grid=g({'pointer-events':'none'},
    g({transform:'translate(150 211)',fill:'none',stroke:'#84efe2','stroke-opacity':.12},
      ring(136,{'stroke-dasharray':'2 6'}),ring(109,{}),ring(78,{})),
    line('M150 2V451M9 211H291','#b5fff5',.1),
    ...[1,.74,.4].map(k=>el('ellipse',{cx:150,cy:447,rx:92*k,ry:13*k,fill:'#91e7ea','fill-opacity':.04,
      stroke:'#a7fff5','stroke-opacity':.26})));
  function render({shape='male',view='front',area,side=null,marks=[],zoom=false}={}) {
    const [scale,s,c,w,h,k,a,b]=Object.hasOwn(forms,shape)?forms[shape]:forms.male;
    const back=view==='back', offset=447*(1-scale), y=n=>n*scale+offset;
    const elbow=s+19, hand=elbow+22, leg=Math.round(h*.28);
    // Keep the profile and touch coordinates on the same skeleton. Each half
    // is reflected around the person's midline before applying the height.
    const half=sign=>g({transform:'scale('+sign+' 1)'},
      surface(`M 1 217 Q ${h-8} 196 ${h} 211
        C ${h+6} 248 ${k+leg} 289 ${k+leg} 313
        Q ${k+leg} 325 ${k+leg+1} 335
        C ${k+leg+6} 360 ${a+6} 387 ${a+7} 412
        Q ${a+7} 421 ${a+18} 436 Q ${a+25} 446 ${a+13} 447
        Q ${a+3} 447 ${a-7} 438 Q ${a-11} 433 ${a-7} 418
        C ${a-5} 387 ${k-leg-4} 354 ${k-leg} 328 Q ${k-leg+2} 321 ${k-leg} 307
        Q 3 276 1 244 Z`,'limb'),
      surface(`M ${s-10} 85 Q ${s+b} 79 ${s+b+3} 107
        L ${elbow+b-3} 168 Q ${elbow+b} 178 ${hand+5} 220
        L ${hand+15} 232 Q ${hand+22} 247 ${hand+15} 245 L ${hand+10} 239
        Q ${hand+22} 270 ${hand+10} 264 Q ${hand+4} 261 ${hand-1} 246 L ${hand-7} 225
        C ${elbow-6} 195 ${elbow-b+3} 179 ${elbow-b+2} 169
        Q ${s-b} 129 ${s-b} 111 L ${s-16} 101 Z`,'limb'),
      line(`M ${s+b-2} 106 Q ${s+b+1} 131 ${elbow+1} 158 M ${elbow+3} 179 Q ${elbow+4} 193 ${hand} 218
        M ${h-7} 227 Q ${h-9} 261 ${k+1} 299 M ${k+5} 337 Q ${k+10} 353 ${a} 398`,'#efffff',.42,1.5),
      line(`M ${k-leg+2} 266 Q ${k-4} 289 ${k-5} 303 M ${k-6} 337 Q ${k-11} 353 ${a-3} 382`),
      back?line(`M ${k-8} 315 Q ${k} 322 ${k+8} 315`):
        line(`M ${k-7} 313 Q ${k} 307 ${k+7} 313 L ${k+4} 325 Q ${k} 330 ${k-4} 325 Z`));
    const contour=sign=>`L ${sign*12} 56 L ${sign*13} 68 Q ${sign*19} 76 ${sign*(s-6)} 82
      Q ${sign*(s+11)} 86 ${sign*(s+b+2)} 102 Q ${sign*(s-4)} 104 ${sign*c} 125
      C ${sign*c} 140 ${sign*w} 148 ${sign*w} 166 Q ${sign*w} 178 ${sign*h} 207
      L ${sign*h} 219 Q ${sign*(h-15)} 231 0 239`;
    const trunk=surface('M0 56 '+contour(1)+' L0 56 '+contour(-1)+' Z','torso');
    const head=surface('M-20 34 Q-23 8 0 8 Q23 8 20 34 Q24 32 21 42 L17 46 Q14 56 5 62 Q0 65 -5 62 Q-14 56 -17 46 L-21 42 Q-24 32 -20 34Z','head');
    const detail=back?g({},
      line('M0 65V197 M-32 96Q-15 109 -6 118 M32 96Q15 109 6 118 M-32 208Q-18 221 0 207Q18 221 32 208', '#346080',.58,1.6),
      line('M-35 110Q-19 131 -7 136 M35 110Q19 131 7 136 M-4 71V168 M4 71V168','#ffffff',.38,1.4)):
      g({},line(`M${-s+4} 94 Q-25 88 0 99 Q25 88 ${s-4} 94 M-29 120 Q-15 128 -4 120 M29 120 Q15 128 4 120 M-30 187Q-19 192 0 211Q19 192 30 187 M0 105V154 M-14 36L-6 37 M6 37L14 36 M-5 52Q0 55 5 52`),
        line('M-14 73 L-5 91 M14 73L5 91 M-18 153Q-16 167 -22 179 M18 153Q16 167 22 179','#fff',.44,1.5));
    const body=g({transform:'translate(150 '+offset+') scale(1 '+scale+')','pointer-events':'none'},half(-1),half(1),trunk,head,detail);
    const targets=[], pair=(region,x,v)=>{
      const left=back?-x:x;
      targets.push([region,'left',150+left,y(v)],[region,'right',150-left,y(v)]);
    };
    pair('shoulders',s,95);
    pair('arms',s+10,134);
    pair('elbows',elbow,174);
    pair('wrists_hands',hand,231);
    pair('hips',h-10,209);
    pair('knees',k,318);
    pair('ankles_feet',a,421);
    targets.push(['head',null,150,y(32)],['neck',null,150,y(70)]);
    if (back) targets.push(['upper_back',null,150,y(117)],['lower_back',null,150,y(174)]);
    else targets.push(['chest',null,150,y(120)]);
    const selected=targets.find(([part,s])=>part===area && s===side);
    const focus=zoom && selected;
    const width=focus?158:300, height=focus?244:470;
    const left=focus?Math.max(0,Math.min(300-width,selected[2]-width/2)):0;
    const top=focus?Math.max(0,Math.min(470-height,selected[3]-height/2)):0;
    figure.setAttribute('viewBox',[left,top,width,height].join(' '));
    const markers=g({}), readouts=[];
    for (const target of targets) {
      const [part,s,x,v]=target, active=target===selected;
      const value=marks.find(m=>m.area===part && (m.side??null)===s)?.level;
      const rated=Number.isInteger(value)&&value>=0&&value<=10;
      const colour=rated?tones[value]:'#e5f7ff', name=(s?s+' ':'')+names[part];
      const description=name+(rated?', '+value+' of 10':', unrated');
      if (active||rated) readouts.push((active?'Selected ':'')+description);
      const mark=g({transform:'translate('+x+' '+v+')','data-part':part,'data-side':s??'',
        'data-level':rated?value:'','data-selected':active,cursor:'pointer'},el('title',{},description));
      if (active||rated) mark.append(ring(active?22:17,{fill:colour,opacity:.22}));
      if (active) mark.append(ring(15,{fill:'none',stroke:'#fff','stroke-width':1.8}));
      mark.append(ring(rated||active?11:6,{fill:rated?colour:'#102c43',stroke:rated?'#0b3242':colour,'stroke-width':1.6}),
        rated?text(0,4,String(value),11,'#122c3c'):ring(active?4:2,{fill:colour}),
        ring(22,{fill:'#fff','fill-opacity':0}));
      mark.addEventListener('click',()=>choose(part,s));
      markers.append(mark);
    }
    const keys=g({'pointer-events':'none'});
    if (!focus) {
      keys.append(text(43,33,back?'YOUR LEFT':'YOUR RIGHT',10,'#afe5e8'),
        text(257,33,back?'YOUR RIGHT':'YOUR LEFT',10,'#afe5e8'));
    }
    const description=(back?'Back':'Front')+' view. '+readouts.join('. ');
    figure.setAttribute('aria-label',description);
    figure.replaceChildren(defs,grid,body,keys,markers);
  }
  return {figure,render};
}
