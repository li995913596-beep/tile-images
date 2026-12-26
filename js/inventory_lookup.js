// Index only search keys. Every displayed balance comes from a new server read.
const norm=s=>String(s??'').trim().toLowerCase();
const spec=s=>norm(s).replace(/[＊×✕✖*]/g,'x').replace(/\s+/g,'').split('x').slice(0,2).join('x');
function fields(d){
 return [d.code,d.color,d.warehouse,[d.code,d.color,d.warehouse].join('_')].map(norm).concat(spec(d.spec));
}
export function inventoryLookup(snapshot,changes,byCode,all){
 let index=new Map(),since=null;
 function add(d){
  if(!d.code||d.hidden)return;
  const keys=fields(d);
  index.set(JSON.stringify(keys),{code:d.code,keys});
 }
 function update(rows){
  for(const {data} of rows){
   add(data);
   const t=data.lastUpdate?.toMillis?.();
   if(Number.isFinite(t))since=Math.max(since??0,Math.floor(t));
  }
 }
 return async raw=>{
  const k=norm(raw),size=spec(k);
  if(!k)return [];
  const matches=keys=>keys.some(v=>v.includes(k))||(size&&keys[4].includes(size));
  let live;
  if(since===null){
   const base=await snapshot().catch(()=>null);
   const time=Date.parse(base?.version);
   if(Number.isFinite(time)&&base.items?.length&&base.items.length===Number(base.count)){
    base.items.forEach(add);since=time;
   }else{
    live=await all();update(live);
   }
  }
  if(!live){
   update(await changes(new Date(since)));
   const codes=new Set([raw.trim(),k,k.toUpperCase()]);
   for(const row of index.values())if(matches(row.keys))codes.add(row.code);
   const list=[...codes];
   live=[];
   for(let i=0;i<list.length;i+=30)live.push(...await byCode(list.slice(i,i+30)));
  }
  const rank=d=>norm(d.code)===k?0:norm(d.code).startsWith(k)?1:norm(d.code).includes(k)?2:3;
  return live.filter(r=>!r.data.hidden&&matches(fields(r.data))).sort(({data:a},{data:b})=>
   rank(a)-rank(b)||norm(a.code).localeCompare(norm(b.code))||norm(a.warehouse).localeCompare(norm(b.warehouse)));
 };
}
