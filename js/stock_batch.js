import {balances,check,describe,fingerprint,key,label,round} from './stock_engine.js?v=safe29';

// A batch is immutable after preview. Firestore retries must never silently re-price a plan.
export function prepare(lines, token) {
  check(lines.length>0,'没有可提交的明细');
  const originals = new Map(), result = new Map(), logs = [], transit = new Map();
  const summary = [];
  for (const [i,line] of lines.entries()) {
    const {id,expected,type,qty,customer='',source='',transitId} = line;
    if (originals.has(id)) check(fingerprint(originals.get(id))===fingerprint(expected),'同一库存有多个版本，请刷新');
    else originals.set(id,expected);
    const old = result.has(id) ? result.get(id) : expected;
    check(!old || (!old.hidden && key(old)===id),'库存标识异常或已隐藏，请核对 '+id);
    const {next,extra={}} = line.apply(old,token+'-'+i);
    const item = next || old;
    check(item && key(item)===id,'编号、色号或仓库不一致');
    if (old && next) check(old.code===next.code && (old.color||'')===(next.color||''),'目标库存标识冲突');
    const before = balances(old), after = balances(next);
    if (line.delta!=null) check(round(after.total-before.total)===round(line.delta),'总库存校验失败');
    result.set(id,next);
    const log = {type,qty,customer,source,code:item.code,spec:item.spec||'',color:item.color||'',
      warehouse:item.warehouse,inventoryId:id,before,after,batch:token,sequence:i,...extra};
    if (transitId) {
      check(!transit.has(transitId),'同一装箱单明细重复提交');
      transit.set(transitId,line);
      log.transitId=transitId;
    }
    logs.push(log);
    summary.push(type+' '+label(item)+' × '+qty+(customer?' · '+customer:'')+
      (extra.returned?' · 扣 '+extra.reserveCustomer+' 留货 '+extra.fromReserve:'')+
      '\n'+describe(old)+' → '+describe(next));
  }
  check(result.size+transit.size+logs.length+1<=1600,'本次明细太多，请分批操作，尚未写入');
  return {token,originals,result,transit,logs,summary:summary.join('\n\n')};
}

export async function writeBatchState(tx, batch, undo, now) {
  const {originals,result,logs,transit,token} = batch;
  // Receipt log identity survives deletion/re-import of a manifest document.
  const logIds=logs.map((log,i)=>log.transitId?(log.receiptSeq?'partial-'+log.receiptSeq+'-':'receipt-')+log.transitId:token+'-'+i);
  const receipts=logIds.filter((id,i)=>i===0 || logs[i].transitId);
  await Promise.all(receipts.map(async id=>{
    check(!(await tx.read('logs',id)),'本次操作或装箱明细已入账，请勿重复提交');
  }));
  if (undo) {
    const current = await tx.read('logs',undo.id);
    check(current && !current.undone && fingerprint(current)===fingerprint(undo.data),'原日志已撤销或变更');
  }
  await Promise.all([...originals].map(async ([id,original])=>{
    const live = await tx.read('inventory',id);
    check(fingerprint(live)===fingerprint(original),id+' 已变化，请刷新重试');
  }));
  await Promise.all([...transit].map(async ([id,line])=>{
    const live = await tx.read('in_transit',id);
    check(live && !live.receiptId && fingerprint(live)===fingerprint(line.transitData) &&
      ['在途','已到港','待入库','未入库'].includes(live.status) && !live.inboundWarehouse,
      '在途明细已变化或已入库，请重新加载');
  }));
  for (const [id,d] of result) {
    if (d===null) tx.remove('inventory',id);
    else tx.put('inventory',id,{...d,lastUpdate:now});
  }
  for (const [id,line] of transit)
    tx.patch('in_transit',id,line.receipt.receiptSeq?{...line.receipt,updatedAt:now}:{...line.receipt,status:'已入库',receiptId:token,updatedAt:now});
  logs.forEach((log,i)=>tx.put('logs',logIds[i],{...log,timestamp:now}));
  if (undo) tx.patch('logs',undo.id,{undone:true,undoneAt:now,undoBatch:token});
}
