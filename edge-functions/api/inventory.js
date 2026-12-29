// Public inventory only. Never relay a caller's URL, headers, credentials, or request body.
const upstream = 'https://noble-inventory-live.noble-kyson.workers.dev';
function reply(data, status=200) {
  return new Response(JSON.stringify(data), {status, headers:{
    'Content-Type':'application/json; charset=utf-8',
    'Cache-Control':'private, no-store, max-age=0',
    'X-Content-Type-Options':'nosniff',
    'Access-Control-Allow-Origin':'https://kysonlovee.xyz'
  }});
}
async function readInventory(n,after) {
  const response=await fetch(upstream+'/read',{
    method:'POST',redirect:'error',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({c:'inventory',n,after})
  });
  if(!response.ok)throw Error('inventory unavailable');
  const page=await response.json();
  if(!Number.isSafeInteger(page.rev)||page.rev<0||typeof page.more!=='boolean'||
     !Array.isArray(page.rows)||page.rows.length>n||(!page.rows.length&&page.more))throw Error('bad page');
  for(const row of page.rows) {
    if(row.c!=='inventory'||!row.k||!row.d||row.d.hidden||!(Array.isArray(row.d.reservedList)||Number.isFinite(Number(row.d.reserved))))throw Error('bad row');
  }
  return page;
}
// Connectivity check uses the same anonymous inventory read. No stock or customer details.
export async function onRequestGet(){
  try{await readInventory(1);return reply({ok:true})}
  catch{return reply({ok:false},503)}
}
export async function onRequestPost({request}){
  try{
    const rev=new URL(request.url).searchParams.get('rev');
    if(rev!==null && /^(0|[1-9][0-9]{0,15})$/.test(rev)){
      const r=await fetch(upstream+'/version',{method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},body:'{}'});
      if(!r.ok)throw Error('no version');
      const current=await r.json();
      if(current.phase!=='live')throw Error('not live');
      if(String(current.rev)===rev)return reply({rev:current.rev,unchanged:true});
    }
    let after, version;
    const items=[];
    for(let i=0;i<30;i++){
      const page=await readInventory(750,after);
      if(version!==undefined&&version!==page.rev)throw Error('stock changed during read');
      version=page.rev;
      for(const {k,d} of page.rows) {
        const {code,spec,warehouse,color,stock,piecesPerBox,boxWeight,packaging,reserved,reservedList}=d;
        const total=Number.isFinite(Number(reserved))?Number(reserved):(reservedList||[]).reduce((n,r)=>n+Number(r.qty??r.quantity??0),0);
        // 用户要求前台能看到是谁留的货：只投影客户名+箱数，不带 rid/时间等内部字段。
        const detail=(Array.isArray(reservedList)?reservedList:[])
          .map(r=>({customer:String(r?.customer??'').trim(),qty:Number(r?.qty??r?.quantity??0)}))
          .filter(r=>r.customer&&Number.isFinite(r.qty)&&r.qty>0);
        items.push({key:k,code,spec,warehouse,color,stock,piecesPerBox,boxWeight,packaging,reserved:total,reservedList:detail});
      }
      if(!page.more)return reply({rev:version,items});
      const k=page.rows[page.rows.length-1].k;
      if(k===after?.k)throw Error('bad cursor');
      after={k};
    }
  }catch{ /* Never return stale or incomplete rows. */ }
  return reply({error:'库存暂时无法核实，请重试'},503);
}
