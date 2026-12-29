import {searchStock} from './admin_lookup.js?v=safe29';
import {at as $,val,guard,submit,newToken,review} from './stock_store.js?v=safe29';
import {check,quantity,balances,rowsOf,round} from './stock_engine.js?v=safe29';
import {parsePlan,exact,pick,validatePlan,planDeductions} from './stock_plan.js?v=safe29';
function esc(s){
  var t = String(s == null ? "" : s);
  var amp = String.fromCharCode(38);
  t = t.split(amp).join(amp + "amp;");
  t = t.split('"').join(amp + "quot;");
  t = t.split("<").join(amp + "lt;");
  t = t.split(">").join(amp + "gt;");
  return t;
}
function switchOutMode(mode){
  var single = $("outPanelSingle");
  var plan = $("outPanelPlan");
  var b1 = $("outModeSingle");
  var b2 = $("outModePlan");
  if(!single || !plan) return;
  if(mode === "plan"){
    single.style.display = "none";
    plan.style.display = "block";
    if(b1){ b1.style.background = "#eef3f8"; b1.style.color = "#2c3e50"; }
    if(b2){ b2.style.background = "#0f766e"; b2.style.color = "#fff"; }
  } else {
    single.style.display = "block";
    plan.style.display = "none";
    if(b1){ b1.style.background = "#2f7dd1"; b1.style.color = "#fff"; }
    if(b2){ b2.style.background = "#eef3f8"; b2.style.color = "#2c3e50"; }
  }
}


