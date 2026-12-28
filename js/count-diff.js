// P1-10 盘点差异只读计算。不写库存；产出差异表 + 是否可提交的预判。
// mode='total'：实盘数含留货（与 stock_v2.countLine 一致，留货不变、调可售）。
// mode='free' ：实盘数是可售数（Excel 盘点模式口径），留货不变。
import { round4, norm, wh, comboKey, heldOf } from './common.js';

export function countDiff({ inventory = [], counts = [], mode = 'total' } = {}) {
  if (!['total', 'free'].includes(mode)) throw new Error(`未知盘点口径 ${mode}`);
  const byCombo = new Map(), byId = new Map();
  for (const r of inventory) {
    byId.set(r.id, r);
    const k = comboKey(r.data);
    if (!byCombo.has(k)) byCombo.set(k, []);
    byCombo.get(k).push(r);
  }
  const rows = [], seenCountKeys = new Map();
  for (const [i, c] of counts.entries()) {
    const counted = Number(c.counted ?? c.qty);
    const key = c.id && byId.has(c.id) ? `id:${c.id}` : `combo:${comboKey(c)}`;
    if (seenCountKeys.has(key)) {
      rows.push({ line: i + 1, status: 'duplicate_count_row', code: c.code, color: c.color ?? '',
        warehouse: wh(c.warehouse), counted, detail: `与第 ${seenCountKeys.get(key)} 行重复盘点，未自动合并` });
      continue;
    }
    seenCountKeys.set(key, i + 1);
    let match = c.id ? byId.get(c.id) : null;
    if (!match) {
      const cand = byCombo.get(comboKey(c)) || [];
      if (cand.length > 1) {
        rows.push({ line: i + 1, status: 'ambiguous', code: c.code, color: c.color ?? '',
          warehouse: wh(c.warehouse), counted,
          detail: `标准化组合有 ${cand.length} 行候选（${cand.map(x => x.id).join(', ')}），须人工指定原始ID，不自动匹配` });
        continue;
      }
      match = cand[0] || null;
    }
    if (!match) {
      rows.push({ line: i + 1, status: 'extra_not_in_books', code: c.code, color: c.color ?? '',
        warehouse: wh(c.warehouse), counted, bookFree: 0, bookHeld: 0, bookTotal: 0,
        diffTotal: counted, detail: '账外实盘，提交前须确认是否新建档' });
      continue;
    }
    const d = match.data, bookFree = round4(d.stock), bookHeld = heldOf(d);
    const bookTotal = round4(bookFree + bookHeld);
    if (!Number.isFinite(counted) || counted < 0) {
      rows.push({ line: i + 1, status: 'invalid_count', id: match.id, code: d.code, color: d.color ?? '',
        warehouse: wh(d.warehouse), counted, bookFree, bookHeld, bookTotal, detail: '实盘数无效' });
      continue;
    }
    const countedTotal = mode === 'total' ? counted : round4(counted + bookHeld);
    const diffTotal = round4(countedTotal - bookTotal);
    const blocked = countedTotal < bookHeld;
    rows.push({ line: i + 1, id: match.id, code: d.code, color: d.color ?? '', warehouse: wh(d.warehouse),
      counted, countedTotal, bookFree, bookHeld, bookTotal, diffTotal,
      newFree: round4(countedTotal - bookHeld),
      status: blocked ? 'blocked_below_held' : diffTotal === 0 ? 'match' : diffTotal > 0 ? 'surplus' : 'shortage',
      detail: blocked ? `实盘总数 ${countedTotal} < 留货 ${bookHeld}，先核对留货，禁止提交` : '' });
  }
  const countedIds = new Set(rows.filter(r => r.id).map(r => r.id));
  const notCounted = inventory.filter(r => !countedIds.has(r.id)).map(r => ({
    id: r.id, code: r.data.code, color: r.data.color ?? '', warehouse: wh(r.data.warehouse),
    bookFree: round4(r.data.stock), bookHeld: heldOf(r.data), status: 'not_counted',
  }));
  const sum = k => round4(rows.reduce((s, r) => s + (Number(r[k]) || 0), 0));
  return {
    mode, rows, notCounted,
    summary: {
      countRows: counts.length, matched: rows.filter(r => r.id).length,
      match: rows.filter(r => r.status === 'match').length,
      surplus: rows.filter(r => r.status === 'surplus').length,
      shortage: rows.filter(r => r.status === 'shortage').length,
      blocked: rows.filter(r => r.status.startsWith('blocked') || r.status === 'invalid_count').length,
      ambiguous: rows.filter(r => r.status === 'ambiguous').length,
      duplicateCountRows: rows.filter(r => r.status === 'duplicate_count_row').length,
      extraNotInBooks: rows.filter(r => r.status === 'extra_not_in_books').length,
      notCounted: notCounted.length,
      diffTotalBoxes: sum('diffTotal'),
      submittable: !rows.some(r => ['blocked_below_held', 'invalid_count', 'ambiguous', 'duplicate_count_row'].includes(r.status)),
    },
  };
}
