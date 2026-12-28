// P1-09 库存健康检查（只读、增量优先）。纯函数：不写任何输入，不连库。
// 输入形态与正式 docs 兼容结构一致：inventory/logs/in_transit 均为 [{id, data}]。
// 增量：传入 previous（上次返回的 state）后，只深查指纹变化的库存/在途行、
// cursor 之后的新日志、以及受影响的重复组合/疑似重复组；未变化实体的
// 既有 findings 原样保留。stats.examined* 可证明增量范围。
import { round4, norm, wh, comboKey, fieldId, fingerprint, heldOf, tsMs } from './common.js';

const F = (code, severity, entity, detail) => ({ code, severity, entity, detail });

function checkInventoryRow(id, d) {
  const out = [];
  if (!d || typeof d !== 'object') return [F('ROW_INVALID', 'error', id, '库存行不是对象')];
  const stock = Number(d.stock);
  if (!Number.isFinite(stock)) out.push(F('STOCK_NOT_NUMBER', 'error', id, `stock=${JSON.stringify(d.stock)}`));
  else if (stock < 0) out.push(F('NEGATIVE_STOCK', 'error', id, `可售为负 ${stock}`));
  if (d.reservedList != null && !Array.isArray(d.reservedList))
    out.push(F('RESERVED_FORMAT', 'error', id, 'reservedList 不是数组（旧留货格式）'));
  const rows = Array.isArray(d.reservedList) ? d.reservedList : [];
  const rids = new Set();
  rows.forEach((r, i) => {
    const q = Number(r?.qty ?? r?.quantity);
    if (!Number.isFinite(q)) out.push(F('RESERVED_QTY_INVALID', 'error', id, `留货[${i}] qty 非数值`));
    else if (q < 0) out.push(F('NEGATIVE_RESERVED', 'error', id, `留货[${i}] 为负 ${q}`));
    else if (q === 0) out.push(F('RESERVED_ZERO', 'warn', id, `留货[${i}] 为 0，应清理或核对`));
    if (!String(r?.customer ?? '').trim()) out.push(F('RESERVED_NO_CUSTOMER', 'warn', id, `留货[${i}] 无客户名`));
    const rid = r?.rid || `${id}-${i}`;
    if (rids.has(rid)) out.push(F('RESERVED_RID_DUPLICATE', 'error', id, `留货编号重复 ${rid}`));
    rids.add(rid);
  });
  // 行内若带留货合计/总数字段，必须与明细现算一致（正式行无 reserved 字段时跳过，不误报）
  const held = heldOf(d);
  for (const k of ['reserved', 'held', 'reservedTotal']) {
    if (d[k] != null && Number.isFinite(Number(d[k])) && round4(d[k]) !== held)
      out.push(F('RESERVED_MISMATCH', 'error', id, `${k}=${d[k]} 与明细合计 ${held} 不一致`));
  }
  if (d.total != null && Number.isFinite(Number(d.total)) && Number.isFinite(stock)
      && round4(d.total) !== round4(stock + held))
    out.push(F('TOTAL_MISMATCH', 'error', id, `total=${d.total} ≠ 可售 ${stock}+留货 ${held}`));
  if (fieldId(d) !== id)
    out.push(F('ID_FIELD_MISMATCH', 'warn', id, `原始ID 与字段拼ID ${fieldId(d)} 不一致，扣库存须用原始ID+版本确认`));
  // 注意：held > free 不报异常。stock 是可售量、留货独立（阶段报告 2.4 口径未定前不判定）。
  return out;
}

