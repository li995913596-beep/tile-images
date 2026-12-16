import {db} from './firebase.js';
import {collection,getDocsFromServer,query,where,limit} from 'https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js';
import {at as $,val,guard,submit,newToken} from './stock_store.js';
import {issue,check,quantity,label,describe} from './stock_engine.js';
import {parsePlan,exact,pick,validatePlan} from './stock_plan.js';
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
async function find(code, prefix=false) {
  const ref=collection(db,'inventory');
  const names=[...new Set([code,code.toUpperCase(),code.toLowerCase()])];
  const q=prefix ? query(ref,where('code','>=',code),where('code','<=',code+'\uf8ff'),limit(60))
    : query(ref,where('code','in',names));
  const snap=await getDocsFromServer(q);
  return snap.docs.filter(d=>!d.data().hidden).map(d=>({id:d.id,data:d.data()}));
}
function render() {
  const box=$('opf_preview');
  box.className='safe';
  box.replaceChildren();
  rows.forEach((row,i)=>{
    const it=row.item, d=row.candidates.find(c=>c.id===row.id)?.data;
    const mismatch=!d || !exact(it,d) || +row.qty!==+it.qty;
    const div=document.createElement('div');
    div.className='planline'+(mismatch?' review':'');
    div.innerHTML='<strong></strong><div class="line"><select aria-label="选择库存"></select><button class="secondary" type="button">查其他编号</button></div>'+
      '<div class="line"><label>出库箱数 <input type="number" min="0.0001" step="0.0001"></label><select aria-label="留货来源"></select>'+
      '<label><input type="checkbox" class="first"> 优先扣所选留货</label></div>'+
      '<label class="manual"><input type="checkbox"> 计划不完整或有差异，我已核对编号、色号、规格、仓库和数量</label> '+
      '<button type="button" class="secondary remove">移除此行</button>';
    div.querySelector('strong').textContent=(i+1)+'. 计划 '+it.code+' · '+it.spec+' · 色'+(it.color||'未填')+
      ' · '+(it.warehouse||'仓库未填')+' × '+it.qty+(it.conflict?'（仓库冲突）':'');
    const [inv,held]=div.querySelectorAll('select');
    inv.add(new Option('请选择库存，不自动替换',''));
    row.candidates.forEach(c=>inv.add(new Option(label(c.data)+' · '+(c.data.spec||'')+' · '+describe(c.data),c.id)));
    inv.value=row.id;
    inv.onchange=()=>{Object.assign(row,{id:inv.value,index:-1,first:false,confirmed:false});render();};
    div.querySelector('button').onclick=()=>guard(async()=>{
      const code=prompt('输入完整编号或前缀（最多显示60项）',it.code);
      if(!code?.trim()) return;
      row.candidates=await find(code.trim(),true);
      Object.assign(row,{id:'',index:-1,first:false,confirmed:false});
      render();
    });
    held.add(new Option('仅可售','-1'));
    (d?.reservedList||[]).forEach((r,j)=>{
      if(r.qty>0) held.add(new Option('留货 #'+(j+1)+' '+(r.customer||'无客户')+' × '+r.qty+' '+String(r.at||'').slice(0,10),j));
    });
    held.value=String(row.index);
    held.onchange=()=>{row.index=Number(held.value);row.first=false;render();};
    const first=div.querySelector('.first');
    first.disabled=row.index<0;
    first.checked=row.first;
    first.onchange=()=>{row.first=first.checked;};
    const input=div.querySelector('[type=number]');
    input.value=row.qty;
    input.onchange=()=>{row.qty=input.value;row.confirmed=false;render();};
    const manual=div.querySelector('.manual');
    manual.hidden=!mismatch;
    manual.firstChild.checked=!!row.confirmed;
    manual.firstChild.onchange=()=>{row.confirmed=manual.firstChild.checked;};
    div.querySelector('.remove').onclick=()=>{
      if(confirm('确认只从本次出库移除 '+it.code+'？')){rows.splice(i,1);render();}
    };
    box.append(div);
  });
}
window.opfParsePreview=()=>guard(async()=>{
  original=val('opf_text');
  rows=[];render();
  const plan=parsePlan(original);
  check(plan.items.length,'没有识别到明细，请检查编号和数量');
  for(const k of ['customer','pay','account']) $('opf_'+k).value=plan[k];
  const cache=new Map();
  const pending=[];
  for(const item of plan.items) {
    if(!cache.has(item.code)) cache.set(item.code,await find(item.code));
    const candidates=cache.get(item.code);
    pending.push({item,candidates,id:pick(item,candidates),qty:item.qty,index:-1,first:false});
  }
  rows=pending;
  token=newToken();
  render();
  alert('共识别 '+rows.length+' 行，请与原单逐项核对。橙色行需人工确认。');
});
window.opfConfirmOut=()=>guard(async()=>{
  check(original===val('opf_text') && rows.length,'请重新识别计划');
  const customer=val('opf_customer'), pay=val('opf_pay'), account=val('opf_account');
  check(customer,'请填写客户');
  const lines=rows.map(row=>{
    const {id,data}=validatePlan(row), qty=quantity(row.qty);
    const params={qty,index:row.index,first:row.first,customer};
    return {id,expected:data,qty,delta:-qty,type:'出库',customer:[customer,pay,account].filter(Boolean).join('，'),
      source:'计划出库',apply:(d,t)=>{
        const result=issue(d,params,t);
        result.extra.plan=true;
        result.extra.customerName=customer;
        if(result.extra.fromReserve) result.extra.source='计划留货出库';
        return result;
      }};
  });
  if(await submit(lines,{token,title:'核对整单出库'})){
    rows=[];render();$('opf_text').value='';alert('整单出库完成');
  }
});
function buildPlanPanelHtml(){
  return "<div style='padding:14px;border-radius:12px;background:#f0fdfa;border:1px solid #99f6e4;margin-bottom:12px;'>" +
    "<div>只自动选择完全匹配的库存。动用留货时须选择该客户的一笔留货，默认先用可售。数量不足时整单停止。</div>" +
    "<textarea id='opf_text' rows='10' placeholder='在此粘贴出货计划全文' style='width:100%;box-sizing:border-box;padding:10px 12px;border:1px solid #d1d5db;border-radius:10px;font-size:13px;line-height:1.45;font-family:ui-monospace,monospace;resize:vertical;'></textarea>" +
    "<div style='margin-top:10px;'><button type='button' id='opf_btn_parse' style='padding:8px 16px;border:none;border-radius:8px;background:#0f766e;color:#fff;cursor:pointer;font-weight:600;'>识别预览</button></div></div>" +
    "<div style='padding:14px;border-radius:12px;background:#f8fafc;border:1px solid #e2e8f0;margin-bottom:12px;'>" +
    "<div style='font-weight:600;margin-bottom:10px;color:#1f2937;font-size:14px;'>出库信息（可改）</div>" +
    "<div style='display:flex;flex-wrap:wrap;gap:10px;align-items:center;'>" +
    "<label style='font-size:13px;'>客户 <input id='opf_customer' style='padding:6px 10px;border:1px solid #d1d5db;border-radius:8px;min-width:140px;'></label>" +
    "<label style='font-size:13px;'>付款 <input id='opf_pay' placeholder='已付款/未付款' style='padding:6px 10px;border:1px solid #d1d5db;border-radius:8px;width:110px;'></label>" +
    "<label style='font-size:13px;'>账户 <input id='opf_account' placeholder='公账/私账' style='padding:6px 10px;border:1px solid #d1d5db;border-radius:8px;width:100px;'></label></div></div>" +
    "<div style='padding:14px;border-radius:12px;background:#fff;border:1px solid #e2e8f0;margin-bottom:12px;'>" +
    "<div style='font-weight:600;margin-bottom:8px;color:#1f2937;font-size:14px;'>明细预览</div>" +
    "<div id='opf_preview'><div style='padding:8px;color:#888;font-size:13px;'>识别后显示</div></div></div>" +
    "<button type='button' id='opf_btn_confirm' onclick='window.opfConfirmOut()' style='padding:10px 20px;border:none;border-radius:8px;background:#e67e22;color:#fff;cursor:pointer;font-weight:600;'>确认出库</button>";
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
    "<input id='out_search' placeholder='搜索编号 / 规格' style='flex:1;min-width:160px;padding:8px 12px;border:1px solid #d1d5db;border-radius:8px;'>" +
    "<button type='button' onclick='searchOut()' style='padding:8px 16px;border:none;border-radius:8px;background:#e67e22;color:#fff;cursor:pointer;font-weight:600;'>搜索</button></div>" +
    "<div id='out_result'></div></div>" +
    "<div id='outPanelPlan' style='display:none;'>" + buildPlanPanelHtml() + "</div>";
  tab.dataset.opfEnhanced = "1";
  var b1 = $("outModeSingle"), b2 = $("outModePlan");
  if(b1) b1.onclick = function(){ switchOutMode("single"); };
  if(b2) b2.onclick = function(){ switchOutMode("plan"); };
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
