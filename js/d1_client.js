import {getAuth} from 'https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js';
const base='https://noble-inventory-live.noble-kyson.workers.dev';
let auth;
export function getFirestore(app){auth=getAuth(app);return {app}}
export class Timestamp{
 constructor(seconds,nanoseconds){this.seconds=seconds;this.nanoseconds=nanoseconds}
 toMillis(){return this.seconds*1000+this.nanoseconds/1000000}
 toDate(){return new Date(this.toMillis())}
 toJSON(){return {_stockTime:[this.seconds,this.nanoseconds]}}
 static fromDate(date){return new Timestamp(Math.floor(date.getTime()/1000),date.getMilliseconds()*1e6)}
 static now(){return Timestamp.fromDate(new Date())}
}
export const serverTimestamp=()=>({__nobleNow:true});
const revive=(_,v)=>Array.isArray(v?._stockTime)?new Timestamp(...v._stockTime):v;
const id=()=>crypto.randomUUID().replaceAll('-','');
export const collection=(db,c)=>({c}),doc=(base,c,k)=>{const r=base?.c?{c:base.c,k:c??id()}:{c,k};return {...r,id:r.k}};
let committing=false;
const pendingKey='noble-pending-write-v1';
export async function checkPending(){
 const req=localStorage.getItem(pendingKey);
 if(!req)return null;
 const result=await call('/result',{req});
 if(result.rev) localStorage.removeItem(pendingKey);
 return {req,rev:result.rev};
}
async function commitOnce(body){
 if(committing)throw Object.assign(Error('正在提交，请勿重复点击'),{busy:true});
 committing=true;
 try{
  const old=localStorage.getItem(pendingKey);
  if(old){
   const prior=await checkPending();
   throw Error(prior?.rev?'前一笔已入账，请刷新后核对':'上一笔结果待核实，请在备份与异常中核对 '+old);
  }
  localStorage.setItem(pendingKey,body.req);
  try{
   const response=await call('/write',body);
   if(!response.rev&&!response.duplicate)throw Error('未知结果');
   localStorage.removeItem(pendingKey);return response;
  }catch(e){
   if(e.refused){localStorage.removeItem(pendingKey);throw e}
   const found=await checkPending().catch(()=>null);
   if(found?.rev)return found;
   throw Error('提交结果待核实，请在备份与异常核对，勿重提 '+body.req);
  }
 }finally{committing=false}
}
async function call(path,b={}){
 await auth.authStateReady();
 const headers={'Content-Type':'application/json'};
 if(auth.currentUser)headers.Authorization='Bearer '+await auth.currentUser.getIdToken();
 const resp=await fetch(base+path,{method:'POST',body:JSON.stringify(b),headers,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(35000)});
 const out=JSON.parse(await resp.text(),revive);
 if(!resp.ok)throw Object.assign(Error(out.error||'无法确认，请刷新核对'),{refused:(resp.status>=400&&resp.status<500)||out.error==="正在切换数据库，未提交，请稍后刷新核对"});
 return out;
}
const versions=new Map(),refKey=r=>r.c+'/'+r.k;
function snap(ref,row){
 versions.set(refKey(ref),row?.r??-1);
 return {id:ref.k,ref,exists:()=>!!row,data:()=>row?.d,_r:row?.r??-1,_after:{k:ref.k,t:row?.t??null}};
}
function collector(){
 let group=[];
 return ref=>new Promise((ok,no)=>{
  group.push({ref,ok,no});
  if(group.length!==1)return;
  queueMicrotask(async()=>{
   const jobs=group;group=[];
   try{
    const data=await call('/read',{refs:jobs.map(({ref:r})=>[r.c,r.k])});
    const by=new Map(data.rows.map(x=>[refKey(x),x]));
    for(const j of jobs)j.ok(snap(j.ref,by.get(refKey(j.ref))));
   }catch(e){for(const j of jobs)j.no(e)}
  });
 });
}
export const getDoc=collector(),getDocFromServer=getDoc;
export const where=(f,op,val)=>({filter:[f,op,val]}),limit=n=>({n}),orderBy=(f,d)=>({desc:d==='desc',field:f}),startAfter=s=>({after:s._after});
export function query(root,...args){
 let b={...root,filters:[...(root.filters||[])]};
 for(const x of args)if(x.filter)b.filters.push(x.filter);else Object.assign(b,x);
 return b;
}
export async function getDocs(q){
 const docs=[];let after=q.after,requested=q.n||Infinity,rev;
 do{
  const result=await call('/read',{...q,n:Math.min(requested,750),after});
  if(rev!=null&&rev!==result.rev)throw Error('读取期间数据有变化，请刷新重查');
  rev=result.rev;
  for(const row of result.rows)docs.push(snap({c:row.c,k:row.k},row));
  requested-=result.rows.length;
  if(!result.more||!result.rows.length)break;
  after=docs.at(-1)._after;
 }while(requested>0);
 return {docs,size:docs.length,empty:!docs.length,forEach:fn=>docs.forEach(fn),_rev:rev};
}
export const getDocsFromServer=getDocs;
export function onSnapshot(q,done,fail){
 let stopped=false,timer,rev,busy=false;
 async function poll(){
  if(stopped||busy)return;busy=true;clearTimeout(timer);
  try{if(!document.hidden||rev==null){
   if(rev==null||(await call('/version')).rev!==rev){const data=await getDocs(q);rev=data._rev;if(!stopped)done(data)}
  }}catch(e){if(!stopped)fail?.(e)}
  finally{busy=false;if(!stopped)timer=setTimeout(poll,30000)}
 }
 poll();window.addEventListener('noble-committed',poll);document.addEventListener('visibilitychange',poll);
 return ()=>{stopped=true;clearTimeout(timer);window.removeEventListener('noble-committed',poll);document.removeEventListener('visibilitychange',poll)};
}
function transaction(){
 const reads=new Map(),ops=[],req=id(),read=collector();
 function add(ref,kind,d){
  const key=refKey(ref);
  if(!reads.has(key)&&versions.has(key)&&ref.c!=='logs')reads.set(key,[ref.c,ref.k,versions.get(key)]);
  ops.push({...ref,kind,d});return tx;
 }
 const tx={
  async get(ref){const s=await read(ref);reads.set(refKey(ref),[ref.c,ref.k,s._r]);return s},
  set:(r,d,o)=>add(r,o?.merge?'merge':'set',d),update:(r,d)=>add(r,'patch',d),delete:r=>add(r,'delete'),
  async commit(){
   if(!ops.length)return;
   const body={reads:[...reads.values()],ops,req};
   let resp=await commitOnce(body);
   if(resp.duplicate){
    const when=new Date(resp.duplicate.ts).toLocaleString('zh-CN',{timeZone:'Asia/Bangkok',hour12:false});
    const items=ops.filter(x=>x.c==='logs'&&x.d?.plan);
    const total=items.reduce((s,x)=>s+Math.round(+x.d.qty*10000),0)/10000;
    if(!confirm('疑似重复出货！'+items[0].d.customerName+'，共 '+total+' 箱。\n上次出库 '+when+'（泰国时间）。\n同一批货确认再扣一次？重复粘贴请取消。'))throw Error('已取消，本次未扣货');
    resp=await commitOnce({...body,confirm:resp.duplicate});
   }
   if(!resp.rev)throw Error('请刷新核对是否成功，勿重复提交');
   for(const x of ops)versions.set(refKey(x),x.kind==='delete'?-1:resp.rev);
   window.dispatchEvent(new Event('noble-committed'));
  }
 };
 return tx;
}
export async function runTransaction(db,fn){const tx=transaction(),result=await fn(tx);await tx.commit();return result}
export const writeBatch=transaction;
export const setDoc=(r,d,o)=>transaction().set(r,d,o).commit(),updateDoc=(r,d)=>transaction().update(r,d).commit(),deleteDoc=r=>transaction().delete(r).commit();
export async function addDoc(c,d){const ref=doc(c);await setDoc(ref,d);return ref}
export async function sales(project,progress){
 const curr=doc(null,'salesSnapshot','current');
 const old=(await getDoc(curr)).data(),list=await getDocs(collection(null,'inventory'));
 const items=project(list.docs.map(s=>s.data()).filter(d=>!d.hidden));
 if(!items.length||items.length<(old?.count||0)*0.7)throw Error('可发布数量异常，已停止');
 const version=new Date().toISOString(),updatedAt=new Date(Date.parse(version)+28800000).toISOString().slice(0,19).replace('T',' ');
 const info={version,updatedAt,count:items.length};
 progress('正在保存 '+items.length+' 条业务员数据…');
 await setDoc(curr,{...info,items});return {...info,rows:list.size};
}



