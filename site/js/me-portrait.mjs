// A navigation surface for self-reports. The paths are schematic and never estimate tissue health.
export function portrait(doc, choose, { regions, prefix = '' } = {}) {
  const svg = (tag, attrs, ...children) => {
    const node = doc.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k,v] of Object.entries(attrs)) node.setAttribute(k, v);
    node.append(...children);
    return node;
  };
  const path = (d, attrs = {}) => svg('path', { d, ...attrs });
  const grad = (id, colours) => svg('linearGradient', { id: prefix + id }, ...colours.map((c,i) =>
    svg('stop', { offset: i/(colours.length-1), 'stop-color': c })));
  const circle = (cx,cy,r,attrs) => svg('circle', {cx,cy,r,...attrs});
  const defs = svg('defs', {},
    grad('me-skin',['#4f829c','#a8deea','#8cc1d3','#477b98','#5b94ac']),
    grad('me-core',['#356386','#a8dae5','#d8f6ef','#a8dae5','#356386']),
    grad('me-head',['#6594b3','#c9eeef','#89bbd0','#45738f']));
  const figure = svg('svg',{ viewBox:'0 0 300 470', 'aria-hidden':'true',class:'me-art',focusable:'false' },defs);
  figure.append(...[138,115,89].map(r=>circle(150,209,r,{fill:'none',stroke:'#9bdedb','stroke-opacity':.13,'stroke-dasharray':r===138?'2 5':'none'})),
    path('M150 3V451M6 209H294',{stroke:'#c2ffff','stroke-opacity':.18,'stroke-dasharray':'3 6'}),
    ...[1,.78,.45].map(k=>svg('ellipse',{cx:150,cy:448,rx:99*k,ry:13*k,fill:'#94c3de','fill-opacity':.04,stroke:'#8ce4df','stroke-opacity':.26})));
  if (regions) {
    figure.setAttribute('aria-hidden', 'false');
    figure.setAttribute('role', 'group');
    figure.setAttribute('aria-label', 'Calculated body map. Arrow keys move between areas. Enter chooses one.');
  }
  const half = (mirror) => svg('g',{transform:mirror?'translate(300 0) scale(-1 1)':'translate(0 0)'},
    path('M132 214 C121 215 114 211 112 200 C105 227 107 245 112 275 Q117 304 116 310 Q114 321 115 328 C109 358 120 376 120 409 L118 419 L107 436 Q100 446 111 447 Q123 447 131 439 L137 434 Q139 429 135 418 L135 401 Q138 375 139 357 Q140 339 137 328 Q136 321 139 307 Q144 288 147 264 L150 225Z',{fill:'url(#'+prefix+'me-skin)'}),
    path('M108 91 Q90 85 87 103 L77 155 Q73 167 71 177 Q68 190 60 219 L50 230 Q44 237 44 245 Q44 250 48 246 L54 238 L48 257 Q46 268 53 265 Q62 260 64 249 L70 226 Q86 200 89 183 L92 173 Q102 152 105 131 L115 116Z',{fill:'url(#'+prefix+'me-skin)'}),
    path('M113 224 Q112 247 124 281 Q130 302 124 310 M137 256 Q130 275 132 301 M120 313 Q126 308 134 315 L131 324 Q126 328 121 322 Z M120 337 Q119 359 128 394 M135 339 Q137 350 130 371 M94 111 Q88 131 84 154 M81 176 Q82 186 66 219',
      {fill:'none',stroke:'#244968','stroke-width':1.2,opacity:.32}));
  const back = svg('g',{},path('M150 65V203 M116 94Q135 114 145 115 M184 94Q165 114 155 115 M117 204Q130 220 150 207Q170 220 183 204',
    {stroke:'#426580',opacity:.55,fill:'none','stroke-width':2}));
  const front = svg('g',{},path('M101 94 Q124 88 150 99 Q178 88 199 94 M112 119 Q130 130 148 119 M188 119 Q170 130 152 119 M112 187Q129 192 150 213Q171 192 188 187 M150 104V154 M136 36L144 37 M156 37L164 36 M145 53Q150 55 155 53',
    {stroke:'#305472',opacity:.36,fill:'none','stroke-width':1.25}));
  figure.append(half(false),half(true),
    path('M138 54 L137 68 Q132 76 103 82 Q89 85 87 103 Q103 107 107 126 Q120 159 113 183 Q106 207 111 223 L130 229 L150 238 L170 229 L189 223 Q194 207 187 183 Q180 159 193 126 Q197 107 213 103 Q211 85 197 82 Q168 76 163 68 L162 54Z',{fill:'url(#'+prefix+'me-core)'}),
    path('M130 34 Q127 8 150 8 Q173 8 170 34 Q174 32 171 42 L167 46 Q164 56 155 62 Q150 65 145 62 Q136 56 133 46 L129 42 Q126 32 130 34Z',{fill:'url(#'+prefix+'me-head)'}),front,back);

  // One region per stored area. Each side of a pair is its own area (B5, Dinis 13 Dec 2026: "my pain is on my right
  // knee, not my left knee"). Left and right are the person's own: on the Front the person faces the viewer, so their
  // right side is on the viewer's left (x below 150); on the Back it is on the viewer's right.
  const both = (x,y) => [[x,y],[300-x,y]];
  const PAIRS = {shoulder:[101,97],arm:[90,135],elbow:[81,173],wrist_hand:[60,231],hip:[118,209],knee:[126,318],ankle_foot:[127,421]};
  const sides = facing => Object.fromEntries(Object.entries(PAIRS).flatMap(([part,[x,y]]) => {
    const near = [[x,y]], far = [[300-x,y]];
    return [['right_'+part, facing ? near : far], ['left_'+part, facing ? far : near]];
  }));
  const middle = {head:[[150,33]],neck:[[150,70]]};
  const points = {
    Front:{...middle,...sides(true),chest:[[150,123]]},
    Back:{...middle,...sides(false),upper_back:[[150,119]],lower_back:[[150,176]]},
    Inside:{brain:[[150,30]],lungs:[[132,108],[168,108]],heart:[[157,136]],liver:[[129,160]],stomach:[[170,167]],kidneys:both(132,194)}
  };
  function render(view, selected, readings, name, references = new Set(), signals = new Map()) {
    front.setAttribute('opacity',view==='Back'?0:1);
    back.setAttribute('opacity',view==='Back'?1:0);
    const focused = regions && Object.values(regions).find(r => r.g === doc.activeElement);
    const targets=points[view], group=svg('g',{'class':'me-marks'});
    for (const [id,locations] of Object.entries(targets)) {
      const active = selected === id, value = readings.get(id);
      // A compact visit rail supplies a named keyboard button per region and a
      // calculated band colour. Only self-reports use numeric intensity tags.
      const region = regions?.[id];
      if (regions && !region) continue;
      if (region) {
        region.g.replaceChildren(region.t);
        group.append(region.g);
      }
      const c = region ? value || '#d8f4ff' : intensity(value);
      for (const [x,y] of locations) {
        const g = svg('g',{'data-part':id,class:active?'me-active':''});
        if (value != null || active) g.append(circle(x,y,active?26:17,{fill:c,opacity:.17}),
          circle(x,y,active?16:11,{fill:c,opacity:.34,stroke:c}));
        g.append(circle(x,y,active?10:6,{fill:'#0b2235',stroke:c,'stroke-width':active?2.5:1.4}),
          circle(x,y,active?5:2.6,{fill:c}),
          circle(x,y,view==='Inside'?16:22,{fill:'#fff','fill-opacity':0}));
        if (references.has(id)) g.append(circle(x,y,active?18:13,{class:'me-reference',fill:'none',
          stroke:'#102532','stroke-width':3,'stroke-dasharray':'5 3','pointer-events':'none'}),
          circle(x,y,active?18:13,{fill:'none',stroke:'#fff','stroke-width':1.5,'stroke-dasharray':'5 3','pointer-events':'none'}));
        // Shape encodes which symptom, size encodes its reported intensity. A zero stays visible.
        if (!region && signals.has(id)) {
          const values=signals.get(id);
          for (const [index,[kind,mark,colour]] of [
            ['pain','●','#ff8b99'],['stiff','◆','#ffd079'],['weak','▲','#bbabff']
          ].entries()) {
            const entry=values.get(kind);
            if(!entry)continue;
            const dx=(index-1)*12, dy=-16;
            const tile=svg('g',{'data-symptom':kind,'data-value':entry.level,'pointer-events':'none'},
              svg('title',{},{pain:'Pain',stiff:'Stiffness',weak:'Weakness'}[kind]+' '+entry.level+'/10'+(entry.saved?', last saved':'')),
              circle(x+dx,y+dy,6,{fill:'#091c2c',stroke:colour,'stroke-width':1,'stroke-dasharray':entry.saved?'2 2':'none'}),
              svg('text',{x:x+dx,y:y+dy,'dominant-baseline':'central','text-anchor':'middle',fill:colour,'font-size':7+entry.level*.45},mark));
            g.append(tile);
          }
        }
        if (!region) g.addEventListener('click',()=>choose(id));
        (region?.g || group).append(g);
      }
    }
    if (!regions && targets[selected]) {
      const [x,y]=targets[selected][0], val=readings.get(selected);
      // "Right knee" reads as a small "Right" over "Knee · 7", so the tag keeps its width.
      const side = /^(Left|Right) (.+)$/.exec(name);
      const part = side ? side[2].charAt(0).toUpperCase()+side[2].slice(1) : name;
      const short = part.length>12 ? part.split(' ')[0] : part;
      const tag=svg('g',{'pointer-events':'none'});
      const lineY = y>388 ? y-36 : y+29, high = side ? 18 : 14;
      // The tag sits on the same side of the figure as the point, so its line never crosses the body.
      const right = x>150, mid = right ? 251 : 49;
      tag.append(path('M'+x+' '+y+' L'+(right?x+24:x-24)+' '+lineY+' H'+(right?223:77),{stroke:intensity(val),fill:'none','stroke-width':1.2}),
        svg('rect',{x:mid-45,y:lineY-high,width:90,height:high*2,rx:7,fill:'#0b2436',stroke:intensity(val)}));
      if (side) tag.append(svg('text',{x:mid,y:lineY-4,'text-anchor':'middle',fill:'#bfe9f2','font-size':10,'font-weight':600},side[1]));
      tag.append(svg('text',{x:mid,y:lineY+(side?10:4),'text-anchor':'middle',fill:'#fff','font-size':12,'font-weight':650},short+(val==null?'':' · '+val)));
      group.append(tag);
    }
    marks.replaceChildren(group);
    if (focused?.g.isConnected) focused.g.focus({preventScroll:true});
  }
  const marks=svg('g',{});
  figure.append(marks);
  return {figure,render,viewFor:(id,view)=>points[view][id]?view:Object.keys(points).find(v=>points[v][id])||'Front'};
}

// A continuous representation of the number chosen, with no clinical thresholds.
export function intensity(n) {
  return n == null ? '#d8f4ff' : ['#60e5d4','#73e4c9','#8de5b7','#ade6a3','#d5e68e','#f5df83','#ffca77','#ffac71','#ff9275','#ff7980','#ff6490'][n];
}
