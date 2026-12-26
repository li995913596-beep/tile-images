
import {db,auth} from './firebase.js';
import {where,collection,doc,getDocsFromServer,query,runTransaction,serverTimestamp} from 'https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js';
import {bill,refs,arrivalPlan,route,routeKeys,labels,ports,summary,differences} from './transit_arrival.js?v=1226p';

let loading=false;
async function editArrival(bl,containerNo='',refresh=()=>{}){
 if(loading||document.getElementById('arrivalEditor'))return;
 if(!auth.currentUser)return alert('请先登录');
 if(!bl||bl==='(无提单号)')return alert('缺少提单号，不能批量更新');
 loading=true;
 try{
  const blNo=bill(bl),scope={blNo,containerNo};
  const ref=collection(db,'in_transit');
  const condition=containerNo?where('containerNo','==',containerNo):where('blNo','in',refs(bl));
  const snap=await getDocsFromServer(query(ref,condition));
  const rows=snap.docs.map(d=>({...d.data(),id:d.id})).filter(r=>bill(r.blNo)===blNo);
  if(!rows.length||rows.length>450)throw Error('未找到明细或超过 450 行，请核实或分柜修改');
  const dialog=document.createElement('dialog');
  dialog.id='arrivalEditor';
  dialog.style.cssText='padding:20px;border:0;border-radius:14px;width:min(480px,94vw);box-sizing:border-box;color:#183344;max-height:90dvh;overflow:auto';
  dialog.innerHTML=`<form style="display:grid;gap:12px;min-width:0">
  <strong></strong><div style="font-size:13px;overflow-wrap:anywhere"></div>
  <div class="etaRows"></div>
  <label>来源 <input name="etaSource" required maxlength="100" list="etaSources" placeholder="选择或输入船公司官网等"></label>
  <datalist id="etaSources"><option>万海官网</option><option>KMTC官网</option><option>GSL官网</option></datalist>
  <small>只修改到港信息。时间按泰国当地时间，转港留空为直达。没有变化不写入。</small>
  <span role="alert" style="color:#b45309"></span>
  <div style="display:flex;gap:10px;justify-content:flex-end"><button type="button">取消</button><button type="submit" style="background:#087969;color:white">保存到港信息</button></div></form>`;
  const form=dialog.querySelector('form'),field=name=>form.elements.namedItem(name);
  const containers=new Set(rows.map(r=>r.containerNo));
  const target=blNo+' · '+(containerNo?'仅柜 '+containerNo:'整票 '+containers.size+' 柜')+' · '+rows.length+' 行';
  form.querySelector('strong').textContent=target;
  const mismatch=differences(rows);
  const info=form.querySelector('div');
  info.textContent=summary(rows)+(mismatch.length?'。整票统一会覆盖原差异，也可取消后分柜修改。':'');
  if(mismatch.length||rows.some(r=>r.status==='已入库'||r.status==='取消'))info.style.color='#a9430b';
  const history=rows.filter(r=>['已入库','取消'].includes(r.status)).length;
  if(history)info.textContent+=' 含 '+history+' 条历史明细，状态保持不变。';
  const grid=form.querySelector('.etaRows');
  grid.style.cssText='display:grid;gap:10px';
  const inputs={};
  routeKeys.forEach((k,i)=>{
   const label=document.createElement('label'),input=document.createElement('input');
   const mixed=mismatch.includes(labels[i]),val=mixed?'':route(rows[0])[k];
   label.textContent=labels[i]+(mixed?'（原值不一致）':'');
   input.type=['date','time','text','text'][i];input.name=k;input.value=val;
   if(i===2){
    const select=document.createElement('select');
    select.setAttribute('aria-label','选择到港港口');
    select.add(new Option('未填',''));ports.forEach(p=>select.add(new Option(p,p)));
    select.add(new Option('其他港口（自定义）','custom'));
    select.value=!val?'':ports.includes(val)?val:'custom';
    const sync=()=>{
     input.hidden=select.value!=='custom';input.required=!input.hidden;
     input.value=input.hidden?select.value:(ports.includes(input.value)?'':input.value)
    };
    sync();select.onchange=sync;label.append(select);input.placeholder='请输入目的港';
   }
   if(i===3)input.placeholder='直达留空，如高雄、香港';
   inputs[k]=input;label.append(input);grid.append(label);
  });
  form.querySelectorAll('input,select').forEach(el=>el.style.cssText='width:100%;box-sizing:border-box;padding:9px;margin:4px 0 0;border:1px solid #cbd5e1;border-radius:7px');
  const button=form.querySelector('[type=submit]'),cancel=form.querySelector('button'),message=form.querySelector('[role=alert]');
  cancel.onclick=()=>dialog.close();
  dialog.oncancel=e=>{if(button.disabled)e.preventDefault()};
  dialog.onclose=()=>dialog.remove();
  form.onsubmit=async e=>{
   e.preventDefault();if(button.disabled)return;
   try{
    const values=Object.fromEntries(routeKeys.map(k=>[k,inputs[k].value]));
    const plan=arrivalPlan(rows,scope,values,field('etaSource').value,serverTimestamp(),auth.currentUser.uid);
    if(!plan.ids.length){message.textContent='到港信息没有变化，无需保存。';return}
    if(!confirm(target+'\n'+plan.log.description+'\n来源：'+plan.patch.etaSource+'\n确认更新 '+plan.ids.length+' 行？'))return;
    button.disabled=cancel.disabled=true;
    const logRef=doc(collection(db,'logs'));
    await runTransaction(db,async tx=>{
     const snapshots=await Promise.all(rows.map(r=>tx.get(doc(ref,r.id))));
     snapshots.forEach((d,i)=>{
      const old=rows[i],now=d.data();
      if(!now||now.blNo!==old.blNo||now.containerNo!==old.containerNo||JSON.stringify(route(now))!==JSON.stringify(route(old))){
       throw Error('数据已变化，请关闭并重新打开后核对');
      }
     });
     for(const id of plan.ids)tx.update(doc(ref,id),plan.patch);
     tx.set(logRef,plan.log);
    });
    dialog.close();
    refresh(plan.ids,{...plan.patch,etaUpdatedAt:new Date()});
    alert('已更新 '+plan.ids.length+' 条到港信息，已记录日志。');
   }catch(err){message.textContent=err.message;button.disabled=cancel.disabled=false}
  };
  document.body.append(dialog);dialog.showModal()
 }catch(err){alert('未能读取该票到港信息：'+err.message)}
 finally{loading=false}
}

export { editArrival };
