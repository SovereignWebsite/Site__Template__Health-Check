import test from 'node:test';
import assert from 'node:assert/strict';
import { destination, destinations, entryName, visitPages } from '../site/js/visit-pages.mjs';
import { readFileSync, mkdtempSync, cpSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { writeVisitPages } from '../tools/visit-pages.mjs';

test('The same five destinations work on refresh with disjoint Google and example documents', t => {
  const temp = mkdtempSync(join(tmpdir(),'hc-pages-'));
  t.after(() => rmSync(temp,{force:true,recursive:true}));
  for (const src of ['google','visit']) cpSync(new URL('../site/'+src,import.meta.url),join(temp,src),{recursive:true});
  writeVisitPages(temp);
  for (const live of [true,false]) for (const i of destinations.keys()) {
    const dir = entryName(i,live);
    const page = readFileSync(join(temp,dir,'index.html'),'utf8');
    assert.equal(destination('/any-prefix/'+dir+'/',live),i);
    assert.equal(destination('/'+dir+'/',!live),-1);
    assert.ok(page.includes('data-visit-pages="ready"'));
    assert.ok(page.includes('data-mode="'+(live?'google':'rehearsal')+'"'));
    assert.ok(page.includes('health-check.template.sovereignweb.site/'+dir+'/"'));
    assert.equal(page.includes('accounts.google.com'), live);
    assert.equal(page.match(/id="session"/g).length,1);
    assert.ok(page.indexOf('id="session"') < page.indexOf('</header>'));
  }
});

test('Example navigation keeps only the allowlisted profile, reuses the page and restores Back', () => {
  const doc = {documentElement:{dataset:{visitPages:'ready'}},location:new URL('https://test.invalid/current/visit/?example=sam&untrusted=foo#private')};
  doc.location.hash = '';
  const events=[], moves=[];
  let back;
  const visit = url => { doc.location = new URL(url,doc.location); };
  doc.defaultView = {history:{
    replaceState:(_a,_b,url)=>{events.push('replace');visit(url);},
    pushState:(_a,_b,url)=>{events.push('push');visit(url);}
  },addEventListener:(_,fn)=>{back=fn;},removeEventListener:()=>{}};
  const pages=visitPages(doc,false,n=>moves.push(n));
  pages.show(0,'Digital Me');
  const home=doc.location.href;
  assert.equal(home,'https://test.invalid/current/example-digital-me/?example=sam');
  pages.show(2,'History');
  pages.show(2,'History');
  assert.equal(doc.location.href,'https://test.invalid/current/example-history/?example=sam');
  visit(home);
  back();
  assert.deepEqual(events,['replace','push']);
  assert.deepEqual(moves,[0]);
  visit('../history/');
  back();
  assert.deepEqual(moves,[0]);
});
