// Shared behavioural tokens. Section colours identify subjects, never severity.
export const themes={
  Midnight:['#080e1d','#101a2c','#eff4ff','#a6b5ce','#83efdb','#ffac89','#566fba',true],
  Carbon:['#11181b','#19242a','#f5faf5','#a7bbc1','#b1f4b3','#ffbd91','#508e81',true],
  Lilac:['#f0edfc','#faf9ff','#262044','#544e6e','#5b359e','#a13c2a','#a895f9',false],
  Lagoon:['#e6f3f4','#f6ffff','#082e38','#355964','#00645b','#a03516','#7ac1d5',false],
  Clay:['#f8f5ed','#fffef9','#30261e','#65584e','#026753','#a63c1d','#e7ac74',false]
}
const sectionColors={
 'Body map':['#ffac89','#a63c1d'],Sleep:['#b59cfb','#6234a0'],Activity:['#70e7d4','#036657'],
 'Food and drink':['#edd18a','#835300'], Habits:['#8cbafa','#25539b'],Wellbeing:['#ef9cd6','#952d70']
}
export function palette(theme) {
 const [background,panel,ink,soft,accent,warm,glow,dark]=themes[theme]
 return {background,panel,ink,soft,accent,warm,glow,dark}
}
export function colourSections(sections,colors){
 return sections.map(s=>({...s,color:sectionColors[s.name]?.[colors.dark?0:1]||colors.accent}))
}
