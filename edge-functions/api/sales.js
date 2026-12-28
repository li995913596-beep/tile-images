// Same URL for all queries and all users. Never forward request parameters or credentials.
const origin = 'https://firestore.googleapis.com/v1/projects/kucunguanli-13d73/databases/(default)/documents/salesSnapshot/current';
const key = 'https://kysonlovee.site/api/sales';
const ttl = 90;
let pending, local;
function scalar(v) { return v?.stringValue ?? v?.integerValue ?? v?.doubleValue; }
function mapRow(item) {
  const f=item.mapValue.fields;
  const result={};
  for (const k of ['code','color','warehouse','spec','packaging','reserveDetail']) result[k]=String(scalar(f[k]) ?? '');
  for (const k of ['stock','reserved','piecesPerBox','boxWeight']) {
    result[k]=Number(scalar(f[k]) ?? 0);
    if (!Number.isFinite(result[k])) throw Error('Invalid number');
  }
  if (!result.code) throw Error('Missing code');
  return result;
}
async function load() {
  let cache;
  try {
    cache=await caches.open('sales-v1');
    const hit=await cache.match(key);
    if(hit) return await hit.text();
  } catch { /* A worker also keeps a short in-memory cache. */ }
  if (local && local.until>Date.now()) return local.text;
  const r=await fetch(origin,{redirect:'error'});
  if (!r.ok) throw Error('No snapshot');
  const {fields:f,updateTime}=await r.json();
  const items=f.items.arrayValue.values.map(mapRow);
  const updatedAt=scalar(f.updatedAt);
  const version=scalar(f.version)||updateTime;
  if(!updatedAt || !version || items.length!==Number(scalar(f.count)) || !items.length) throw Error('Incomplete');
  const text=JSON.stringify({version,updatedAt,count:items.length,items});
  local={text,until:Date.now()+ttl*1000};
  if(cache) {
    try {
      await cache.put(key,new Response(text,{headers:{'Cache-Control':'public, max-age='+ttl,'Content-Type':'application/json'}}));
    } catch { /* Do not fail an otherwise valid read. */ }
  }
  return text;
}
export async function onRequestGet() {
  const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
  try {
    const current=await fetch('https://noble-inventory-live.noble-kyson.workers.dev/sales',{redirect:'error'});
    if(current.ok)return new Response(await current.text(),{headers});
    if(current.status!==503)throw Error('no snapshot');
    const state=await fetch('https://noble-inventory-live.noble-kyson.workers.dev/health',{redirect:'error'}).then(r=>r.json());
    if(state.phase!=='verify')throw Error('not ready');
    if(!pending) pending=load().finally(()=>{pending=null;});
    return new Response(await pending,{headers});
  } catch {
    return new Response('{"error":"snapshot unavailable"}',{status:503,headers});
  }
}
