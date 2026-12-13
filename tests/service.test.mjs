import { test } from 'node:test';
import assert from 'node:assert/strict';
import { balance, charge, money, readAccount, tariff } from '../site/js/meter.mjs';
import { GoogleStore } from '../site/js/store.mjs';
import { createRehearsal } from '../site/js/rehearsal.mjs';
import { questions } from './helpers.mjs';

test('credit counts one charge per view per tab and allows debt', () => {
  const account = readAccount({getItem:()=>null}), seen = new Set();
  assert.equal(money(balance(account)), '£5.00');
  for (let i=0; i<50; i++) {
    assert.equal(charge(account,seen,'section-'+i,'section'),10);
    assert.equal(charge(account,seen,'section-'+i,'section'),0);
  }
  assert.equal(balance(account),0);
  // Every page costs 10p, whatever its kind (Dinis, 13 Dec 2026), the home page included.
  assert.equal(tariff.page, 10);
  assert.equal(charge(account,seen,'home','page'),10);
  assert.equal(charge(account,seen,'history','history'),10);
  assert.equal(money(balance(account)),'−£0.20');
  account.added += tariff.topup;
  assert.equal(balance(account),480);
  assert.throws(()=>readAccount({getItem:()=>'{"spent":-5,"added":0}'}));
});

test('sign-in asks who you are only, never silently, and Drive comes at the first Drive action',async () => {
  const sim=createRehearsal(), prompts=[], requests=[];
  const env={gis:{initTokenClient(options){
    prompts.push({prompt:options.prompt, scope:options.scope});
    return sim.driveEnv.gis.initTokenClient(options);
  }},fetch(url,init){ requests.push(url); return sim.driveEnv.fetch(url,init); }};
  const store=new GoogleStore({clientId:sim.driveClientId},{questions,env});
  assert.equal(store.startVisit,undefined);
  await store.signIn();
  assert.equal(store.driveGranted,false);
  assert.equal(requests.length,1);
  assert.ok(requests[0].endsWith('/userinfo'));
  await store.grantDrive({create:false});
  assert.equal(store.driveGranted,true);
  assert.deepEqual(prompts.map(p=>p.prompt),[undefined,undefined]);
  assert.doesNotMatch(prompts[0].scope,/drive/);
  assert.match(prompts[1].scope,/drive\.appdata/);
});

test('formatting targets the actual data tab, preserves cell values and fails independently',async () => {
  const sim=createRehearsal(), writes=[];
  let fail=false;
  const endpoint='https://sheets.googleapis.com/v4/spreadsheets/rehearsalSheet';
  const env={...sim.driveEnv,fetch(url,init){
    if (url.startsWith(endpoint+'?fields=')) return Response.json({sheets:[
      {properties:{sheetId:0,title:'other'}}, {properties:{sheetId:37,title:'data'}}]});
    if (url===endpoint+':batchUpdate') {
      assert.equal(init.method,'POST');
      writes.push(JSON.parse(init.body).requests);
      return Response.json({}, {status:fail?403:200});
    }
    return sim.driveEnv.fetch(url,init);
  }};
  const store=new GoogleStore({clientId:sim.driveClientId},{questions,env});
  await store.signIn();
  await store.grantDrive({create:false});
  await store.ensureSpreadsheet();
  const before = await store.inspectStorage();
  await store.formatSheet();
  assert.equal(writes.length,1);
  const ops=writes[0];
  assert.ok(!JSON.stringify(ops).includes('userEnteredValue'));
  assert.equal(ops.at(-1).updateCells.rows[0].values.length,22);
  assert.equal(ops[0].updateSheetProperties.properties.gridProperties.frozenRowCount,1);
  for (const op of ops) {
    const request=Object.values(op)[0];
    assert.equal((request.range ?? request.start ?? request.properties).sheetId,37);
  }
  fail=true;
  await assert.rejects(store.formatSheet(), {status:403});
  assert.deepEqual(await store.inspectStorage(),before);
});