function checkTransitRow(id, d, receiptTransitIds) {
  const out = [];
  const status = String(d?.status ?? '').trim();
  const inboundEvidence = Boolean(d?.receiptId || String(d?.inboundWarehouse ?? '').trim()
    || (Number(d?.inboundQty) > 0) || receiptTransitIds.has(id));
  if (status === '在途' && inboundEvidence)
    out.push(F('INBOUNDED_STILL_IN_TRANSIT', 'error', id,
      `状态仍为在途，但已有入库证据 receiptId=${d?.receiptId || ''} inboundWarehouse=${d?.inboundWarehouse || ''} 入库日志=${receiptTransitIds.has(id)}`));
  if (Number(d?.qty) < 0) out.push(F('TRANSIT_NEGATIVE_QTY', 'error', id, `在途 qty 为负 ${d.qty}`));
  return out;
}

// 日志链检查（按库存 id 分组）：before/after 衔接、终值 vs 现库存、撤销配对、调仓配对。
function checkLogGroup(invId, rows, stockData) {
  const out = [];
  const sorted = [...rows].sort((a, b) =>
    tsMs(a.data) - tsMs(b.data) || (a.data.sequence || 0) - (b.data.sequence || 0)
    || String(a.id).localeCompare(String(b.id)));
  let free = null, held = null, anchored = false;
  for (const { id, data: l } of sorted) {
    if (l.before && l.after) {
      if (anchored && (round4(l.before.free) !== free || round4(l.before.held) !== held))
        out.push(F('LOG_CHAIN_BREAK', 'error', invId,
          `日志 ${id} before(可售${l.before.free}/留货${l.before.held}) ≠ 上一笔 after(可售${free}/留货${held})`));
      const dFree = round4(l.after.free - l.before.free), dHeld = round4(l.after.held - l.before.held);
      const qty = Number(l.qty);
      if (Number.isFinite(qty) && l.type !== '撤销') {
        const expect = { '入库': qty, '出库': -qty, '盘点': Number(l.delta ?? NaN),
          '留货': 0, '取消留货': 0, '修改留货': 0, '调入': qty, '调出': -qty }[l.type];
        if (Number.isFinite(expect) && round4(dFree + dHeld) !== round4(expect))
          out.push(F('LOG_DELTA_MISMATCH', 'error', invId,
            `日志 ${id} ${l.type} qty=${qty} 但合计变化 ${round4(dFree + dHeld)}`));
      }
      free = round4(l.after.free); held = round4(l.after.held); anchored = true;
    }
    if (l.undone && !l.undoBatch && !sorted.some(x => x.data.type === '撤销' && x.data.originalLog === id))
      out.push(F('UNDONE_WITHOUT_UNDO_LOG', 'warn', invId, `日志 ${id} 标记已撤销但找不到撤销日志/undoBatch`));
    if (l.type === '撤销' && l.originalLog) {
      const orig = sorted.find(x => x.id === l.originalLog);
      if (orig && !orig.data.undone)
        out.push(F('UNDO_LOG_BUT_NOT_UNDONE', 'error', invId, `有撤销日志 ${id} 但原日志 ${l.originalLog} 未标记 undone`));
      if (!orig) out.push(F('UNDO_ORIGINAL_MISSING', 'warn', invId, `撤销日志 ${id} 的原日志 ${l.originalLog} 不在日志集内`));
    }
    // 撤销恢复可行性（只读预判，不执行）：与 stock_engine.reverse 的拦截条件对齐
    if (!l.undone && ['出库', '入库'].includes(l.type) && stockData && !l.transitId && !l.containerNo
        && !/整柜/.test(l.source || '')) {
      if (l.type === '入库' && Number(stockData.stock) < Number(l.qty))
        out.push(F('UNDO_WOULD_FAIL', 'warn', invId, `入库日志 ${id} 现可售 ${stockData.stock} < ${l.qty}，撤销将被拦截（不能部分撤销）`));
      if (l.type === '出库' && l.fromFree == null && l.fromReserve == null && l.source !== '可售出库')
        out.push(F('UNDO_WOULD_FAIL', 'warn', invId, `旧出库日志 ${id} 无 fromFree/fromReserve，自动撤销将被拦截`));
      if (l.type === '出库' && Number(l.fromReserve) > 0 && !l.returned)
        out.push(F('UNDO_WOULD_FAIL', 'warn', invId, `出库日志 ${id} 扣了留货但无 returned 明细，自动撤销将被拦截`));
    }
  }
  if (anchored && stockData) {
    const actualFree = round4(stockData.stock), actualHeld = heldOf(stockData);
    if (free !== actualFree || held !== actualHeld)
      out.push(F('LOG_FINAL_MISMATCH', 'error', invId,
        `日志终值 可售${free}/留货${held} ≠ 现库存 可售${actualFree}/留货${actualHeld}`));
  }
  return out;
}

