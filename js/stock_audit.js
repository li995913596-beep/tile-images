import {key,round,balances} from './stock_engine.js?v=safe29';

export function impact(l) {
  if(l.before && l.after) return {free:round(l.after.free-l.before.free),held:round(l.after.held-l.before.held)};
  if(l.type==='撤销'||l.undone) return {free:0,held:0};
  const n=Number(l.qty);
  if(!Number.isFinite(n)) return null;
  switch(l.type) {
    case '入库': return {free:n,held:0};
    case '出库': {
      const free=Number(l.fromFree ?? (l.fromReserve!=null?n-l.fromReserve:/留货出库/.test(l.source||'')?0:n));
      if(!(free>=0 && free<=n)) return null;
      return {free:-free,held:round(free-n)};
    }
    case '修改留货':
      if(l.oldQty==null) return null;
      return {free:round(l.oldQty-n),held:round(n-l.oldQty)};
    case '留货': return {free:-n,held:n};
    case '取消留货': return {free:n,held:-n};
    default:return null;
  }
}
export function comparison(l) {
  if(!l.before || !l.after) return '旧记录无快照';
  const a=l.before,b=l.after;
  return '可售 '+a.free+' → '+b.free+' · 留货 '+a.held+' → '+b.held+' · 合计 '+a.total+' → '+b.total;
}
export function order(a,b) {
  const x=a.data.timestamp, y=b.data.timestamp;
  return (x?.seconds||0)-(y?.seconds||0) || (x?.nanoseconds||0)-(y?.nanoseconds||0)
    || (a.data.sequence||0)-(b.data.sequence||0);
}
// Baseline-less historical discrepancies are for review, never auto-posted.
export function audit(inventory,logs) {
  const groups=new Map(), issues=[];
  function group(id) {
    if(!groups.has(id)) groups.set(id,{rows:[],stock:null});
    return groups.get(id);
  }
  inventory.forEach(({id,data})=>{ group(id).stock=data; });
  for(const l of logs) {
    try { group(l.data.inventoryId || key(l.data)).rows.push(l); }
    catch { if(l.data.type==='入库'||l.data.type==='出库') issues.push('无库存标识的旧日志 '+l.id); }
  }
  for(const [id,{rows,stock}] of groups) {
    try {
      const actual=balances(stock);
      if(stock && key(stock)!==id) issues.push(id+' 库存标识与字段不一致');
      let free=0,held=0,anchored=false,uncertain=false;
      const reasons=new Set();
      for(const row of rows.sort(order)) {
        const l=row.data, delta=impact(l);
        if(l.type==='出库' && !l.source && l.fromFree==null && l.fromReserve==null && !l.undone) uncertain=true;
        if(!delta) {uncertain=true;continue;}
        if(l.before && l.after) {
          if(l.before.free!==free || l.before.held!==held) {
            reasons.add(anchored?'日志衔接不一致':'旧账缺期初或记录不完整');
          }
          free=l.after.free;held=l.after.held;
          anchored=true;
        } else {
          free=round(free+delta.free);
          held=round(held+delta.held);
        }
      }
      if(uncertain) reasons.add('部分旧日志缺少变动明细');
      if(!rows.length) reasons.add('无日志可比');
      else if(free!==actual.free || held!==actual.held)
        reasons.add((anchored?'库存与日志不同':'旧账推算，仅供核对')+'：可售 '+free+' / 现 '+actual.free+'，留货 '+held+' / 现 '+actual.held);
      if(reasons.size) issues.push(id+' · '+[...reasons].join('；'));
    } catch(e) { issues.push(id+' · '+e.message); }
  }
  return issues;
}
