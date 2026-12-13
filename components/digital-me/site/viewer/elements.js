// Tiny vocabulary for this viewer's own templates. Answers arrive as validated
// primitives or catalogue labels. Only inert elements can be built. No browser
// HTML parser, resource attributes, event attributes, dynamic styles or URLs.
const names = new Set(('div span section aside h1 h2 h3 p b strong label small nav i select option button dialog input table thead tbody th tr td svg ellipse path circle').split(' '))
const attributes = new Set(('id class type title role hidden selected disabled value step min max width height viewBox fill stroke stroke-width stroke-linecap stroke-linejoin cx cy rx ry r d transform').split(' '))
export function paint(element, template){
  const fragment = document.createDocumentFragment()
  const stack=[fragment]
  for(const token of template.match(/<[^>]*>|[^<]+/g) || []){
    const parent=stack.at(-1)
    if(!token.startsWith('<')){
      parent.append(document.createTextNode(token))
      continue
    }
    if(token.startsWith('</')){
      if(stack.length===1||parent.localName!==token.slice(2,-1))throw Error('Unbalanced view template')
      stack.pop()
      continue
    }
    const tag=token.match(/^<([a-z0-9]+)/)?.[1]
    if(!names.has(tag))throw Error('Unexpected view element')
    const node=tag==='svg'||parent.localName==='svg'?
      document.createElementNS('http://www.w3.org/2000/svg',tag):document.createElement(tag)
    const parts=token.slice(1+tag.length,-1).replace(/\/$/,'').trim()
    const attr=/([A-Za-z-]+)(?:="([^"]*)")?\s*/y
    for(let pos=0;pos<parts.length;){
      const match=attr.exec(parts)
      if(!match)throw Error('Invalid view attribute')
      const [,key,value='']=match
      if(!attributes.has(key)&&!/^(aria|data)-[a-z-]+$/.test(key))throw Error('Unexpected view attribute')
      if((key==='fill'||key==='stroke')&&!['none','currentColor'].includes(value))throw Error('Unexpected paint')
      node.setAttribute(key,value)
      pos=attr.lastIndex
    }
    parent.append(node)
    if(tag!=='input'&&!token.endsWith('/>'))stack.push(node)
  }
  if(stack.length!==1)throw Error('Incomplete view template')
  element.replaceChildren(fragment)
}
