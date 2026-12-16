import {db} from './firebase.js';
import {collection,query,where,getDocsFromServer,runTransaction,doc,serverTimestamp} from 'https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js';
import {check} from './stock_engine.js';
import {manifestKeys} from './stock_receipts.js';
let active;
export function transitRows(all=false) {
  const ref=collection(db,'in_transit');
  if (all) return getDocsFromServer(ref);
  if(!active) {
    active=getDocsFromServer(query(ref,where('status','in',['在途','已到港','待入库','未入库'])));
    active.finally(()=>{active=null;}).catch(()=>{});
  }
  return active;
}
export async function saveManifest(lines) {
  check(lines.length<=450,'装箱单过大，请按柜分开导入');
  const ids=await Promise.all(manifestKeys(lines).map(async value=>{
    const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
    return 'row-'+Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
  }));
  const refs=ids.map(id=>doc(db,'in_transit',id));
  await runTransaction(db,async tx=>{
    const docs=await Promise.all(refs.map(ref=>tx.get(ref)));
    check(!docs.some(d=>d.exists()),'存在已导入的装箱明细，整批未写入。请核对柜号，单独处理新增行。');
    refs.forEach((ref,i)=>tx.set(ref,{...lines[i],createdAt:serverTimestamp(),updatedAt:serverTimestamp()}));
  });
}
