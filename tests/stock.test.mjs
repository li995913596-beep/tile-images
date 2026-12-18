import test from 'node:test';
import assert from 'node:assert/strict';
import {issue,shift,changeHold,reverse,balances,key} from '../js/stock_engine.js';
import {prepare,writeBatchState} from '../js/stock_batch.js';
import {parsePlan,pick,validatePlan,planDeductions} from '../js/stock_plan.js';
import {workbookRows,importLine} from '../js/stock_excel.js';
import {audit} from '../js/stock_audit.js';
import {receipt,manifestKeys} from '../js/stock_receipts.js';

const tile={code:'S5638',spec:'600x600',color:'B6',warehouse:'1',stock:5,
  reservedList:[{customer:'甲',qty:8,at:'2026-01-01'},{customer:'乙',qty:10,at:'2026-02-01'}]};
const id=key(tile);
test('同一编号分行发货时客户留货不串行，不能重复扣已用尽的那笔',()=>{
  const next=planDeductions();
  const first=next(id,tile,{index:0,customer:'甲',qty:8,first:true},'a');
  assert.throws(()=>next(id,first.next,{index:0,customer:'乙',qty:1,first:true},'b'),/用完/);
  assert.throws(()=>next(id,first.next,{index:1,customer:'甲',qty:1,first:true},'b'),/客户/);
  const second=next(id,first.next,{index:1,customer:'乙',qty:12,first:true},'b');
  assert.equal(second.extra.fromReserve,10);
  assert.equal(second.extra.fromFree,2);
  assert.deepEqual(balances(second.next),{free:3,held:0,total:3});
});
test('计划出库默认仅可售，先可售和先留货的扣减数与预览一致',()=>{
  const run=opts=>planDeductions()(id,tile,{index:-1,customer:'甲',qty:6,...opts},'line');
  assert.throws(()=>run({}),/不足/);
  assert.equal(run({index:0,first:false}).extra.fromReserve,1);
  assert.equal(run({index:0,first:true}).extra.fromReserve,6);
});
test('中缅双语计划按原仓库与色号匹配',()=>{
  const p=parsePlan('客户:甲，已付款，公账\n1.ကုဒ်နိပတ်/编号：S5638\nအလျားအနံ/规格：600x600\nအရောင်ကုဒ်色号：B6\nအရေအတွက်/数量：5\nဂိုဒေါင်/仓库：1');
  assert.deepEqual([p.customer,p.pay,p.account,p.items[0].qty],['甲','已付款','公账',5]);
  assert.equal(pick(p.items[0],[{id,data:tile},{id:'other',data:{...tile,warehouse:'k39'}}]),id);
});
const fixture=()=>({inventory:{[id]:tile},logs:{},in_transit:{}});
async function commit(db,b,undo) {
  const staging=structuredClone(db);
  const tx={
    read:async(t,k)=>staging[t][k]??null,
    put:(t,k,d)=>{staging[t][k]=d;},
    patch:(t,k,d)=>Object.assign(staging[t][k],d),
    remove:(t,k)=>delete staging[t][k]
  };
  await writeBatchState(tx,b,undo,1);
  return staging;
}
const line={id,expected:tile,type:'出库',qty:5,delta:-5,apply:(d,t)=>issue(d,{qty:5},t)};
test('括号仓、精确编号、客户付款字段分离',()=>{
  const p=parsePlan('客户：乙，已付款，公账\n编号：S5638\n规格：600×600\n色号：B6（1号仓）\n数量：5箱');
  assert.equal(p.customer,'乙');
  const it=p.items[0];
  const candidates=[{id:'other',data:{...tile,stock:40,warehouse:'k38'}},{id:'suffix',data:{...tile,stock:60,code:'S5638F'}},{id,data:tile}];
  assert.equal(pick(it,candidates),id);
  assert.equal(pick(it,candidates.slice(0,2)),'');
  assert.equal(pick({...it,warehouse:''},candidates),'');
  assert.throws(()=>validatePlan({id:'suffix',item:it,candidates,qty:5}));
  assert.throws(()=>validatePlan({id,item:it,candidates,qty:4}));
  assert.equal(pick({...it,color:'B3'},candidates),'');
});
test('不允许按顺序跨客户扣留货或自动截断数量',()=>{
  assert.throws(()=>issue(tile,{qty:6,index:0,customer:'乙'},'a'));
  assert.throws(()=>issue(tile,{qty:16,index:1,customer:'乙'},'a'));
  assert.throws(()=>issue(tile,{qty:6},'a'));
  assert.throws(()=>issue(tile,{qty:0},'a'));
});
test('优先留货及混合出库，撤销恢复客户、数量、时间',()=>{
  for(const first of [true,false]) for(let n=1;n<=15;n++){
    const {next,extra}=issue(tile,{qty:n,index:1,customer:'乙',first},'t');
    assert.equal(next.reservedList[0].qty,8);
    assert.equal(balances(next).total,23-n);
    const restored=reverse(next,{type:'出库',qty:n,...extra},'undo').next;
    assert.deepEqual(balances(restored),balances(tile));
    assert.deepEqual(restored.reservedList.map(({rid,...r})=>r),tile.reservedList);
  }
  assert.throws(()=>reverse(tile,{type:'出库',qty:5,source:'留货出库'},'t'));
});
test('同名客户两笔留货只扣指定记录，修改和取消保持总量',()=>{
  const a=changeHold(tile,-1,{qty:3,customer:'乙'},'t').next;
  assert.equal(balances(a).total,23);
  const b=issue(a,{qty:2,index:2,customer:'乙',first:true},'s').next;
  assert.equal(b.reservedList[1].qty,10);
  const c=changeHold(b,2,{qty:2,customer:'乙'},'x').next;
  assert.equal(balances(c).total,21);
  assert.equal(balances(changeHold(c,2,null,'c').next).total,21);
});
test('调拨新仓、已有仓、部分箱数和非法数量',()=>{
  for(const dest of [null,{...tile,warehouse:'k38'}]){
    for(let i=1;i<=50;i++){
      const [a,b]=shift(tile,dest,'k38',i/10);
      assert.equal(balances(a).total+balances(b).total,23+(dest?23:0));
      assert.equal(balances(b).held,dest?18:0);
      assert.deepEqual(a.reservedList,tile.reservedList);
    }
  }
  for(const q of [0,-1,6,NaN,Infinity,'',1.00001]) assert.throws(()=>shift(tile,null,'k38',q));
  assert.throws(()=>shift(tile,null,'1号仓',2));
});
test('多表导入跳过汇总表，保留留货，拒绝空数和重复行',()=>{
  const utils={sheet_to_json:s=>s};
  const r={编号:'S5638',色号:'B6',仓库:'1',数量:3};
  const wb={SheetNames:['1','k38','全部排序'],Sheets:{'1':[r],k38:[{...r,仓库:'k38'}],全部排序:[r]}};
  const rows=workbookRows(wb,utils,'add');
  assert.equal(rows.length,2);
  for(const mode of ['add','count']){
    const next=prepare([importLine(rows[0],tile,mode)],'i').result.get(id);
    assert.equal(next.stock,mode==='add'?8:3);
    assert.deepEqual(next.reservedList,tile.reservedList);
  }
  wb.Sheets.k38=[r];assert.throws(()=>workbookRows(wb,utils,'count'));
  wb.Sheets.k38=[{...r,数量:''}];assert.throws(()=>workbookRows(wb,utils,'count'));
});
test('过期预览、重复提交与同批超卖被拦截',async()=>{
  const b=prepare([line],'p');
  const db=await commit(fixture(),b);
  assert.equal(db.inventory[id].stock,0);
  await assert.rejects(commit(db,b),/重复/);
  await assert.rejects(commit(db,prepare([line],'q')),/已变化/);
  assert.throws(()=>prepare([line,line],'p'),/不足/);
  assert.equal(Object.keys(db.logs).length,1);
});
test('同柜两托各500箱分别计入，原子写回在途，重复和过期均拒绝',async()=>{
  const item={containerNo:'A1',status:'在途',code:tile.code,color:'B6',qty:500};
  const data={...tile,qty:500};
  const keys=manifestKeys([item,item]);
  assert.notEqual(keys[0],keys[1]);assert.deepEqual(keys,manifestKeys([item,item]));
  const lines=['x','y'].map(k=>receipt({id:k,item},data,'1',tile));
  const db=fixture();db.in_transit={x:item,y:item};
  const b=prepare(lines,'cargo');
  const next=await commit(db,b);
  assert.equal(next.inventory[id].stock,1005);
  assert.equal(next.logs['receipt-y'].before.free,505);
  assert.equal(next.in_transit.y.status,'已入库');
  await assert.rejects(commit({...db,logs:next.logs},prepare(lines,'reimport')),/重复/);
  assert.throws(()=>prepare([lines[0],lines[0]],'z'));
  await assert.rejects(commit({...db,in_transit:next.in_transit},prepare(lines,'retry')),/在途/);
  assert.throws(()=>receipt({id:'a',item},{...data,dmgBox:501},'1',tile));
  assert.equal(receipt({id:'a',item},{...data,dmgPc:1,ppb:4},'1',tile).qty,499.75);
});
test('旧账留货出库、修改、撤销和按仓异常',()=>{
  const l=(type,qty,extra={})=>({data:{code:'A',warehouse:'1',type,qty,...extra}});
  const logs=[l('入库',100),l('留货',30),l('出库',10,{fromReserve:10,fromFree:0})];
  const inv=(stock,qty)=>[{id:'A__1',data:{code:'A',warehouse:'1',stock,reservedList:[{qty}]}}];
  assert.deepEqual(audit(inv(70,20),logs),[]);
  assert.deepEqual(audit(inv(80,20),[...logs.slice(0,2),l('修改留货',20,{oldQty:30})]),[]);
  assert.deepEqual(audit(inv(100,0),[logs[0],l('出库',10,{undone:true}),l('撤销',10)]),[]);
  assert.ok(audit(inv(69,20),logs).length);
});
test('出库撤销原子标记，不能二次撤销',async()=>{
  const db=await commit(fixture(),prepare([line],'p'));
  const undo={id:'p-0',data:db.logs['p-0']};
  const reversal={...line,expected:db.inventory[id],type:'撤销',delta:5,apply:d=>reverse(d,undo.data,'u')};
  const back=await commit(db,prepare([reversal],'u'),undo);
  assert.equal(back.inventory[id].stock,5);
  assert.equal(back.logs['p-0'].undone,true);
  await assert.rejects(commit(back,prepare([reversal],'u2'),undo));
});

