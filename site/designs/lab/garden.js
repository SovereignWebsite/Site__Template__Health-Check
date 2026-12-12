// Seven landscape variations share one horizon. Supply a distinct key for each instance.
function gardenArt(index=0,theme='clay',key='garden') {
  const palettes = {
    clay:   ['#f2e3ca','#fdf4de','#f36a47','#ffb976','#c6c9a6','#a5b59e','#74998a','#346e68','#164d4e','#082e34','#9dbfb1','#ffe0a3'],
    lagoon: ['#d5ebe0','#ffeed0','#f57e57','#ffcd7d','#a8cbb3','#73b3a1','#469a90','#1d746f','#115364','#0a3642','#73c5b7','#fff0b3'],
    lilac:  ['#e6dff4','#fff1df','#ee7181','#ffc18c','#c6badb','#a99fbd','#807fa5','#545987','#45446e','#242846','#b9b5dc','#ffdebb'],
    carbon: ['#172f41','#7a8c99','#ed9268','#f9cd99','#98aa9b','#6f998c','#447c78','#255460','#1a3845','#071924','#56818d','#fddbb8'],
    ink:    ['#0c0c10','#555762','#fff06c','#fffabb','#adb1af','#878e96','#666c76','#414954','#242833','#08080c','#cad7d4','#fff8a2']
  }
  const i=Math.max(0,Math.min(6,Math.round(Number(index)||0)))
  const night=i===1, dark=night||theme==='ink'||theme==='carbon'
  const evenings={
    clay:['#112c44','#5a8299','#f7e5b2','#fff5d7','#8ba6aa','#669198','#527884','#305971','#193e56','#0a2134','#63879a','#f2e4bf'],
    lagoon:['#0a404e','#549a99','#ffe7ac','#fffdd5','#7dc6c0','#4e9594','#387c7c','#225763','#114251','#052735','#6fafa0','#fff0b3'],
    lilac:['#221c47','#7f739f','#f8e0c6','#f2f4df','#ab9dc3','#8f85ae','#6b658d','#4c5178','#35375c','#151333','#9892b7','#ffeaed'],
    carbon:['#111523','#4e5974','#f7e5b2','#fff5d7','#798b97','#5c7482','#426475','#2d4553','#172733','#060f17','#628583','#ffe9d7'],
    ink:palettes.ink
  }
  const scheme=night?evenings:palettes
  const [sky,haze,sun,flame,far,hill,grove,ridge,near,twig,water,glint]=Object.hasOwn(scheme,theme)?scheme[theme]:scheme.clay
  const id='ga-'+Array.from(String(key),v=>v.codePointAt(0).toString(36)).join('-')+'-'
  const fill=n=>'url(#'+id+n+')'
  const list=(n,fn)=>Array.from({length:n},(_,k)=>fn(k)).join('')
  const fade=(name,top,bottom)=>`<linearGradient id="${id+name}" x2="0%" y2="100%"><stop stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient>`
  const p=(d,c,o=1)=>`<path d="${d}" fill="${c}" opacity="${o}"/>`
  const dot=(x,y,r,c,o=1)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="${c}" opacity="${o}"/>`
  let seed=806
  const rand=()=>((seed=seed*16807%2147483647)/2147483647)
  const grain=(name,size,n,colour,thickness,alpha)=>`<pattern id="${id+name}" patternUnits="userSpaceOnUse" width="${size}" height="${size}">
    <path fill="none" stroke="${colour}" stroke-linecap="round" stroke-width="${thickness}" opacity="${alpha}" d="${list(n,()=>`M${(rand()*size).toFixed(1)} ${(rand()*size).toFixed(1)}l${(.2+rand()*.6).toFixed(1)} .1`)}"/></pattern>`
  const [sx,sy,sr]=[[350,177,106],[354,133,72],[363,154,95],[358,184,119],[331,145,79],[328,170,103],[360,180,95]][i]
  const leaf=(x,y,a,len,w,bend=0,colour=twig)=>`<g transform="translate(${x} ${y}) rotate(${a}) scale(${len/100} ${(w/30).toFixed(2)})">
    ${p(`M0 0 C16 ${-27+bend} 51 ${-11+bend} 100 0 C62 ${4+bend} 44 ${31+bend} 0 0Z`,colour)}
    ${p(`M2 0 Q43 ${bend-1} 84 0 Q44 ${bend+1.6} 2 0Z`,haze,.36)}
  </g>`
  const bird=(x,y,s,a)=>`<g transform="translate(${x} ${y}) rotate(${a}) scale(${s})">${p('M-23 -7Q-11 -8 .4 0 Q10 -11 23 -8 Q10 -6 2 4 Q1 5 -1 4 Q-8 -4 -23 -7Z',dark?glint:twig)}</g>`
  const star=(x,y,r,c)=>`<g transform="translate(${x} ${y}) scale(${r})">${p('M0 -1Q0 0 .77 0Q0 0 0 1Q0 0 -.77 0Q0 0 0 -1',c)}</g>`
  const cypress=(x,y,h,c)=>`<g transform="translate(${x} ${y}) scale(${h/60})">${p('M-1 0L-1 -7 Q-7 -11 -5 -23 Q-4 -38 0 -60 Q7 -27 5 -17 Q5 -9 1 -7 L1 0Z',c)}</g>`
  const fruit=(x,y,r)=>`${dot(x,y,r+1,haze,.68)}${dot(x+1,y,r,fill('sun'))}${leaf(x,y-r+4,-145,r*1.27,r*.51,7)}`
  const boat=(x,y,s)=>`<g transform="translate(${x} ${y}) scale(${s})">
    ${p('M-24 -6 H23 L17 0 H-15Z M-2 -8 V-58 H0 V-8Z',twig)}
    ${p('M1 -56 L22 -11 Q10 -14 1 -10Z',haze)}
    ${p('M-4 -47 Q-20 -26 -24 -10 L-4 -10Z',sun)}
    ${p('M-12 2L43 3 -16 4 Z M-3 6H18L1 8Z',twig,.4)}
  </g>`
  const disc=paint=>night?p('M341 62 A72 72 0 1 0 424 150 A64 64 0 0 1 341 62Z',paint):dot(sx,sy,sr,paint)
  const branch=`<g>
    ${p('M174 491 C170 390 155 333 118 246 C98 195 82 161 94 87 C86 147 103 186 125 238 C160 321 186 370 196 490Z',twig)}
    ${p('M159 349 Q138 301 44 259 Q130 290 158 327 M145 301 Q137 240 184 187 Q143 235 153 311 M166 405 Q171 321 252 283 Q172 327 178 419 M101 188 Q106 137 144 98 Q108 139 105 198',twig)}
    ${leaf(93,111,-81,83,27,8)}
    ${leaf(93,132,-142,92,38,-5)}
    ${leaf(119,132,-49,94,31,6)}
    ${leaf(97,170,-168,112,40,6)}
    ${leaf(108,204,-37,96,34,0)}
    ${leaf(119,236,-155,125,41,-8)}
    ${leaf(133,272,-174,54,22,2)}
    ${leaf(155,235,-50,103,36,-9)}
    ${leaf(151,262,-21,102,34,6)}
    ${leaf(145,300,-16,63,24,-5)}
    ${leaf(91,282,-154,108,36,-5)}
    ${leaf(127,306,173,137,44,8)}
    ${leaf(181,359,-69,67,29,-8)}
    ${leaf(213,305,-33,78,26,2)}
    ${leaf(196,328,-8,107,41,3)}
    ${leaf(169,397,-14,128,44,-3)}
    ${leaf(168,409,-141,129,39,1)}
    ${leaf(169,426,192,166,57,5)}
    ${leaf(179,453,-20,171,58,2)}
  </g>`
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 460" preserveAspectRatio="xMidYMid slice" width="600" height="460" aria-hidden="true" focusable="false">
  <defs>
   <linearGradient id="${id}sky" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="460"><stop stop-color="${sky}"/><stop offset="1" stop-color="${haze}"/></linearGradient>${fade('sun',sun,flame)}${fade('sea',haze,water)}
   ${grain('fleck',41,227,'#092635',.5,.106)}${grain('dust',47,258,'#fff5de',.59,.124)}
   <pattern id="${id}cut" width="5" height="4" patternUnits="userSpaceOnUse"><path d="M0 1h5" fill="none" stroke="${haze}" stroke-width=".56" opacity=".48"/></pattern>
   <clipPath id="${id}disc">${disc('black')}</clipPath>
  </defs>
  <path d="M0 0H600V460H0Z" fill="${fill('sky')}"/>
  ${dark?list(65,()=>dot(Math.round(rand()*600),Math.round(rand()*195),(.45+rand()*.95).toFixed(1),glint,.68))+star(215,74,9,glint)+star(502,93,6,glint):''}
  ${i===4||i===6?list(i===6?2:5,k=>`<circle cx="${sx}" cy="${sy}" r="${sr+12+k*10}" stroke="${sun}" stroke-width="${i===4?1.5:2}" opacity="${.48-k*.065}" fill="none"/>`):''}
  <g class="solar">${disc(fill('sun'))}
  <g clip-path="${fill('disc')}">
    ${p(`M0 ${sy}h600v140H0Z`,fill('cut'))}

  </g></g>
  ${p('M-12 134Q121 121 309 140L-12 141Z M419 115Q550 100 612 103V115Z M396 125Q454 120 517 124Z M275 167Q340 165 383 168Z',haze,dark?.28:.68)}
  ${!night&&i!==5?bird(212,84,.9,-9)+bird(239,111,.57,9)+bird(249,57,.56,8):''}
  ${i===6?bird(286,86,.48,12)+bird(323,102,.52,-5)+bird(374,79,.79,-10):''}
  ${i===5?p('M130 99 C235 102 234 41 284 48 C327 54 278 100 258 72 C287 94 314 52 280 51 C238 51 232 104 130 99Z M198 111C282 111 314 39 378 65 C316 44 284 118 198 111Z M301 90Q335 62 378 77Q341 66 301 90Z',dark?glint:ridge,.75):''}
  ${p('M-5 155Q67 156 141 185C196 208 219 183 265 195S356 226 421 200Q542 151 612 161V279H-5Z',far)}
  ${p('M0 167C98 155 161 209 262 223Q293 228 358 224Q322 255 205 255H-5Z',hill)}
  ${p('M600 175 C518 154 456 204 400 218Q356 228 311 227L272 240H609Z',hill)}
  ${p('M0 230H600V460H0Z',fill('sea'))}
  <g class="ripples">${list(28,k=>{const y=231+k*3.3,w=(8+rand()*49)*(1+k*.03),x=sx+(rand()-.5)*(49+k*2);return p(`M${Math.round(x-w/2)} ${y.toFixed(1)}l${Math.round(w*.45)} -1 ${Math.round(w*.55)} 1 -${Math.round(w*.4)} 1.7Z`,k%4===0?flame:'#fff9da',.86)})}
  </g>
  ${p('M604 180 C518 187 472 212 415 228Q390 235 362 236L610 239Z',grove)}
  ${p('M-10 159C89 187 100 205 170 218C227 229 258 240 318 246Q178 255 -10 252Z',grove)}
  ${p('M-8 224 Q124 228 240 261Q200 271 -8 277Z',ridge)}
  ${cypress(469,253,44,ridge)}${cypress(481,251,60,ridge)}${cypress(494,249,32,ridge)}
  ${p('M610 201C531 213 531 247 456 252 C427 254 411 258 385 265Q510 268 610 262Z',ridge)}
  ${i===2?boat(367,273,.86)+boat(316,256,.41):''}
  ${p('M610 229C521 241 499 275 421 281 Q335 288 309 289 Q389 294 607 298Z',hill)}
  ${p('M-11 236Q113 229 222 293 Q240 306 352 323Q150 337 -10 362Z',hill)}
  ${p('M610 263C536 258 521 284 443 306C374 326 322 334 240 356L102 460H610Z',grove)}
  ${p('M-10 272Q72 262 182 335 Q250 378 423 377 Q316 452 -10 464Z',ridge)}
  ${p('M611 291 Q537 297 467 336 C387 381 296 377 212 378 Q123 373 -10 315V470H611Z',near)}
  ${list(13,k=>p(`M${275-k*7} ${394+k*5} C455 ${401+k*6} 490 ${324+k*6} 608 ${323+k*4} C490 ${328+k*6} 455 ${403+k*6} ${275-k*7} ${394+k*5}Z`,water,.32))}
  ${p('M-10 332 C108 362 187 449 346 442 Q481 430 610 378 V470 H-10Z',twig)}
  ${branch}
  ${i===3?fruit(107,189,21)+fruit(138,242,26)+fruit(90,276,19)+fruit(201,336,28):''}
  <path d="M0 0H600V460H0Z" fill="${fill('fleck')}"/><path d="M0 0H600V460H0Z" fill="${fill('dust')}"/>
 </svg>`
}
if(typeof module!=='undefined')module.exports={gardenArt}
