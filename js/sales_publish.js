import {sales,usingD1} from './d1_store.js?v=safe29';
function requireOk(ok, message) { if (!ok) throw new Error(message); }
function num(v) {
  const n = Number(v ?? 0);
  requireOk(Number.isFinite(n), '库存字段异常，已停止发布');
  return n;
}
export function project(rows) {
  const items = [];
  for (const i of rows) {
    const stock = num(i.stock);
    const list = i.reservedList ?? [];
    requireOk(Array.isArray(list), '留货格式异常，已停止发布');
    const qty = r => num(r.qty ?? r.quantity);
    const reserved = Math.round(list.reduce((s,r)=>s+qty(r),0)*10000)/10000;
    if (stock <= 0 && reserved <= 0) continue;
    const code = String(i.code ?? '').trim();
    requireOk(code, '有库存记录缺少编号，已停止发布');
    items.push({code, spec:String(i.spec ?? ''), color:String(i.color ?? ''), warehouse:String(i.warehouse ?? ''),
      stock, reserved, reserveDetail:list.filter(r=>qty(r)>0).map(r=>(r.customer || '未填客户')+'('+qty(r)+')').join('、'),
      piecesPerBox:num(i.piecesPerBox), boxWeight:num(i.boxWeight), packaging:String(i.packaging ?? '')});
  }
  requireOk(items.length, '快照为空，已保留上次版本');
  return items.sort((a,b)=>a.code.localeCompare(b.code,'zh-CN'));
}

export async function publish(token,progress=()=>{}){requireOk(token,'请先登录');if(!usingD1)return (await import('./sales_publish_legacy.js?v=safe29')).publish(token,progress);return sales(project,progress)}
