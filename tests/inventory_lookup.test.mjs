import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inventoryLookup} from '../js/inventory_lookup.js';
const rows=['NB3610L','NB3610','NB3611','RS3610'].map((code,i)=>({id:code,data:{code,warehouse:'k38',color:'250920',spec:'300x600',stock:i}}));
const catalog=async()=>({version:'2026-12-25T00:00:00Z',items:rows.slice(0,3).map(x=>({...x.data,stock:999})),count:3});
const make=()=>inventoryLookup(catalog,async()=>rows.slice(-1),async codes=>rows.filter(x=>codes.includes(x.data.code)),()=>assert.fail('full scan'));
test('partial digits, suffix, exact first, case-insensitive, new code and live stock',async()=>{
 const find=make();
 assert.deepEqual((await find('3610')).map(r=>r.id),['NB3610','NB3610L','RS3610']);
 const first=(await find(' nb3610 '))[0];
 assert.equal(first.id,'NB3610');assert.equal(first.data.stock,1);
 assert.equal((await find('610l')).length,1);
 assert.equal((await find('3612')).length,0);
});
test('spec, color and warehouse search match the public page',async()=>{
 const find=make();
 for(const q of ['300×600','300*600','250920','K38'])assert.equal((await find(q)).length,4);
});
test('missing catalog fallback and hidden stock exclusion',async()=>{
 const find=inventoryLookup(async()=>null,null,null,async()=>[...rows,{data:{hidden:true,code:'NB3610'}}]);
 assert.equal((await find('3610')).length,3);
});
test('stale codes never return stale balances',async()=>{
 const find=inventoryLookup(catalog,async()=>[],async()=>[],null);
 assert.deepEqual(await find('3610'),[]);
});
