// Use the built-in code index. A timestamp order would require a composite
// index and omit legacy documents without timestamps. Sort only after paging.
import {order} from './stock_audit.js?v=safe29';

export function codeValues(code) {
  const raw=code.trim();
  if(!raw) throw Error('请先输入完整编号');
  const forms=new Set([raw,raw.toUpperCase(),raw.toLowerCase()]);
  if (/^[A-Za-z]/.test(raw)) forms.add(raw[0].toUpperCase()+raw.slice(1).toLowerCase());
  if (/^(0|[1-9]\d*)$/.test(raw) && Number.isSafeInteger(Number(raw))) forms.add(Number(raw));
  return [...forms];
}

export function filterLogs(rows, text, type){
  const terms=text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return rows.filter(({data:d})=>{
    if(type && d.type!==type) return false;
    if(!terms.length) return true;
    const fields=[d.code,d.color,d.spec,d.warehouse,d.customer,d.source,d.type,d.containerNo,d.blNo]
      .map(x=>String(x??'').toLowerCase());
    return terms.every(k=>fields.some(f=>f.includes(k)));
  });
}

export function logReader(fetchPage,clock=Date.now){
  const cache=new Map();
  let busy=false, generation=0;
  function clear(){ cache.clear();generation++;busy=false; }
  async function load(code,{more=false,refresh=false}={}){
    if(busy) return;
    const key=code.trim();
    const old=cache.get(key);
    if(more && (!old || old.done)) return old;
    if(!more && !refresh && old && clock()-old.loadedAt<120000) return old;
    const size=key ? 100 : 50;
    const ticket=generation;
    busy=true;
    try {
      const docs=await fetchPage(key?codeValues(key):null,more?old.cursor:null,size);
      if(ticket!==generation) return;
      const map=new Map((more?old.rows:[]).map(r=>[r.id,r]));
      for(const d of docs) map.set(d.id,{id:d.id,data:d.data()});
      const rows=[...map.values()].sort((a,b)=>order(b,a) || b.id.localeCompare(a.id));
      const result={code:key,rows,cursor:docs.at(-1),done:docs.length<size,loadedAt:more?old.loadedAt:clock()};
      cache.delete(key);
      cache.set(key,result);
      if(cache.size>5) cache.delete(cache.keys().next().value);
      return result;
    } finally { if(ticket===generation) busy=false; }
  }
  return {load,clear};
}
