import {db,auth} from './firebase.js';
import {onAuthStateChanged} from 'https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js';
import {collection,getDocsFromServer,query,where,Timestamp} from 'https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js';
import {at,val,read,guard,submit,review} from './stock_store.js';
import {check,key,balances,round,describe} from './stock_engine.js';
import {audit} from './stock_audit.js';

const fmt=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Bangkok'});
const day=()=>fmt.format(new Date());
const status=at('dailyStatus');
status.onclick=()=>window.showTab('safety');
const project=db.app.options.projectId;
const user=()=>auth.currentUser?.uid;
const dbs=new Map();
function open(uid) {
  check(uid,'请先登录');
  if(!dbs.has(uid)) dbs.set(uid,new Promise((resolve,reject)=>{
    const req=indexedDB.open('warehouse:'+project+':'+uid,1);
    req.onupgradeneeded=()=>req.result.createObjectStore('copies');
    req.onerror=()=>reject(req.error);
    req.onsuccess=()=>resolve(req.result);
  }));
  return dbs.get(uid);
}
async function local(uid,fn,mode='readonly'){
  const handle=await open(uid);
  return new Promise((resolve,reject)=>{
    const tx=handle.transaction('copies',mode);
    const req=fn(tx.objectStore('copies'));
    tx.oncomplete=()=>resolve(req?.result);
    tx.onabort=()=>reject(tx.error);
  });
}
const keys=uid=>local(uid,s=>s.getAllKeys());
async function digest(s){
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s));
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
}
function encode(value) {
  return JSON.stringify(value,function(k,v){
    const t=this[k];
    return t instanceof Timestamp?{_stockTime:[t.seconds,t.nanoseconds]}:v;
  });
}
function decode(s) {
  return JSON.parse(s,(_,x)=>x && Array.isArray(x._stockTime)?new Timestamp(...x._stockTime):x);
}
async function unpack(file) {
  const obj=JSON.parse(file);
  check(typeof obj.payload==='string' && obj.sha256===await digest(obj.payload),'备份校验失败');
  const data=decode(obj.payload);
  check(data.schema===1 && data.project===project && Array.isArray(data.inventory),'备份格式或来源不符');
  return data;
}
async function loadFile(uid,k) {
  const blob=await local(uid,s=>s.get(k));
  check(blob,'未找到该备份');
  return blob.type==='application/gzip'
    ? new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).text():blob.text();
}
async function store(uid,k,data) {
  const payload=encode(data);
  let blob=new Blob([JSON.stringify({sha256:await digest(payload),payload})],{type:'application/json'});
  if(typeof CompressionStream!=='undefined' && typeof DecompressionStream!=='undefined') {
    blob=new Blob([await new Response(blob.stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()],{type:'application/gzip'});
  }
  const expired=(await keys(uid)).filter(x=>x.slice(0,10)<fmt.format(new Date(Date.now()-29*86400000)));
  await local(uid,s=>{
    for(const id of expired) s.delete(id);
    s.put(blob,k);
  },'readwrite');
  await unpack(await loadFile(uid,k));
}
async function records(name,condition) {
  const ref=collection(db,name);
  const snap=await getDocsFromServer(condition?query(ref,condition):ref);
  return snap.docs.map(d=>({id:d.id,data:d.data()}));
}
async function capture(uid,previous) {
  // Logs append in timestamp order. Re-read the boundary and apply new undo markers.
  const byId=new Map((previous?.logs||[]).map(row=>[row.id,row]));
  let latest=null;
  for(const {data:l} of byId.values()) if(l.timestamp?.toMillis && (!latest || l.timestamp.toMillis()>latest.toMillis())) latest=l.timestamp;
  const [inventory,transit,added]=await Promise.all([
    records('inventory'),records('in_transit'),records('logs',latest && where('timestamp','>=',latest))
  ]);
  added.forEach(r=>byId.set(r.id,r));
  for(const {data:l} of added) if(l.originalLog && byId.has(l.originalLog))
    Object.assign(byId.get(l.originalLog).data,{undone:true,undoneAt:l.timestamp,undoBatch:l.batch});
  const logs=[...byId.values()];
  check(uid===user(),'登录已改变');
  return {schema:1,project,created:new Date().toISOString(),inventory,transit,logs,issues:audit(inventory,logs)};
}
function show(data) {
  const info=new Date(data.created).toLocaleString()+' · 库存 '+data.inventory.length+' 条 · 待核查 '+data.issues.length+' 项';
  status.textContent='本机已备份 · '+info+'　查看详情 ›';
  at('issues').textContent=info+'\n'+(data.issues.join('\n')||'没有发现差异');
}
let busy=false;
async function backup(manual=false) {
  const uid=user(),today=day();
  check(uid && !busy,'仍在备份或未登录');
  busy=true;
  try {
    const list=await keys(uid);
    let data;
    if(!manual && list.includes(today)) data=await unpack(await loadFile(uid,list.at(-1)));
    else {
      status.textContent='正在读取库存并核对日志…';
      const previous=!manual && list.length?await unpack(await loadFile(uid,list.at(-1))):null;
      data=await capture(uid,previous);
      const name=manual?today+' '+new Date().toISOString():today;
      await store(uid,name,data);
    }
    if(user()!==uid) return;
    const names=await keys(uid);
    at('backupList').replaceChildren(...names.reverse().map(k=>new Option(k.length===10?k+' 自动':new Date(k.slice(11)).toLocaleString()+' 手动',k)));
    show(data);
  } catch(e){
    status.textContent='备份未完成，请在“备份与异常”中重试 · '+e.message;
    throw e;
  } finally { busy=false; }
}
let doneDay='', retry=0;
async function tick(){
  if(!user() || day()===doneDay || busy || Date.now()<retry) return;
  const uid=user();
  const run=()=>backup();
  try {
    if(navigator.locks) await navigator.locks.request('daily:'+project+uid,run);
    else await run();
    if(uid===user()) doneDay=day();
  } catch {retry=Date.now()+3600000;}
}
onAuthStateChanged(auth,()=>{
  doneDay='';retry=0;status.textContent='';at('issues').textContent='';
  at('backupList').replaceChildren();tick();
});
setInterval(tick,60000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden) tick();});
at('backupNow').onclick=at('checkNow').onclick=()=>guard(async()=>{
  check(!busy,'备份进行中');
  await backup(true);
});
at('downloadBackup').onclick=()=>guard(async()=>{
  const k=val('backupList'), file=await loadFile(user(),k);
  await unpack(file);
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([file],{type:'application/json'}));
  a.download='库存备份-'+k.replace(/[: ]/g,'-')+'.json';
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
});
at('restorePreview').onclick=()=>guard(async()=>{
  const file=at('restoreFile').files[0], code=val('restoreCode');
  check(file && code,'请选择备份文件并输入编号');
  const archive=await unpack(await file.text());
  const lines=[];
  for(const {id,data} of archive.inventory.filter(r=>r.data.code===code)){
    check(key(data)===id,'库存标识异常，已中止');
    const expected=await read(id);
    const delta=round(balances(data).total-balances(expected).total);
    const info=d=>(d?.reservedList||[]).map(r=>[r.customer,r.qty,r.at].join(' ')).join('，')||'无';
    if(await review('选择恢复 '+id+' · '+archive.created,
       describe(expected)+'\n原留货 '+info(expected)+'\n→ '+describe(data)+'\n备份留货 '+info(data),'加入待恢复列表')){
      lines.push({id,expected,type:'恢复',qty:Math.abs(delta),delta,source:archive.created,
        apply:()=>({next:data})});
    }
  }
  check(lines.length,'没有选择要恢复的库存');
  if(!await review('仅覆盖已选记录，之后的业务须人工核对','继续将先在本机备份当前数据，再做最终确认。','继续')) return;
  check(!busy,'请等待当前备份结束');
  await backup(true);
  if(await submit(lines,{title:'最后确认：覆盖选定库存及留货'})) alert('已恢复所选库存。日志及在途记录已保留。');
});