test('原系统生成的中缅双语明细、千位分隔和矛盾仓号',()=>{
  const p=parsePlan('客户:乙，已付款，公账\n1.ကုဒ်နိပတ်/编号：S5638\nအလျားအနံ/规格：600x600\nအရောင်ကုဒ်色号：B6\nအရေအတွက်/数量：1,000\nဂိုဒေါင်/仓库：1');
  assert.equal(p.items[0].qty,1000);
  assert.equal(pick(p.items[0],[{id,data:tile}]),id);
  const conflict=parsePlan('编号：S5638\n色号：B6（1号仓）\n仓库：k38\n数量：20');
  assert.equal(pick(conflict.items[0],[{id,data:tile}]),'');
  assert.throws(()=>parsePlan('编号：S5638\n数量：-5'));
});
test('旧单来源不明、撤销后留货已修改以及高精度数量',()=>{
  assert.throws(()=>reverse(tile,{type:'出库',qty:4},'z'));
  const a=issue(tile,{qty:3,index:1,first:true,customer:'乙'},'z');
  a.next.reservedList[1].customer='丙';
  assert.throws(()=>reverse(a.next,{type:'出库',qty:3,...a.extra},'z'));
  assert.equal(issue(tile,{qty:0.3333},'f').next.stock,4.6667);
});
test('任一仓在预览后变化，调拨整体失败',async()=>{
  const dest={...tile,stock:9,warehouse:'k38'}, to=key(dest);
  const [left,right]=shift(tile,dest,'k38',5);
  const b=prepare([{id,expected:tile,qty:5,type:'调出',delta:-5,apply:()=>({next:left})},
    {id:to,expected:dest,qty:5,type:'调入',delta:5,apply:()=>({next:right})}],'move');
  const db=fixture();db.inventory[to]={...dest,stock:7};
  await assert.rejects(commit(db,b),/变化/);
  assert.equal(db.inventory[id].stock,5);
  assert.equal(db.inventory[to].stock,7);
  db.inventory[to]=dest;
  const moved=await commit(db,b);
  assert.equal(moved.inventory[to].stock,14);
  assert.equal(moved.inventory[id].stock,0);
  assert.equal(Object.keys(moved.logs).length,2);
});
test('防止将导出的库存快照重新累加',()=>{
  const wb={SheetNames:['1'],Sheets:{'1':[{编号:'样品',仓库:'1',数量:5,留货:6}]}};
  assert.throws(()=>workbookRows(wb,{sheet_to_json:r=>r},'add'),/库存快照/);
  assert.equal(workbookRows(wb,{sheet_to_json:r=>r},'count')[0].qty,5);
});
