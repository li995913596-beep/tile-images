import {searchStock} from './admin_lookup.js?v=safe29';
import {check,balances,quantity,describe,label,round,wh,key,issue,shift,changeHold,reverse} from './stock_engine.js?v=safe29';
import {at,val,read,guard,submit,displayed} from './stock_store.js?v=safe29';

const run=fn=>(...args)=>guard(()=>fn(...args));
const opt=id=>val(id)?quantity(val(id)):null;
const refresh=area=>{
  alert('已完成，库存和日志已同时保存');
  if(area==='out' && val('out_search')) window.searchOut();
  if(area==='in' && val('in_search')) window.searchIn();
  if(area==='re') {
    if(val('re_search')) window.searchReserve();
    window.loadReserve?.();
  }
};
window.addNewStock=run(async()=>{
  const data={code:val('new_code'),color:val('new_color'),warehouse:wh(val('new_warehouse')),
    spec:val('new_spec'),piecesPerBox:opt('new_piecesPerBox'),boxWeight:opt('new_boxWeight'),
    packaging:val('new_packaging'),reservedList:[],stock:quantity(val('new_qty'),true)};
  const id=key(data);
  check(!(await read(id)),'库存已存在，请搜索后追加，不能覆盖原留货');
  if(await submit([{type:'入库',id,expected:null,qty:data.stock,delta:data.stock,
      source:'新增',apply:()=>({next:data})}])) {
    at('new_qty').value='';
    refresh('in');
  }
});
window.inStock=run(async id=>{
  const expected=displayed('in',id), qty=quantity(val('in_qty_'+id));
  if(await submit([{id,expected,type:'入库',qty,delta:qty,
    apply:d=>({next:{...d,stock:round(balances(d).free+qty)}})}])) refresh('in');
});
window.saveEdit=run(async id=>{
  const d=displayed('in',id);
  const next={...d,code:val('edit_code_'+id),color:val('edit_color_'+id),warehouse:wh(val('edit_wh_'+id)),
    spec:val('edit_spec_'+id),piecesPerBox:opt('edit_ppb_'+id),
    boxWeight:at('edit_bw_'+id)?opt('edit_bw_'+id):d.boxWeight??null,
    packaging:at('edit_pack_'+id)?val('edit_pack_'+id):d.packaging??null};
  const dest=key(next), qty=balances(d).total;
  const lines=dest===id ? [{id,expected:d,qty,type:'修改',delta:0,apply:()=>({next})}] :
    [{id,expected:d,qty,type:'改号转出',delta:-qty,apply:()=>({next:null})},
     {id:dest,expected:null,qty,type:'改号转入',delta:qty,apply:()=>({next})}];
  if(dest!==id) check(!(await read(dest)),'目标记录已存在，请用调拨；不会覆盖');
  if(await submit(lines,{title:'修改库存信息（整条记录含留货）'})) refresh('in');
});
window.outStock=run(async id=>{
  const expected=displayed('out',id);
  const n=quantity(val('out_q_'+id));
  const qty=val('out_unit_'+id)==='片'?quantity(round(n/quantity(expected.piecesPerBox))):n;
  const customer=val('out_c_'+id);
  if(await submit([{id,expected,type:'出库',qty,delta:-qty,source:'可售出库',customer,
    apply:(d,t)=>issue(d,{qty},t)}])) refresh('out');
});
window.shipReserve=run(async (id,index)=>{
  const expected=displayed('out',id), r=expected.reservedList[index];
  const qty=quantity(val('ship_q_'+id+'_'+index));
  const customer=val('ship_c_'+id+'_'+index)||r.customer||'';
  const title=customer===r.customer?'从所选留货出库':'注意：实际出库客户与留货客户不同，请核对';
  if(await submit([{id,expected,type:'出库',source:'留货出库',qty,delta:-qty,customer,
    apply:(d,t)=>issue(d,{index,qty,first:true,direct:true},t)}],{title})) refresh('out');
});
window.reserveStock=run(async id=>{
  const expected=displayed('reserve',id), qty=quantity(val('re_q_'+id)),customer=val('re_c_'+id);
  check(customer,'请填写留货客户');
  const r={customer,qty,at:new Date().toISOString()};
  if(await submit([{id,expected,type:'留货',qty,customer,delta:0,
    apply:(d,t)=>changeHold(d,-1,r,t)}])) refresh('re');
});
window.deleteReserve=run(async (id,index)=>{
  const expected=displayed('held',id), r=expected.reservedList[index];
  if(await submit([{id,expected,type:'取消留货',qty:r.qty,customer:r.customer||'',delta:0,
    apply:(d,t)=>changeHold(d,index,null,t)}])) refresh('re');
});
window.undoLogEntry=run(async logId=>{
  const data=await read(logId,'logs');
  check(data,'找不到原日志');
  const id=data.inventoryId || key(data);
  check(id===key(data),'原库存标识不符');
  const expected=await read(id), qty=quantity(data.qty);
  const delta=data.type==='入库'?-qty:data.type==='出库'?qty:0;
  if(await submit([{id,expected,type:'撤销',source:'撤销'+data.type,qty,delta,customer:data.customer||'',
    apply:(d,t)=>({...reverse(d,data,t),extra:{originalLog:logId}})}],
    {title:'撤销'+data.type+' · '+(data.returned?'还原留货给 '+data.returned.customer:'核对库存'),
     undo:{id:logId,data}})) {
    alert('撤销成功');
    window.reloadLogsPaged();
  }
});

const options=new Map();
let moveVersion=0;
function resetMove(){
 moveVersion++;options.clear();
 at('moveFrom').replaceChildren(new Option('请选择来源库存',''));
 at('moveQty').value='';at('moveTo').value='';
}
at('moveCode').oninput=resetMove;
at('moveCode').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)at('moveSearch').click()};
at('moveFrom').onchange=()=>{at('moveQty').value='';at('moveTo').value=''};
at('moveSearch').onclick=run(async()=>{
  resetMove();
  const code=val('moveCode'),ticket=moveVersion;
  check(code,'请输入编号、色号或规格');
  const rows=await searchStock(code);
  if(ticket!==moveVersion||val('moveCode')!==code)return;
  for(const {id,data:d} of rows){
    if(d.stock>0&&!d.hidden){
      options.set(id,d);
      at('moveFrom').add(new Option(label(d)+' · '+(d.spec||'')+' · '+describe(d),id));
    }
  }
  if(!options.size)alert('无可调拨的可售库存');
});
at('moveSubmit').onclick=run(async()=>{
  const ticket=moveVersion,id=val('moveFrom'), d=options.get(id), target=val('moveTo'), qty=quantity(val('moveQty'));
  check(d && target,'请重新选择来源和目标仓');
  const to=key({...d,warehouse:target}), dest=await read(to);
  check(ticket===moveVersion&&id===val('moveFrom')&&target===val('moveTo')&&qty===quantity(val('moveQty')),'调拨选择已更改，请重新核对');
  const [left,right]=shift(d,dest,target,qty);
  const source=wh(d.warehouse)+' → '+target;
  if(await submit([
    {id,expected:d,type:'调出',source,qty,delta:-qty,apply:()=>({next:left})},
    {id:to,expected:dest,type:'调入',source,qty,delta:qty,apply:()=>({next:right})}
  ],{title:'确认调拨 · 两仓合计不变'})){
    resetMove();
    alert('两仓调拨成功');
  }
});