function checkTransfers(logs) {
  const out = [];
  const byBatch = new Map();
  for (const { id, data: l } of logs) {
    if (!['调入', '调出'].includes(l.type) || l.undone) continue;
    const k = l.batch || id;
    if (!byBatch.has(k)) byBatch.set(k, []);
    byBatch.get(k).push({ id, l });
  }
  for (const [batch, rows] of byBatch) {
    const inQty = round4(rows.filter(r => r.l.type === '调入').reduce((s, r) => s + Number(r.l.qty || 0), 0));
    const outQty = round4(rows.filter(r => r.l.type === '调出').reduce((s, r) => s + Number(r.l.qty || 0), 0));
    if (inQty !== outQty)
      out.push(F('TRANSFER_MISMATCH', 'error', batch, `调仓批次 调出 ${outQty} ≠ 调入 ${inQty}（${rows.length} 条日志）`));
    const whs = new Set(rows.map(r => wh(r.l.warehouse)));
    if (rows.length > 1 && whs.size === 1)
      out.push(F('TRANSFER_SAME_WAREHOUSE', 'warn', batch, `调仓批次全部在同一仓库 ${[...whs][0]}`));
  }
  return out;
}

export function shipmentFingerprint(customer, lines) {
  const items = lines.map(l => [norm(l.code), norm(l.color ?? ''), wh(l.warehouse), round4(l.qty)].join('|')).sort();
  return norm(customer) + '::' + items.join(';');
}

function checkSuspectedDuplicates(logs, windowMs) {
  const out = [];
  const batches = new Map();
  for (const { id, data: l } of logs) {
    if (l.type !== '出库' || l.undone || !l.batch) continue;
    if (!batches.has(l.batch)) batches.set(l.batch, []);
    batches.get(l.batch).push({ id, l });
  }
  const seen = new Map();
  const ordered = [...batches.entries()].sort((a, b) => tsMs(a[1][0].l) - tsMs(b[1][0].l));
  for (const [batch, rows] of ordered) {
    const customer = rows[0].l.customer || rows[0].l.customerName || '';
    const fp = shipmentFingerprint(customer, rows.map(r => r.l));
    const t = tsMs(rows[0].l);
    const prev = seen.get(fp);
    if (prev && Math.abs(t - prev.t) <= windowMs)
      out.push(F('SUSPECTED_DUPLICATE_SHIPMENT', 'warn', batch,
        `与批次 ${prev.batch} 同客户同明细（顺序无关），间隔 ${Math.round(Math.abs(t - prev.t) / 1000)}s，疑似重复出货`));
    seen.set(fp, { batch, t });
  }
  return out;
}