let rows=[], original='', token='';
let previewSerial=0, inFlight=null, pasteTimer, submitting=false;
function cancelPreview(){
  clearTimeout(pasteTimer);pasteTimer=null;
  ++previewSerial;
  inFlight=null;
  const btn=$('opf_btn_parse');
  if(btn){btn.disabled=submitting;btn.textContent='识别预览'}
}
async function lookupOnly(code){
  let timer;
  try{
    return await Promise.race([searchStock(code),new Promise((_,reject)=>{
      timer=setTimeout(()=>reject(new Error('查询超时，请重新识别')),15000);
    })]);
  }finally{clearTimeout(timer)}
}
function showReadError(e){
  const why=e.code==='resource-exhausted'||/quota exceeded/i.test(e.message)?'查询额度不足，请稍后再试':e.message;
  alert('未能完成预览，本次识别未扣货。\n'+why);
}
const selected=row=>row.candidates.find(c=>c.id===row.id)?.data;
const changed=(row,d)=>!d||!exact(row.item,d)||+row.qty!==+row.item.qty;
const nameKey=s=>String(s||'').trim();
// Check the chosen hold against its original owner. Keep the recipient on the shipment.
function paramsFor(row,customer) {
  const {index,first}=row;
  const owner=index<0 ? customer : selected(row)?.reservedList?.[index]?.customer;
  return {qty:quantity(row.qty),index,first,customer:owner};
}
async function approvePlan({logs,summary}) {
  const cross=logs.filter(l=>l.fromReserve>0 && nameKey(l.reserveCustomer)!==nameKey(l.customerName));
  if(!cross.length) return review('核对整单出库',summary,'确认提交 '+logs.length+' 条');
  const detail=cross.map(l=>[
    '第 '+(l.sequence+1)+' 行 · '+[l.code,l.spec,'色号 '+(l.color||'无'),l.warehouse].filter(Boolean).join(' / '),
    '从「'+l.reserveCustomer+'」的留货 #'+(rows[l.sequence].index+1)+' 扣 '+l.fromReserve+' 箱',
    '出给「'+l.customerName+'」共 '+l.qty+' 箱'+(l.fromFree?'（含可售 '+l.fromFree+' 箱）':'')
  ].join('\n')).join('\n\n');
  if(!await review('核对整单出库',summary,'下一步，核对留货')) return false;
  return review('二次确认 · 出货客户与留货客户不同',detail+'\n\n取消则整单不出库。','确认扣留货并出库');
}
function stockText(d) {
  const {free,held}=balances(d);
  return [d.warehouse,d.code,d.color||'无色号',d.spec,'可售 '+free,'留货 '+held].join(' / ');
}
function totals() {
  const deduct=planDeductions(), remaining=new Map(), customer=val('opf_customer');
  let count=0, total=0;
  rows.forEach((row,i)=>{
    const tr=$('opf_line_'+i), d=selected(row);
    const mismatch=changed(row,d);
    const extra=$('opf_note_'+i);
    extra.hidden=!mismatch;
    extra.querySelector('label').hidden=!d;
    extra.querySelector('input').checked=!!row.confirmed;
    let err='',split='';
    try {
      const p=paramsFor(row,customer);
      total=round(total+p.qty);
      check(d,'请选择库存');
      const stock=remaining.get(row.id)||d;
      const result=deduct(row.id,stock,p,'preview-'+i);
      remaining.set(row.id,result.next);
      const {fromFree,fromReserve}=result.extra;
      split=[fromFree?'可售 '+fromFree:'',fromReserve?'留货 '+fromReserve:''].filter(Boolean).join(' + ');
      if(fromReserve&&nameKey(p.customer)!==nameKey(customer))split+='（扣「'+p.customer+'」留货，需二次确认）';
      if(mismatch&&!row.confirmed) err='请核对差异';
    } catch(e) {err=e.message;}
    if(err) count++;
    const info=tr.querySelector('.opf-split');
    info.textContent=err||split;
    tr.classList.toggle('attention',!!err);
  });
  $('opf_summary').textContent=rows.length+' 行，合计 '+total+' 箱'+(count?'，'+count+' 行待核对':'');
  $('opf_btn_confirm').disabled=!rows.length||!!count||!customer||original!==val('opf_text');
  if(rows.length&&!customer) $('opf_summary').textContent+='，请填写客户';
}
function render() {
  const box=$('opf_preview');
  $('opf_details').hidden=!rows.length;
  box.innerHTML='<table><thead><tr><th>编号</th><th>色号</th><th>计划数</th><th>仓库</th>'+
    '<th>可售 / 留货</th><th>动用留货</th><th>出库数</th><th>怎么扣</th><th></th></tr></thead><tbody></tbody></table>';
  const body=box.querySelector('tbody');
  rows.forEach((row,i)=>{
    const it=row.item, d=selected(row), stock=balances(d);
    const tr=body.insertRow();
    tr.id='opf_line_'+i;
    tr.innerHTML='<td><b></b><small></small></td><td class="opf-color"></td><td></td>'+
      '<td><select aria-label="选择库存"></select><button class="lookup" type="button">换编号</button></td>'+
      '<td></td><td><select aria-label="留货来源"></select></td>'+
      '<td><input aria-label="出库箱数" type="number" min="0.0001" step="0.0001"></td>'+
      '<td class="opf-split"></td><td><button class="remove" type="button">删</button></td>';
    tr.querySelector('b').textContent=d?.code||it.code;
    tr.querySelector('small').textContent=d?.spec||it.spec||'';
    tr.cells[1].textContent=d?(d.color||'无色号'):(it.color||'—');
    tr.cells[2].textContent=it.qty;
    tr.cells[4].textContent=d?stock.free+' / '+stock.held:'—';
    const [inv,held]=tr.querySelectorAll('select');
    inv.add(new Option('请选择',''));
    row.candidates.forEach(c=>inv.add(new Option(stockText(c.data),c.id)));
    inv.value=row.id;
    const compact=()=>{
      for(const o of inv.options) if(o.value&&o.selected&&d) o.textContent=String(d.warehouse).toUpperCase();
    };
    const expand=()=>row.candidates.forEach((c,n)=>{inv.options[n+1].textContent=stockText(c.data);});
    inv.onfocus=inv.onpointerdown=expand;
    inv.onblur=compact;
    if(d){inv.title=stockText(d);compact();}
    const reset=id=>{Object.assign(row,{id,index:-1,first:false,confirmed:false});render();};
    inv.onchange=()=>reset(inv.value);
    const lookup=tr.querySelector('.lookup');
    lookup.onclick=async()=>{
      if(lookup.disabled||submitting)return;
      const serial=previewSerial;
      lookup.disabled=true;
      try{
      const code=prompt('输入部分编号、色号、规格或仓库',it.code);
      if(!code?.trim()) return;
      const list=await lookupOnly(code.trim());
      if(serial!==previewSerial||!rows.includes(row)||submitting||!lookup.isConnected)return;
      check(list.length,'未找到该编号，已保留原选择');
      row.candidates=list;
      reset('');
      }catch(e){if(serial===previewSerial)showReadError(e)}
      finally{lookup.disabled=false}
    };
    held.add(new Option('仅可售','-1'));
    const holds=d?rowsOf(d,'preview'):[];
    holds.forEach((r,j)=>{
      if(!r.qty) return;
      const own=nameKey(r.customer)&&nameKey(r.customer)===nameKey(val('opf_customer'));
      const desc=(r.customer||'无客户')+' '+r.qty+' 箱 #'+(j+1)+' '+String(r.at||'').slice(0,10);
      if(!nameKey(r.customer))return;
      const label=desc+(own?'':'（其他客户，扣用须二次确认）');
      held.add(new Option('先扣留货 · '+label,'held'+j));
      held.add(new Option('先扣可售 · '+label,'free'+j));
    });
    held.hidden=!stock.held;
    if(!stock.held) tr.cells[5].append('—');
    held.value=row.index<0?'-1':(row.first?'held':'free')+row.index;
    const note=document.createElement('small');
    tr.cells[5].append(note);
    const showHold=()=>{
      const r=holds[row.index];
      note.textContent=r ? r.customer+' · '+r.qty+' 箱 #'+(row.index+1) : '';
    };
    showHold();
    held.onchange=()=>{
      row.index=Number(held.value.replace(/^(held|free)/,''));
      row.first=held.value.startsWith('held');
      showHold();
      totals();
    };
    const extra=body.insertRow();
    extra.id='opf_note_'+i;
    extra.className='opf-note';
    const cell=extra.insertCell();cell.colSpan=9;
    cell.innerHTML='<span></span> <label><input type="checkbox"> 已核对差异，按上行出库</label>';
    cell.querySelector('span').textContent='原计划 '+[it.code,it.spec,it.color||'未填色号',it.warehouse||'未填仓库',it.qty+' 箱'].filter(Boolean).join(' / ')+(it.conflict?'（仓库冲突）':'');
    const confirmBox=cell.querySelector('input');
    confirmBox.onchange=()=>{row.confirmed=confirmBox.checked;totals();};
    const input=tr.querySelector('input');
    input.value=row.qty;
    input.oninput=()=>{row.qty=input.value;row.confirmed=false;totals();};
    tr.querySelector('.remove').onclick=()=>{
      if(confirm('只从本次出库移除 '+it.code+'？')){rows.splice(i,1);render();}
    };
  });
  totals();
}
// Preview is read-only. A paste and the button share one pending lookup.
window.opfParsePreview=()=>{
  clearTimeout(pasteTimer);pasteTimer=null;
  const text=val('opf_text');
  if(submitting)return;
  if(inFlight?.text===text)return inFlight.task;
  cancelPreview();
  const serial=previewSerial;
  const active=()=>serial===previewSerial&&val('opf_text')===text;
  original='';token='';rows=[];render();
  const btn=$('opf_btn_parse');
  btn.disabled=true;btn.textContent='识别中…';
  const task=Promise.resolve().then(async()=>{
    if(!active())return;
    const plan=parsePlan(text);
    check(plan.items.length,'没有识别到明细，请检查编号和数量');
    const cache=new Map(),pending=[];
    for(const item of plan.items){
      if(!cache.has(item.code))cache.set(item.code,await lookupOnly(item.code));
      if(!active())return;
      const candidates=cache.get(item.code);
      pending.push({item,candidates,id:pick(item,candidates),qty:item.qty,index:-1,first:false});
    }
    if(!active())return;
    for(const k of ['customer','pay','account'])$('opf_'+k).value=plan[k];
    original=text;token=newToken();rows=pending;render();
  }).catch(e=>{
    if(active()){rows=[];token='';original='';render();showReadError(e)}
  }).finally(()=>{if(serial===previewSerial)cancelPreview()});
  inFlight={text,task};
  return task;
};
window.opfConfirmOut=()=>guard(async()=>{
  check(!inFlight&&!submitting&&token,'请先完成识别预览');
  clearTimeout(pasteTimer);pasteTimer=null;
  submitting=true;
  const input=$('opf_text'),parse=$('opf_btn_parse'),confirm=$('opf_btn_confirm');
  input.readOnly=true;parse.disabled=confirm.disabled=true;
  try{
  check(original===val('opf_text') && rows.length,'请重新识别计划');
  const customer=val('opf_customer'), pay=val('opf_pay'), account=val('opf_account');
  check(customer,'请填写客户');
  const deduct=planDeductions();
  const lines=rows.map(row=>{
    const {id,data}=validatePlan(row), qty=quantity(row.qty);
    const params=paramsFor(row,customer);
    return {id,expected:data,qty,delta:-qty,type:'出库',customer:[customer,pay,account].filter(Boolean).join('，'),
      source:'计划出库',apply:(d,t)=>{
        const result=deduct(id,d,params,t);
        result.extra.plan=true;
        result.extra.customerName=customer;
        if(result.extra.fromReserve) result.extra.source='计划留货出库';
        return result;
      }};
  });
  if(await submit(lines,{token,approve:approvePlan})){
    rows=[];original='';token='';render();input.value='';alert('整单出库完成');
  }
  }finally{
    submitting=false;input.readOnly=false;parse.disabled=false;totals();
  }
});
function buildPlanPanelHtml(){
  return "<div style='padding:14px;border-radius:12px;background:#f0fdfa;border:1px solid #99f6e4;margin-bottom:12px;'>" +
    "<textarea id='opf_text' rows='4' placeholder='直接粘贴业务员在微信群发的出货计划' style='width:100%;box-sizing:border-box;padding:10px 12px;border:1px solid #d1d5db;border-radius:10px;font-size:13px;line-height:1.45;resize:vertical;'></textarea>" +
    "<div style='margin-top:10px;'><button type='button' id='opf_btn_parse' style='padding:8px 16px;border:none;border-radius:8px;background:#0f766e;color:#fff;cursor:pointer;font-weight:600;'>识别预览</button></div></div>" +
    "<div id='opf_details' hidden><div style='padding:14px;border-radius:12px;background:#f8fafc;border:1px solid #e2e8f0;margin-bottom:12px;'>" +
    "<div style='font-weight:600;margin-bottom:10px;color:#1f2937;font-size:14px;'>出库信息（可改）</div>" +
    "<div style='display:flex;flex-wrap:wrap;gap:10px;align-items:center;'>" +
    "<label style='font-size:13px;'>客户 <input id='opf_customer' style='padding:6px 10px;border:1px solid #d1d5db;border-radius:8px;min-width:140px;'></label>" +
    "<label style='font-size:13px;'>付款 <input id='opf_pay' placeholder='已付款/未付款' style='padding:6px 10px;border:1px solid #d1d5db;border-radius:8px;width:110px;'></label>" +
    "<label style='font-size:13px;'>账户 <input id='opf_account' placeholder='公账/私账' style='padding:6px 10px;border:1px solid #d1d5db;border-radius:8px;width:100px;'></label></div></div>" +
    "<div style='padding:14px;border-radius:12px;background:#fff;border:1px solid #e2e8f0;margin-bottom:12px;'>" +
    "<div style='margin-bottom:8px;font-size:14px;'>默认只扣可售。手动选择其他客户的留货，实际扣用时需二次确认。</div>" +
    "<div id='opf_preview'></div></div>" +
    "<strong id='opf_summary' role='status'></strong> <button type='button' id='opf_btn_confirm' disabled style='padding:10px 20px;border:none;border-radius:8px;background:#e67e22;color:#fff;cursor:pointer;font-weight:600;'>确认出库</button></div>";
}

