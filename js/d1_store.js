// Pick exactly one data source on page load. Never retry a write against the other store.
const mode=await fetch('https://noble-inventory-live.noble-kyson.workers.dev/health',{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(12000)}).then(async r=>{if(!r.ok)throw Error('数据库状态不可用');return (await r.json()).phase});
if(!['verify','live','frozen'].includes(mode))throw Error('数据库切换中，请稍后刷新');
export const usingD1=mode!=='verify';
const dbAPI=usingD1?await import('./d1_client.js?v=safe29'):await import('https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js');
export const {Timestamp,addDoc,collection,deleteDoc,doc,getDoc,getDocFromServer,getDocs,getDocsFromServer,getFirestore,limit,onSnapshot,orderBy,query,runTransaction,serverTimestamp,setDoc,startAfter,updateDoc,where,writeBatch,sales}=dbAPI;