export function healthCheck({ inventory = [], logs = [], transit = [], previous = null,
                              duplicateWindowMs = 24 * 3600 * 1000 } = {}) {
  const invById = new Map(inventory.map(r => [r.id, r.data]));
  const transitById = new Map(transit.map(r => [r.id, r.data]));
  const prev = previous || { invFp: {}, transitFp: {}, invFindings: {}, transitFindings: {}, logCursor: null };
  const changedInv = inventory.filter(r => prev.invFp[r.id] !== fingerprint(r.data)).map(r => r.id);
  const removedInv = Object.keys(prev.invFp).filter(id => !invById.has(id));
  const changedTransit = transit.filter(r => prev.transitFp[r.id] !== fingerprint(r.data)).map(r => r.id);
  const incremental = Boolean(previous);

  const invFindings = {};
  for (const r of inventory) {
    invFindings[r.id] = (incremental && !changedInv.includes(r.id) && prev.invFindings[r.id])
      ? prev.invFindings[r.id] : checkInventoryRow(r.id, r.data);
  }
  // 重复组合：全量建组索引（仅键，不深查），只报 >1 组；增量时只重算受影响组
  const groups = new Map();
  for (const r of inventory) {
    const k = comboKey(r.data);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r.id);
  }
  const dupFindings = [];
  for (const [k, ids] of groups) if (ids.length > 1)
    dupFindings.push(F('DUPLICATE_COMBO', 'error', k,
      `标准化组合重复 ${ids.length} 行：${ids.join(', ')}（只列清单，不合并）`));

  // 日志：增量只取 cursor 之后 + 受影响库存的日志组重算（链检查需要整组）
  const affectedInv = new Set([...changedInv, ...removedInv]);
  let newLogs = logs;
  if (incremental && prev.logCursor != null) {
    newLogs = logs.filter(r => tsMs(r.data) > prev.logCursor);
    for (const r of newLogs) if (r.data.inventoryId) affectedInv.add(r.data.inventoryId);
  }
  const logsByInv = new Map();
  for (const r of logs) {
    const k = r.data.inventoryId || (() => { try { return fieldId(r.data); } catch { return null; } })();
    if (!k) continue;
    if (!logsByInv.has(k)) logsByInv.set(k, []);
    logsByInv.get(k).push(r);
  }
  const logFindings = [];
  const examinedLogGroups = incremental ? [...affectedInv].filter(id => logsByInv.has(id)) : [...logsByInv.keys()];
  for (const id of examinedLogGroups)
    logFindings.push(...checkLogGroup(id, logsByInv.get(id), invById.get(id)));
  if (incremental && prev.logFindings) {
    const examined = new Set(examinedLogGroups);
    logFindings.push(...prev.logFindings.filter(f => !examined.has(f.entity) && !affectedInv.has(f.entity)));
  }

  const receiptTransitIds = new Set(logs.filter(r => r.data.transitId && r.data.type === '入库' && !r.data.undone)
    .map(r => r.data.transitId));
  const transitFindings = {};
  for (const r of transit) {
    transitFindings[r.id] = (incremental && !changedTransit.includes(r.id) && prev.transitFindings[r.id]
      && !newLogs.some(l => l.data.transitId === r.id))
      ? prev.transitFindings[r.id] : checkTransitRow(r.id, r.data, receiptTransitIds);
  }

  const findings = [
    ...Object.values(invFindings).flat(), ...dupFindings, ...logFindings,
    ...Object.values(transitFindings).flat(),
    ...checkTransfers(logs), ...checkSuspectedDuplicates(logs, duplicateWindowMs),
  ];
  const state = {
    invFp: Object.fromEntries(inventory.map(r => [r.id, fingerprint(r.data)])),
    transitFp: Object.fromEntries(transit.map(r => [r.id, fingerprint(r.data)])),
    invFindings, transitFindings, logFindings,
    logCursor: logs.reduce((m, r) => Math.max(m, tsMs(r.data)), prev.logCursor ?? 0) || null,
  };
  return {
    findings,
    summary: findings.reduce((s, f) => ((s[f.code] = (s[f.code] || 0) + 1), s), {}),
    stats: {
      incremental, inventoryRows: inventory.length, logRows: logs.length, transitRows: transit.length,
      examinedInventoryRows: incremental ? changedInv.length : inventory.length,
      examinedTransitRows: incremental ? changedTransit.length : transit.length,
      examinedLogGroups: examinedLogGroups.length, newLogRows: incremental ? newLogs.length : logs.length,
      removedInventoryRows: removedInv.length,
    },
    state,
  };
}