function needsOutEnhance(){
  return !!$("tab_out") && !$("outModePlan");
}

function enhanceOutTab(){
  var tab = $("tab_out");
  if(!tab) return false;
  if(!needsOutEnhance() && $("outPanelSingle") && $("out_search")) return true;
  tab.innerHTML =
    "<h3 style='margin:0 0 12px;font-size:16px;color:#1f2937;'>出库</h3>" +
    "<div style='display:flex;flex-wrap:wrap;gap:8px;margin-bottom:14px;'>" +
    "<button type='button' id='outModeSingle' style='padding:8px 16px;border:none;border-radius:8px;background:#2f7dd1;color:#fff;cursor:pointer;font-weight:600;'>常规出库</button>" +
    "<button type='button' id='outModePlan' style='padding:8px 16px;border:none;border-radius:8px;background:#eef3f8;color:#2c3e50;cursor:pointer;font-weight:600;'>计划出库</button></div>" +
    "<div id='outPanelSingle'>" +
    "<div style='font-size:13px;color:#666;margin-bottom:10px;'>搜索编号，逐条出库；支持从留货出库。</div>" +
    "<div style='display:flex;flex-wrap:wrap;gap:8px;margin-bottom:12px;align-items:center;'>" +
    "<input id='out_search' placeholder='编号、规格、色号或仓库' style='flex:1;min-width:160px;padding:8px 12px;border:1px solid #d1d5db;border-radius:8px;'>" +
    "<button type='button' onclick='searchOut()' style='padding:8px 16px;border:none;border-radius:8px;background:#e67e22;color:#fff;cursor:pointer;font-weight:600;'>搜索</button></div>" +
    "<div id='out_result'></div></div>" +
    "<div id='outPanelPlan' style='display:none;'>" + buildPlanPanelHtml() + "</div>";
  tab.dataset.opfEnhanced = "1";
  rows=[];original='';token='';
  cancelPreview();
  $('opf_text').oninput=event=>{
    if(submitting)return;
    const pasted=event?.inputType==='insertFromPaste'||pasteTimer!=null;
    cancelPreview();pasteTimer=null;
    original='';token='';
    if(rows.length){rows=[];render()}
    if(pasted&&val('opf_text'))schedulePaste();
  };
  function schedulePaste(){
    clearTimeout(pasteTimer);pasteTimer=null;
    pasteTimer=setTimeout(()=>{pasteTimer=null;if(!submitting&&val('opf_text'))window.opfParsePreview()},0);
  }
  $('opf_text').onpaste=()=>{if(!submitting)schedulePaste()};
  $('opf_customer').oninput=()=>{
    rows.forEach(row=>{row.index=-1;row.first=false;});
    render();
  };
  var b1 = $("outModeSingle"), b2 = $("outModePlan");
  if(b1) b1.onclick = function(){ switchOutMode("single"); };
  if(b2) b2.onclick = function(){ switchOutMode("plan"); };
  b2.textContent="微信计划出库";
  b2.parentElement.prepend(b2);
  switchOutMode("plan");
  var bp = $("opf_btn_parse"); if(bp) bp.onclick = function(){ window.opfParsePreview(); };
  var bc = $("opf_btn_confirm"); if(bc) bc.onclick = function(){ window.opfConfirmOut(); };
  var searchInput = $("out_search");
  if(searchInput && !searchInput.__opfEnter){
    searchInput.__opfEnter = true;
    searchInput.addEventListener("keydown", function(e){
      if(e.key === "Enter"){ e.preventDefault(); if(typeof window.searchOut === "function") window.searchOut(); }
    });
  }
  return true;
}

