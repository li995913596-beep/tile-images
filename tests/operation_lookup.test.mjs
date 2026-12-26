import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inventoryLookup} from '../js/inventory_lookup.js';
import {pick,validatePlan} from '../js/stock_plan.js';
import {shift,issue,key} from '../js/stock_engine.js';
const d={code:'NB3610',warehouse:'k38',spec:'300x600',color:'250920',stock:8,reservedList:[{customer:'甲',qty:2}]};
const list=[d,{...d,warehouse:'k39'},{...d,code:'NB3610L'}].map(data=>({id:key(data),data}));
const search=inventoryLookup(async()=>null,null,null,async()=>list);
test('partial code returns all candidates without choosing a batch or authorizing a deduction',async()=>{
 const candidates=await search('3610');
 assert.equal(candidates.length,3);
 const item={...d,code:'3610',qty:2};
 assert.equal(pick(item,candidates),'');
 assert.equal(pick({...item,warehouse:''},candidates),'');
 assert.throws(()=>validatePlan({item,candidates,id:key(d),qty:2}));
 assert.equal(pick({...item,code:d.code},candidates),key(d));
 assert.equal(pick({...item,code:d.code,warehouse:''},candidates),'');
 assert.throws(()=>issue(d,{qty:2,index:0,customer:'乙',first:true},'test'));
});
test('transfer cannot consume held boxes or substitute a similar item',async()=>{
 const [a,b,c]=await search('3610');
 assert.throws(()=>shift(a.data,b.data,'k39',9));
 assert.throws(()=>shift(a.data,{...c.data,warehouse:'k39'},'k39',1));
 const [l,r]=shift(a.data,b.data,'k39',1);
 assert.deepEqual([l.stock,r.stock],[7,9]);
 assert.deepEqual(l.reservedList,a.data.reservedList);
 assert.deepEqual(r.reservedList,b.data.reservedList);
});
