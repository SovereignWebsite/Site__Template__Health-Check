import {build} from 'esbuild'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {createHash} from 'node:crypto'

mkdirSync('dist',{recursive:true})
mkdirSync('site/assets',{recursive:true})
const module = async(entry,format)=> (await build({entryPoints:[entry],write:false,minify:true,bundle:true,format,target:'es2022',legalComments:'inline',loader:{'.css':'text'}})).outputFiles[0].text
const script=await module('site/demo.js','iife')
const engine=await module('site/viewer/index.js','esm')
const fonts=['@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2','@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2']
const credits=['three','@fontsource-variable/manrope','@fontsource/ibm-plex-mono'].map(pkg=>pkg+'\n'+readFileSync('node_modules/'+pkg+'/LICENSE','utf8')).join('\n\n')
const css=fonts.map((font,i)=>'@font-face{font-family:"'+(i?'DM Mono':'DM Sans Local')+'";src:url(data:font/woff2;base64,'+readFileSync('node_modules/'+font).toString('base64')+');font-weight:'+(i?'400':'200 800')+';font-display:swap}').join('\n')
const hash=createHash('sha256').update(script).digest('base64')
const page='https://sovereignwebsite.github.io/Site__Tool__Digital-Me/'
const title='Digital Me | Explore your visits'
const description='Rotate a 3D figure, explore questions in space and compare fictional self-reports over eight visits. This demonstration runs entirely on your device.'
const template=`<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${hash}'; style-src 'self' 'unsafe-inline'; font-src data:; img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'">
<meta name="referrer" content="no-referrer">
<title>${title}</title>
<meta name="description" content="${description}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Digital Me">
<meta property="og:locale" content="en_GB">
<meta property="og:url" content="${page}">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:image" content="${page}assets/preview.jpg">
<meta property="og:image:type" content="image/jpeg">
<meta property="og:image:alt" content="Digital Me showing a fictional visit on a three-dimensional figure">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${title}">
<meta name="twitter:description" content="${description}">
<meta name="twitter:image" content="${page}assets/preview.jpg">
<link rel="icon" href="data:,">
<style>
${css}
html,body{background:#080e1d;margin:0;color:#eff4ff}main{display:block}
</style>
</head>
<body>
<main id="digital-me"></main>
<noscript>Turn on JavaScript to explore the fictional visits on this device. The viewer has a text mode and a two-dimensional history.</noscript>
<script>${script}</script>
<!-- Third-party notices
${credits.replaceAll('--','- -')}
-->
</body>
</html>\n`
writeFileSync('site/assets/NOTICE.txt',credits)
writeFileSync('site/index.html',template)
writeFileSync('dist/digital-me.js',engine)
writeFileSync('dist/NOTICE.txt',credits)
console.log('Component bytes',Buffer.byteLength(engine),'standalone HTML bytes',Buffer.byteLength(template))
// Strip trailing whitespace from bundled GLSL source lines in the checked-in script.
const classic=await module('site/viewer/classic.js','iife')
writeFileSync('dist/digital-me-viewer.js',classic.replace(/[ \t]+$/gm,''))