function hookShowTab(){
  if(typeof window.showTab !== "function") return false;
  if(window.__opfHooked) return true;
  var orig = window.showTab;
  window.showTab = function(name){
    orig.apply(this, arguments);
    if(name === "out"){
      setTimeout(enhanceOutTab, 0);
      setTimeout(enhanceOutTab, 150);
      setTimeout(enhanceOutTab, 400);
    }
  };
  window.__opfHooked = true;
  return true;
}

function boot(){
  hookShowTab();
  window.addEventListener('admin-ready',enhanceOutTab);
  if($('out_search')) enhanceOutTab();
  document.addEventListener("click", function(e){
    var t = e.target;
    if(!t) return;
    var btn = t.closest ? t.closest("button") : null;
    if(btn && /出库/.test(btn.textContent || "") && !/计划|确认|常规/.test(btn.textContent || "")){
      setTimeout(enhanceOutTab, 50);
      setTimeout(enhanceOutTab, 300);
    }
  }, true);
  patchRegularReserveOut();
  console.log("out_from_plan.js ready transactional");
}

function patchRegularReserveOut(){
  if(window.__opfReservePatched) return;
  window.__opfReservePatched = true;
  var origSearch = window.searchOut;
  window.searchOut = async function(){
    if(typeof origSearch === "function") await origSearch();
    enhanceReserveCustomerInputs();
  };
  document.addEventListener("click", function(){
    setTimeout(enhanceReserveCustomerInputs, 80);
  }, true);
}

function enhanceReserveCustomerInputs(){
  var box = $("out_result");
  if(!box) return;
  box.querySelectorAll("button[onclick*='shipReserve']").forEach(function(btn){
    var m = String(btn.getAttribute("onclick") || "").match(/shipReserve\('([^']+)',\s*(\d+)\)/);
    if(!m) return;
    var id = m[1], index = m[2];
    var inpId = "ship_c_" + id + "_" + index;
    if($(inpId)) return;
    var wrap = btn.parentNode;
    if(!wrap) return;
    var label = document.createElement("span");
    label.style.cssText = "font-size:12px;color:#64748b;";
    label.textContent = "出给";
    var inp = document.createElement("input");
    inp.id = inpId;
    inp.placeholder = "实际客户（可改）";
    inp.style.cssText = "width:120px;padding:6px 8px;border:1px solid #ddd;border-radius:8px;";
    var exist = wrap.querySelector("span");
    if(exist){
      var reserveName = String(exist.textContent || "").replace(/^客户：/, "").replace(/（留.*$/, "").trim();
      if(reserveName && reserveName !== "未填") inp.value = reserveName;
    }
    wrap.insertBefore(inp, btn);
    wrap.insertBefore(label, inp);
  });
}

if(document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
else boot();
