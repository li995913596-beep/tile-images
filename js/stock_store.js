import {db,auth} from './firebase.js?v=safe29';
import {collection,doc,getDocFromServer,runTransaction,serverTimestamp} from './d1_store.js?v=safe29';
import {returnPatch} from './stock_v2.js?v=safe29';
import {check} from './stock_engine.js?v=safe29';
import {prepare,writeBatchState} from './stock_batch.js?v=safe29';

export const newToken = () => doc(collection(db,'logs')).id;
export const read = async (id,table='inventory') => (await getDocFromServer(doc(db,table,id))).data() ?? null;
export const at = id => document.getElementById(id);
export const val = id => at(id)?.value.trim() || '';
export const seen = new Map();
export function remember(area,id,item) { seen.set(area+':'+id,item); }
export function displayed(area,id) {
  const d=seen.get(area+':'+id);
  check(d,'请重新查询后再操作');
  return d;
}

export async function guard(fn) {
  const button=document.activeElement?.closest?.('button');
  if(button?.dataset.saving)return;
  if(button)button.dataset.saving='1';

  try { return await fn(); }
  catch(e) {
    const quota=e.code==='resource-exhausted'||/quota exceeded/i.test(e.message);
    if(e.busy)return alert(e.message);
    if(e.refused)return alert('服务器拒绝了本次请求，未提交。\n'+e.message);
    if(e.validation)return alert('校验未通过，未提交。\n'+e.message);
    if(e.message==='已取消，本次未扣货')return alert(e.message);
    alert(quota ? '数据库 额度不足，无法确认操作结果。请勿重复提交。额度恢复后请先核对库存和日志。' :
      '未确认完成，请先核对库存与日志，勿重复操作。\n'+e.message);
  }
  finally{if(button)delete button.dataset.saving}
}
export async function submit(lines,{title='请核对数量',token=newToken(),undo=null,sale=null,approve}={}) {
  check(auth.currentUser,'请先登录');
  const actor=auth.currentUser.uid;
  check(!undo?.data?.returnOf&&!undo?.data?.customerReturnQty,'已关联退货，请核对原出库，不可单独撤销');
  const batch=prepare(lines,token);
  check(Boolean(sale)===batch.logs.some(l=>!!l.returnOf),'请核对原出库');
  const ok=approve ? await approve(batch) : await review(title,batch.summary,'确认提交 '+lines.length+' 条');
  if(!ok) return false;
  check(auth.currentUser?.uid===actor,"登录已改变，请重新操作");
  await runTransaction(db,async tx=>{
    const ref=(table,id)=>doc(db,table,id);
    const source=sale&&ref('logs',sale.id);
    const patch=sale&&returnPatch((await tx.get(source)).data(),sale,batch.logs);
    await writeBatchState({
      read:async (t,id)=>(await tx.get(ref(t,id))).data() ?? null,
      put:(t,id,d)=>tx.set(ref(t,id),d),
      patch:(t,id,d)=>tx.update(ref(t,id),d),
      remove:(t,id)=>tx.delete(ref(t,id))
    },batch,undo,serverTimestamp());
    if(source)tx.update(source,patch);
  });
  for(const k of seen.keys()) if(batch.originals.has(k.slice(k.indexOf(':')+1))) seen.delete(k);
  window.dispatchEvent(new CustomEvent('inventory-changed',{detail:batch.logs}));
  return true;
}

export function review(title, body, action) {
  return new Promise(resolve=>{
    if(document.querySelector('dialog.safe[open]'))return resolve(false);
    const box=document.createElement('dialog');
    box.className='safe';
    box.innerHTML='<h3></h3><pre></pre><form method="dialog" class="line"><button value="no" autofocus class="secondary">取消</button><button value="yes"></button></form>';
    box.querySelector('h3').textContent=title;
    box.querySelector('pre').textContent=body;
    box.querySelector('[value=yes]').textContent=action;
    box.onclose=()=>{ box.remove(); resolve(box.returnValue==='yes'); };
    document.body.append(box);
    box.showModal();
  });
}
