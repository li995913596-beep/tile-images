import {searchStock} from './admin_lookup.js?v=2612ops';
import {db,auth} from './firebase.js';
import {collection,getDocsFromServer,query,where,orderBy,limit} from 'https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js';
import {onAuthStateChanged} from 'https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js';
import {at,val,read,guard,submit,newToken} from './stock_store.js?v=2612v2';
import {balances,key,round,check,quantity} from './stock_engine.js';
import {truck,truckPaste,addLine,countLine,returnLine,remaining} from './stock_v2.js?v=2612v2';
import {transitRows} from './stock_transit_store.js';

const esc=x=>String(x??'').replace(/[<>&"']/g,s=>'&#'+s.charCodeAt(0)+';');
const fmt=n=>round(n).toLocaleString('zh-CN',{maximumFractionDigits:4});
const dateTime=s=>s?.toDate?.().toLocaleString('zh-CN',{hour12:false})||'';
const table=(header,rows)=>`<div class="vScroll"><table><thead><tr>${header.split(' ').map(x=>`<th>${x}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>`<tr>${row.map(x=>`<td>${x}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
const whSelect=id=>`<select id="${id}" aria-label="收货仓库">${at('moveTo').innerHTML}</select>`;
const docs=async(name,...terms)=>(await getDocsFromServer(query(collection(db,name),...terms))).docs.map(r=>({id:r.id,data:r.data()}));
const names=code=>[...new Set([code,code.toLowerCase(),code.toUpperCase()])];
let supply=[];

const menu=at('vSidebar');
at('vMenu').onclick=()=>menu.classList.add('opened');
at('vShade').onclick=()=>menu.classList.remove('opened');
at('vDate').textContent=new Date().toLocaleDateString('zh-CN',{weekday:'short',year:'numeric',month:'short',day:'numeric'});
window.addEventListener('admin-tab',({detail:name})=>{
 const nav=menu.querySelectorAll('[data-page]');
 for(const el of nav){
  el.classList.toggle('active',el.dataset.page===name);
  if(el.dataset.page===name)at('vTitle').textContent=el.textContent;
 }
 menu.classList.remove('opened');
 window.scrollTo(0,0);
});
document.addEventListener('keydown',e=>{
 if(e.key==='Escape')menu.classList.remove('opened');
 if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'&&auth.currentUser){
  e.preventDefault();at('vQuery').focus();
 }
});
const activity=logs=>{
 at('vActivity').innerHTML=logs.length?table('时间 操作 编号 色号 仓库 箱数 可售变动 留货变动',logs.map(l=>[
  esc(dateTime(l.timestamp)||'本次'),esc(l.source||l.type),esc(l.code||l.blNo),esc(l.color),esc(l.warehouse),esc(l.qty),
  ...['free','held'].map(k=>l.before&&l.after?`${fmt(l.before[k])} → ${fmt(l.after[k])}`:'—')
 ])):'暂无操作';
};
let revision=0;
function invalidate(){
 revision++;
 supply=[];at('vSupplyRows').replaceChildren();
 for(let j=0;j<4;j++)at('vMetric'+j).textContent='—';
 at('vWhen').textContent='按需加载';
 for(const id of ['stock','count','back'])at(id+'Results').replaceChildren();
}
window.addEventListener('inventory-changed',({detail})=>{invalidate();activity(detail)});
at('vRefresh').onclick=async()=>{
 const v=revision;
 try{
  at('vRefresh').disabled=true;
  at('vWhen').textContent='正在核对…';
  const [batches,ships]=await Promise.all([docs('inventory'),transitRows()]);
  if(v!==revision)return;
  const sum=[0,0,0,0];
  for(const {data} of batches){
   if(data.hidden)continue;
   const b=balances(data);
   sum[0]+=b.total;sum[1]+=b.free;sum[2]+=b.held;
  }
  ships.forEach(r=>{const d=r.data();if(!d.receiptId&&!d.inboundWarehouse)sum[3]+=quantity(d.qty,true)});
  sum.forEach((n,i)=>at('vMetric'+i).textContent=fmt(n));
  at('vWhen').textContent='更新于 '+new Date().toLocaleTimeString('zh-CN');
 }catch(e){invalidate();at('vWhen').textContent='未能汇总 · '+e.message}
 finally{at('vRefresh').disabled=false}
};
at('vRecent').onclick=async()=>{
 const v=revision;
 try{
  const logs=await docs('logs',orderBy('timestamp','desc'),limit(10));
  if(v===revision)activity(logs.map(x=>x.data));
 }catch(e){at('vActivity').textContent=e.message}
};
function searchForm(area,target,note){
 at(target).innerHTML=`<p>${note}</p><form class="vLine" id="${area}Lookup"><input required placeholder="${area==='back'?'输入全部或部分商品编号':'编号、色号、规格或仓库'}" id="${area}Code"><button>查询</button></form><div id="${area}Results"></div>`;
 at(area+'Lookup').onsubmit=async e=>{
  e.preventDefault();
  const code=val(area+'Code'),out=at(area+'Results'),v=revision;
  if(!code)return;
  out.textContent='查询中…';
  try{
   const back=area==='back';
   const matches=await searchStock(code);
   if(v!==revision||val(area+'Code')!==code)return;
   if(back){
    const codes=[...new Set([...names(code),...matches.map(r=>r.data.code).filter(c=>c.toLowerCase().includes(code.toLowerCase()))])];
    check(codes.length<=30,'匹配编号过多，请多输入几位');
    const sales=await docs('logs',where('code','in',codes),where('type','==','出库'));
    if(v===revision&&val(area+'Code')===code)showSales(out,sales);
    return;
   }
   const rows=matches.filter(r=>!r.data.hidden);
   if(!rows.length){out.textContent='无匹配库存';return}
   const counting=area==='count';
   out.innerHTML=table('编号 规格 色号 仓库 实际 留货 可售 '+(counting?'实盘总箱数 差异原因 操作':'客户留货'),rows.map(({data:d},i)=>{
    const b=balances(d);
    return [esc(d.code),esc(d.spec),esc(d.color),esc(d.warehouse),fmt(b.total),fmt(b.held),`<b>${fmt(b.free)}</b>`,
    ...counting?[`<input id="actual${i}" aria-label="实盘总箱数" type="number" step="0.0001" min="0">`,`<input id="reason${i}" placeholder="填写原因">`,`<button>核对</button>`]:
    [(d.reservedList||[]).map(r=>esc(r.customer)+' × '+fmt(r.qty??r.quantity)).join('<br>')||'—']];
   }));
   out.querySelectorAll('button').forEach((b,i)=>b.onclick=()=>guard(async()=>{
    const line=countLine(rows[i].id,rows[i].data,val('actual'+i),val('reason'+i));
    if(await submit([line],{title:'实盘含留货 · 留货不变'}))alert('盘点完成');
   }));
  }catch(err){out.textContent=err.message}
 };
 at(area+'Code').oninput=()=>at(area+'Results').replaceChildren();
}
searchForm('stock','tab_stock','支持部分编号，如输入 3610。实际库存 = 可售库存 + 客户留货。按仓库、色号分别显示，单位为箱。');
searchForm('count','tab_count','填写仓库实点总箱数，含客户留货。仅调整可售，低于留货时停止。');
searchForm('back','vBack','输入完整或部分编号查原出库，按客户、日期、仓库选择。仅登记实际收到的完好退砖，旧退货需先查历史日志。');
at('vFind').onsubmit=e=>{
 e.preventDefault();
 if(!val('vQuery'))return;
 window.showTab('stock');
 at('stockCode').value=val('vQuery');at('stockLookup').requestSubmit();
};
function showSales(out,matches){
 const rows=matches.filter(r=>!r.data.undone&&!r.data.hidden&&remaining(r.data)>0).sort((a,b)=>(b.data.timestamp?.seconds||0)-(a.data.timestamp?.seconds||0));
 if(!rows.length){out.textContent='没有可退的出库记录';return}
 out.innerHTML=table('出库时间 客户 编号 色号 原仓 出库 可退 退入仓 退回箱数 操作',rows.map(({data:d},i)=>[
  esc(dateTime(d.timestamp)),esc(d.customer||d.customerName||'未填'),esc(d.code),esc(d.color),esc(d.warehouse),fmt(d.qty),fmt(remaining(d)),whSelect('backWh'+i),
  `<input aria-label="退回箱数" type="number" min="0.0001" step="0.0001" id="backQty${i}">`,'<button>核对</button>'
 ]));
 out.querySelectorAll('button').forEach((b,i)=>b.onclick=()=>guard(async()=>{
  const sale=rows[i],warehouse=val('backWh'+i),qty=val('backQty'+i);
  check(warehouse,'请选择退入仓');
  const expected=await read(key({...sale.data,warehouse}));
  const line=returnLine(sale,expected,warehouse,qty);
  if(await submit([line],{sale,title:'核对退货 · 原出库 '+dateTime(sale.data.timestamp)+' '+sale.data.warehouse+' 仓 · 留货不变'}))alert('退货入库完成');
 }));
}

const modes=document.querySelectorAll('[data-receive]');
modes.forEach(btn=>btn.onclick=()=>{
 for(const b of modes){
  b.classList.toggle('active',b===btn);
  at('v'+b.dataset.receive).hidden=b!==btn;
 }
});
modes[0].click();
at('vSeaOpen').onclick=()=>{
 window.showTab('transit');
 at('inbound_container').scrollIntoView({block:'center'});
};
at('vTruck').innerHTML=`
<div class="vLine">收货仓库 ${whSelect('truckWh')}<span>整车同仓 · 同编号不同色号分行填</span></div>
<details><summary>从 Excel 批量粘贴</summary>
<textarea id="excelRows" placeholder="编号　规格　色号　箱数（四列）"></textarea><button id="readRows">添加到下方</button></details>
<div id="truckBody"></div><div class="vLine"><button id="truckMore">＋ 增加一行</button><b id="truckSum"></b><button id="truckSave">核对整车</button></div>`;
const body=at('truckBody'),fields=['code','spec','color','qty'];
let ticket='';
function truckValues(){
 return [...body.children].map(row=>Object.fromEntries(fields.map((k,i)=>[k,row.children[i].querySelector('input').value.trim()])));
}
function updateTotal(){
 const values=truckValues();
 at('truckSum').textContent=values.length+' 行 · '+fmt(values.reduce((s,r)=>s+(Number(r.qty)||0),0))+' 箱';
}
function appendTruck(data={}){
 const item=document.createElement('div');
 item.className='vRow';
 item.innerHTML=fields.map((k,i)=>`<label>${['编号','规格','色号','箱数'][i]}<input maxlength="64" ${i===3?'type="number" step="0.0001" min="0.0001"':''} value="${esc(data[k])}" placeholder="${['瓷砖编号','600×600','批次色号','0'][i]}"></label>`).join('')+'<button aria-label="移除此行">移除</button>';
 const remove=item.querySelector('button');
 const [code,spec,color,qty]=item.querySelectorAll('input');
 const find=document.createElement('button');
 find.type='button';find.textContent='查编号';
 const label=code.parentElement;
 label.append(find);
 find.style.cssText='padding:2px 8px;color:#047966;background:#e6f7f1';
 label.insertBefore(find,code);
 const select=document.createElement('select');
 select.setAttribute('aria-label','选择陆运商品');select.hidden=true;
 select.style.cssText='grid-column:1/-1;width:100%';
 item.append(select);
 let candidates=[],version=0;
 function clearChoices(){version++;select.hidden=true;select.replaceChildren();candidates=[]}
 for(const field of [code,spec,color])field.oninput=clearChoices;
 find.onclick=async()=>{
  clearChoices();
  const v=version,raw=code.value.trim(),warehouse=val('truckWh');
  if(!warehouse)return alert('请先选择收货仓库');
  if(!raw)return code.focus();
  try{
   const list=await searchStock(raw);
   if(v!==version||!item.isConnected||val('truckWh')!==warehouse)return;
   candidates=list.filter(r=>String(r.data.warehouse).toLowerCase()===warehouse);
   if(!candidates.length)return alert('收货仓未找到匹配批次。新批次请填写完整编号、规格和色号。');
   select.add(new Option('请选择收货批次（'+candidates.length+' 条）',''));
   candidates.forEach(({data:d},i)=>select.add(new Option([d.code,d.spec,'色号 '+d.color,warehouse+' 仓','可售 '+d.stock].join(' · '),String(i))));
   select.hidden=false;select.focus();
  }catch(e){if(v===version)alert(e.message)}
 };
 code.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();find.click()}};
 select.onchange=()=>{
  if(!select.value)return;
  const d=candidates[Number(select.value)].data;
  if(String(d.warehouse).toLowerCase()!==val('truckWh'))return clearChoices();
  code.value=d.code;spec.value=d.spec||'';color.value=d.color||'';
  item.dataset.chosen=val('truckWh');
  clearChoices();qty.focus();
 };
 remove.onclick=()=>{item.remove();if(!body.children.length)appendTruck();updateTotal()};
 body.append(item);
 return item.querySelector('input');
}
function clearTruck(){
 body.replaceChildren();appendTruck();updateTotal();at('excelRows').value='';at('truckWh').value='';ticket='';
}
clearTruck();
body.oninput=updateTotal;
at('truckWh').onchange=()=>{
 const last=body.querySelector('[data-chosen]')?.dataset.chosen;
 if(last&&last!==val('truckWh')&&!confirm('收货仓已更改，整车将按新仓重新核对。保留已填明细继续？')){
  at('truckWh').value=last;return;
 }
 for(const row of body.children){
  row.querySelector('input').oninput();
  delete row.dataset.chosen;
 }
};
at('truckMore').onclick=()=>{appendTruck().focus();updateTotal()};
body.onkeydown=e=>{
 if(e.key==='Enter'&&!e.isComposing&&e.target.type==='number'){e.preventDefault();at('truckMore').click()}
};
function pasteRows(text){
 try{
  const rows=truckPaste(text);
  const empty=truckValues().every(x=>Object.values(x).every(v=>!v));
  check(rows.length+(empty?0:body.children.length)<=200,'一车最多 200 行');
  if(empty)body.replaceChildren();
  rows.forEach(appendTruck);at('excelRows').value='';updateTotal();
 }catch(e){alert(e.message)}
}
at('readRows').onclick=()=>pasteRows(at('excelRows').value);
body.onpaste=e=>{
 const text=e.clipboardData.getData('text/plain');
 if(text.includes('\t')){e.preventDefault();pasteRows(text)}
};
at('truckSave').onclick=()=>guard(async()=>{
 const panel=at('vTruck');
 const values=truckValues();
 if(values.length>1&&Object.values(values.at(-1)).every(x=>!x))values.pop();
 check(!body.querySelector('select:not([hidden])'),'请先选中完整收货批次');
 const batch=truck(values,val('truckWh'));
 ticket ||= newToken();
 panel.inert=true;
 try{
  const lines=[];
  for(let i=0;i<batch.length;i+=15){
   lines.push(...await Promise.all(batch.slice(i,i+15).map(async row=>addLine(row,await read(row.id)))));
  }
  check(panel.isConnected&&ticket,'请重新登录并核对整车');
  const added=lines.filter(l=>!l.expected);
  for(const line of added){
   const code=line.apply(null).next.code;
   if(/^\d+$/.test(code)){
    const candidates=await searchStock(code);
    check(!candidates.some(r=>r.data.code!==code&&r.data.code.toLowerCase().includes(code))||candidates.some(r=>r.data.code===code),
      code+' 匹配其他编号，请点击查编号选择，或输入完整编号');
   }
  }
  if(added.length){
   const codes=added.map(l=>{const d=l.apply(null).next;return [d.code,d.spec,d.color,d.warehouse].join(' / ')}).join('\n');
   if(!confirm('以下是新库存批次，请确认输入的是完整编号、色号和收货仓，不是搜索简写。\n'+codes+'\n确认新增这些批次？'))return;
  }
  if(await submit(lines,{token:ticket,title:'陆运入库 · '+lines.length+' 行 · '+fmt(lines.reduce((n,l)=>n+l.qty,0))+' 箱'})){
   clearTruck();alert('整车入库完成');
  }
 }finally{panel.inert=false}
});
onAuthStateChanged(auth,user=>{
 if(!user){
  invalidate();clearTruck();at('vActivity').textContent='暂无本次操作';
  menu.classList.remove('opened');
  for(const id of ['stockCode','backCode','countCode','vQuery','vSupplyCode'])at(id).value='';
 }
});
function showSupply(){
 const filter=val('vSupplyCode').toUpperCase();
 const rows=supply.filter(r=>r.code.toUpperCase().includes(filter));
 at('vSupplyRows').innerHTML=table('编号 近14天出库 同期退货 实际库存 留货 可售库存 在途数量 可售天数',rows.map(r=>[
  esc(r.code),...[r.sales,r.returns,r.free+r.held,r.held,r.free,r.transit].map(fmt),
  r.sales>r.returns?Math.floor(14*r.free/(r.sales-r.returns))+' 天':'—'
 ]));
}
at('vSupplyCode').oninput=()=>{if(supply.length)showSupply()};
at('vSupply').onclick=async()=>{
 const v=revision;
 try{
  at('vSupply').disabled=true;at('vSupplyRows').textContent='正在核对库存、在途与出退货…';
  const [stock,ships,logs]=await Promise.all([docs('inventory'),transitRows(),
   docs('logs',where('timestamp','>=',new Date(Date.now()-14*86400000)))]);
  if(v!==revision)return;
  const map=new Map();
  const group=d=>{
   const code=String(d.code||'').trim();
   check(code,'商品缺少编号，请核对');
   if(!map.has(code))map.set(code,{code,free:0,held:0,sales:0,returns:0,transit:0});
   return map.get(code);
  };
  for(const {data:d} of stock){
   if(d.hidden)continue;
   const b=balances(d),r=group(d);
   r.free+=b.free;r.held+=b.held;
  }
  ships.forEach(row=>{
   const d=row.data();
   if(!d.receiptId&&!d.inboundWarehouse)group(d).transit+=quantity(d.qty,true);
  });
  for(const {data:d} of logs){
   if(d.undone)continue;
   if(d.type==='出库')group(d).sales+=quantity(d.qty,true);
   if(d.type==='入库'&&d.source==='客户退货入库')group(d).returns+=quantity(d.qty,true);
  }
  supply=[...map.values()].sort((a,b)=>b.sales-a.sales);showSupply();
 }catch(e){supply=[];at('vSupplyRows').textContent='未能完成汇总 · '+e.message}
 finally{at('vSupply').disabled=false}
};
