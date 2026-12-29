// stock is FREE boxes. Reservations are separate. Quantities use four decimal places.
export const round = n => Math.round(n * 10000) / 10000;
const normalizedSpec=v=>String(v??'').trim().replace(/[＊×✕✖*X]/g,'x').replace(/\s+/g,'');
export const sameSpec=(a,b)=>normalizedSpec(a)===normalizedSpec(b);
export function check(ok, message) {
  if (!ok) throw Object.assign(new Error(message),{validation:true});
}
export function quantity(value, allowZero = false) {
  const n = Number(value);
  check(['number','string'].includes(typeof value) && String(value).trim() &&
    Number.isSafeInteger(Math.round(n*10000)) && Math.abs(n-round(n)) < 1e-8 &&
    (allowZero ? n >= 0 : n > 0), '数量无效，请检查空值、负数和小数位（最多四位）');
  return round(n);
}
export const wh = s => String(s ?? '').trim().toLowerCase()
  .replace(/^第?(\d+)号?仓(?:库)?$/, '$1').replace(/^(k\d+|c9|my)仓(?:库)?$/, '$1');
export function key(d) {
  const fields = [d.code, d.color ?? '', wh(d.warehouse)];
  check(fields[0] && fields[2] && fields.every(f => !/[/\r\n]/.test(f)), '编号、色号或仓库无效');
  return fields.join('_');
}
export function fingerprint(obj) {
  return JSON.stringify(obj, (_, v) => {
    if (v && typeof v.toMillis === 'function') return [v.seconds, v.nanoseconds];
    return v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.keys(v).sort().map(k => [k,v[k]])) : v;
  });
}
export function balances(d) {
  if (!d) return {free:0, held:0, total:0};
  const free = quantity(d.stock,true);
  const rows = d.reservedList ?? [];
  check(Array.isArray(rows), '旧留货格式异常，请核对');
  const held = round(rows.reduce((n,r) => n + quantity(r.qty ?? r.quantity, true),0));
  return {free,held,total:quantity(round(free+held),true)};
}
export function describe(d) {
  const b = balances(d);
  return '可售 '+b.free+' · 留货 '+b.held+' · 合计 '+b.total;
}
export const label = d => [d.code,'色'+(d.color||'无'),wh(d.warehouse)+'仓'].join(' / ');
export function rowsOf(d, id) {
  const rows = (d.reservedList || []).map((r,i) => ({
    ...r, qty:quantity(r.qty ?? r.quantity,true), rid:r.rid || id+'-'+i
  }));
  for(const r of rows) delete r.quantity;
  check(new Set(rows.map(r=>r.rid)).size === rows.length, '留货编号重复，请核对');
  return rows;
}
const customerKey = v => String(v || '').trim().toLowerCase();
export function issue(d, {qty, index = -1, customer = '', first = false, direct = false}, token) {
  const n = quantity(qty), free = balances(d).free;
  const rows = rowsOf(d, token);
  const r = rows[index];
  if (index !== -1) {
    check(r && r.qty > 0, '请选择具体留货记录');
    check(direct || (customerKey(customer) && customerKey(customer) === customerKey(r.customer)),
      '客户与留货记录不一致，禁止自动扣其他客户的货');
  }
  const fromReserve = r ? (first ? Math.min(n,r.qty) : Math.max(0,round(n-free))) : 0;
  const fromFree = round(n-fromReserve);
  check(fromFree <= free && fromReserve <= (r?.qty || 0) && (!direct || fromFree === 0),
    '可售或所选留货不足，请核对数量，不能跨客户扣货');
  const returned = fromReserve ? {...r,qty:fromReserve} : null;
  if (fromReserve) {
    r.qty = round(r.qty-fromReserve);
    if (!r.qty) rows.splice(index,1);
  }
  return {next:{...d,stock:round(free-fromFree),reservedList:rows},
    extra:{fromFree,fromReserve,returned,reserveCustomer:returned?.customer || ''}};
}
export function changeHold(d, index, replacement, token) {
  const rows = rowsOf(d,token);
  const old = index < 0 ? null : rows[index];
  check(index < 0 || old, '留货已变更');
  const delta = round((replacement ? quantity(replacement.qty) : 0) - (old?.qty || 0));
  const stock = round(balances(d).free-delta);
  check(stock >= 0,'可售库存不足');
  const entry = replacement && {...old,...replacement,rid:old?.rid || token+'-new'};
  if (entry) rows[index < 0 ? rows.length : index] = entry;
  else rows.splice(index,1);
  return {next:{...d,stock,reservedList:rows},extra:{oldHold:old,newHold:entry,oldQty:old?.qty || 0}};
}
export function reverse(d, l, token) {
  check(!l.undone && !l.transitId && !l.containerNo && !/整柜/.test(l.source||''),'该记录已撤销或关联整柜，请核对原单');
  check(d && !d.hidden, '库存记录不存在，不能猜测原库存，请先核对');
  const qty = quantity(l.qty);
  let stock = balances(d).free;
  let rows = rowsOf(d,token);
  if (l.type === '出库') {
    check(l.fromFree!=null || l.fromReserve!=null || l.source==='可售出库','旧出库记录无法确定可售或留货来源，已阻止自动撤销');
    const legacyHold = /留货/.test(l.source || '') || l.reserveCustomer || l.fromReserve > 0;
    check(!legacyHold || l.returned, '旧记录缺少原留货明细，已阻止自动撤销');
    const held = quantity(l.fromReserve ?? 0,true);
    const free = quantity(l.fromFree ?? qty,true);
    check(round(free+held)===qty && held===(l.returned?.qty || 0),'出库来源不完整');
    stock = round(stock+free);
    if (held) {
      const r = l.returned;
      check(r.rid, '缺少原留货编号');
      const existing = rows.find(v=>v.rid===r.rid);
      if (existing) {
        check(fingerprint({...existing,qty:r.qty}) === fingerprint(r),'原留货已经修改，请人工核对');
        existing.qty = round(existing.qty+held);
      } else rows.push({...r});
    }
  } else if (l.type === '入库') {
    check(stock>=qty,'可售不足，不能部分撤销');
    stock = round(stock-qty);
  } else if (l.newHold || l.oldHold) {
    const i = rows.findIndex(v=>v.rid===(l.newHold||l.oldHold).rid);
    check(fingerprint(rows[i] ?? null)===fingerprint(l.newHold),'留货已经变化，不能撤销');
    if (i>=0) rows.splice(i,1);
    if (l.oldHold) rows.push(l.oldHold);
    stock = round(stock+(l.newHold?.qty||0)-(l.oldHold?.qty||0));
    check(stock>=0,'可售不足，不能撤销');
  } else throw new Error('缺少原始明细，不支持自动撤销');
  return {next:{...d,stock,reservedList:rows}};
}

export function shift(source, destination, target, qty) {
  const n = quantity(qty), warehouse = wh(target);
  check(['1','k38','k39','c9','my'].includes(warehouse) && warehouse!==wh(source.warehouse),'请选不同的目标仓');
  check(balances(source).free>=n,'只能调拨可售库存，不能动用留货');
  const to = destination || {...source,warehouse,stock:0,reservedList:[]};
  check(!to.hidden && to.code===source.code && (to.color||'')===(source.color||'') &&
    wh(to.warehouse)===warehouse && (!to.spec || !source.spec || sameSpec(to.spec,source.spec)) &&
    (!to.piecesPerBox || !source.piecesPerBox || +to.piecesPerBox===+source.piecesPerBox),
    '目标库存规格、片数或标识不符');
  return [{...source,stock:round(source.stock-n)},{...to,stock:round(balances(to).free+n)}];
}
