// Shared pure helpers. Semantics mirror repo js/stock_engine.js (read-only reference):
// stock = FREE boxes; reservedList is separate held boxes; quantities 4dp.
export const round4 = n => Math.round(Number(n) * 10000) / 10000;
export const norm = s => String(s ?? '').trim().toLowerCase();
export const wh = s => norm(s)
  .replace(/^第?(\d+)号?仓(?:库)?$/, '$1')
  .replace(/^(k\d+|c9|my)仓(?:库)?$/, '$1');
export const comboKey = d => [norm(d?.code), norm(d?.color ?? ''), wh(d?.warehouse)].join('_');
export const fieldId = d => [String(d?.code ?? ''), String(d?.color ?? ''), wh(d?.warehouse)].join('_');
export function fingerprint(obj) {
  return JSON.stringify(obj, (_, v) => {
    if (v && typeof v.toMillis === 'function') return [v.seconds, v.nanoseconds];
    return v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v;
  });
}
export const heldOf = d => round4((Array.isArray(d?.reservedList) ? d.reservedList : [])
  .reduce((s, r) => s + (Number(r?.qty ?? r?.quantity) || 0), 0));
export const tsMs = l => {
  const t = l?.timestamp ?? l?.ts ?? l?.at;
  if (typeof t === 'number') return t;
  if (t && typeof t.toMillis === 'function') return t.toMillis();
  if (t && Number.isFinite(t.seconds)) return t.seconds * 1000 + (t.nanoseconds || 0) / 1e6;
  const p = Date.parse(t); return Number.isFinite(p) ? p : 0;
};
export const clone = o => structuredClone(o);
export function deepFreeze(o) {
  if (o && typeof o === 'object') { Object.values(o).forEach(deepFreeze); Object.freeze(o); }
  return o;
}
