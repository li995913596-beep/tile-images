import {balances,check,quantity,key,wh,round,fingerprint} from './stock_engine.js?v=safe29';
const norm=v=>String(v??'').trim().toUpperCase();
const size=v=>norm(v).replace(/\s+/g,'').replace(/[×＊*]/g,'X');
const safe=v=>v&&!/['"<>&/\\\u0000-\u001f]/.test(v);
export function truck(rows,warehouse){
 const w=wh(warehouse),used=new Set();
 check(safe(w),'请选收货仓库');
 check(rows.length&&rows.length<=200,'每车请填写 1 至 200 行');
 return rows.map((row,i)=>{
  const code=norm(row.code),color=norm(row.color),spec=size(row.spec).toLowerCase();
  check(safe(code)&&safe(color)&&/^\d+x\d+$/.test(spec),'第 '+(i+1)+' 行请核对编号、规格和色号');
  const data={code,spec,color,warehouse:w},id=key(data);
  check(!used.has(id),'同仓同编号同色号重复，请合并箱数后再提交 '+code+' '+color);
  used.add(id);
  return {data,qty:quantity(row.qty),id};
 });
}
export function truckPaste(text){
 const rows=text.split(/\r?\n/).filter(s=>s.trim()).map(s=>s.split('\t').map(c=>c.trim()));
 if(/^(商品|产品)?编号$/.test(rows[0]?.[0]))rows.shift();
 check(rows.length&&rows.every(r=>r.length===4),'请从 Excel 复制四列，依次选编号、规格、色号、箱数');
 return rows.map(([code,spec,color,qty])=>({code,spec,color,qty}));
}
export function addLine({data,id,qty},expected,source='陆运入库',customer='',extra={}){
 check(id===key(data)&&(!expected||(!expected.hidden&&key(expected)===id&&size(data.spec)===size(expected.spec))),
  data.code+' '+data.color+' 库存标识或规格不符，请核对');
 return {id,expected,type:'入库',source,customer,qty,delta:qty,
  apply:d=>({next:{...(d||{...data,reservedList:[]}),stock:round(balances(d).free+qty)},extra})};
}
export function countLine(id,d,count,reason){
 const b=balances(d),total=quantity(count,true),delta=round(total-b.total);
 check(total>=b.held,'实盘总数少于留货，请先核对留货');
 check(delta&&reason.trim(),'数量无变化或未填写盘点原因');
 return {id,expected:d,type:'盘点',qty:Math.abs(delta),delta,source:reason.trim(),
  apply:old=>({next:{...old,stock:round(total-b.held)},extra:{adjustment:delta}})};
}
export function remaining(sale){
 check(sale?.type==='出库'&&!sale.undone&&!sale.hidden,'该出库记录已失效');
 return round(quantity(sale.qty)-quantity(sale.customerReturnQty??0,true));
}
export function returnLine({id,data:sale},expected,warehouse,amount){
 const qty=quantity(amount);
 check(qty<=remaining(sale),'超过原出库剩余可退箱数');
 check(sale.code&&sale.warehouse&&wh(warehouse)&&(!sale.inventoryId||sale.inventoryId===key(sale)),'原出库信息不完整，请先核对');
 const data={code:sale.code,spec:sale.spec||expected?.spec||'',color:sale.color||'',warehouse:wh(warehouse)};
 check(expected||data.spec,'新批次缺少规格，请先核对原出库');
 return addLine({data,id:key(data),qty},expected,'客户退货入库',sale.customer||sale.customerName||'',{returnOf:id});
}
export function returnPatch(live,sale,logs){
 const [l]=logs;
 check(live&&sale.id&&logs.length===1&&l.returnOf===sale.id&&l.type==='入库'&&fingerprint(live)===fingerprint(sale.data)
  &&l.code===live.code&&l.color===(live.color||'')&&quantity(l.qty)<=remaining(live),'原出库已变化，请重新查找核对');
 return {customerReturnQty:round((+live.customerReturnQty||0)+l.qty)};
}
