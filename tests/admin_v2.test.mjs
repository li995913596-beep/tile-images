import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {truck,truckPaste,countLine,addLine,returnLine,returnPatch,remaining} from '../js/stock_v2.js';
import {prepare,writeBatchState} from '../js/stock_batch.js';
const reservedList=[{customer:'甲',qty:4,at:'yesterday'},{customer:'乙',quantity:1}];
const d={code:'NB1',warehouse:'k38',color:'B1',spec:'600x600',stock:8,reservedList,packaging:'红箱'};
const id='NB1_B1_k38',sale={id:'out1',data:{code:'NB1',warehouse:'k38',spec:'600x600',color:'B1',type:'出库',customer:'甲',qty:4}};
const rows=truckPaste('编号\t规格\t色号\t箱数\r\nNB1\t600×600\tB1\t3.5\r\nNB1\t600*600\tB2\t2');
const batch=()=>prepare(truck(rows,'K38').map(r=>addLine(r,r.id===id?d:null)),'car');
test('truck adds to free only, preserves holds and metadata, creates separate color',()=>{
 const plan=batch();
 assert.deepEqual(plan.result.get(id),{...d,stock:11.5});
 assert.deepEqual(plan.result.get('NB1_B2_k38').reservedList,[]);
 assert.equal(plan.logs[0].after.total,16.5);
 assert.equal(plan.logs.length,2);
});
test('truck blocks duplicate, invalid rows, missing warehouse and spec conflicts',()=>{
 assert.throws(()=>truck([rows[0],rows[0]],'k38'));
 assert.throws(()=>truck(rows,''));
 assert.throws(()=>truckPaste('NB1\t600x600\t5'));
 assert.throws(()=>truck([{...rows[0],qty:-1}],'1'));
 assert.throws(()=>addLine(truck(rows,'k38')[0],{...d,spec:'300x600'}));
});
test('stale stock or replayed token aborts whole truck before first write',async()=>{
 for(const replay of [true,false]){
  let wrote=false;
  const tx={read:async(t,k)=>t==='logs'?(replay?{}:null):k===id?{...d,reservedList:[]}:null,put:()=>wrote=true};
  await assert.rejects(writeBatchState(tx,batch(),null,0),/变化|重复提交/);
  assert.equal(wrote,false);
 }
});
test('count subtracts held once and blocks invalid totals',()=>{
 const a=prepare([countLine(id,d,7,'清点')],'count');
 assert.deepEqual(a.result.get(id),{...d,stock:2});
 assert.throws(()=>countLine(id,d,4,'清点'));
 assert.throws(()=>countLine(id,d,15,' '));
});
test('return verifies original sale and retains holds at receiving warehouse',()=>{
 const p=prepare([returnLine(sale,d,'k38',2)],'ret');
 assert.deepEqual(p.result.get(id),{...d,stock:10});
 const live={...sale.data,...returnPatch(sale.data,sale,p.logs)};
 assert.equal(remaining(live),2);
 assert.throws(()=>returnPatch(live,sale,p.logs));
 assert.throws(()=>returnLine({...sale,data:live},d,'k38',3));
 assert.throws(()=>returnLine({...sale,data:{...live,undone:true}},d,'k38',1));
 const single=returnLine(sale,null,'k39',1);
 assert.equal(single.id,'NB1_B1_k39');
 assert.deepEqual(single.apply(null).next.reservedList,[]);
});
test('only production data modules in admin, no demo or form for document number',()=>{
 const html=readFileSync(new URL('../admin.html',import.meta.url),'utf8');
 assert.doesNotMatch(html,/单据编号|到货单号|noble\.offline|noble-v2|seed\(/);
 assert.equal((html.match(/id="tab_receive"/g)||[]).length,1);
 assert.ok(html.includes('admin_v2.css'));
});
