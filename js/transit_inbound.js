import {db} from './firebase.js';
import {collection,doc,getDocsFromServer,query,where,runTransaction,serverTimestamp} from 'https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js';
import {val,guard,read,submit,review} from './stock_store.js';
import {check,wh,fingerprint} from './stock_engine.js';
import {receipt,containerKey as normCn} from './stock_receipts.js';
import {transitRows} from './stock_transit_store.js';
function $(id){ return document.getElementById(id); }

function normalizeSpec(s){
  s = String(s == null ? "" : s).trim();
  if(!s) return "";
  s = s.replace(/[＊×✕✖*]/g, "x").replace(/X/g, "x").replace(/\s+/g, "");
  var parts = s.split("x").filter(function(p){ return p !== ""; });
  if(parts.length >= 2) return parts[0] + "x" + parts[1];
  return s;
}

function esc(s){return String(s??'').replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;');}
function isClosedTransit(item){
  if(!item) return false;
  var st = String(item.status || "").trim();
  if(/待入库|未入库|未入庫|未入仓/.test(st)) return false;
  if(/已入库|已入庫|已入仓|已入倉|入库完成|入庫完成|已取消|^取消$/.test(st)) return true;
  if(/入库|入庫|入仓|入倉/.test(st)) return true;
  var n = st.toLowerCase().replace(/\s+/g, "");
  if(n === "inbound" || n === "received" || n === "done" || n === "cancelled" || n === "canceled" || n === "closed") return true;
  if(String(item.inboundWarehouse || "").trim()) return true;
  if(String(item.inboundNote || "").trim()) return true;
  if(item.inboundQty != null && item.inboundQty !== "" && Number(item.inboundQty) > 0 && st !== "在途" && st !== "已到港") return true;
  return false;
}

function sameContainer(a, b){
  var x = normCn(a), y = normCn(b);
  return !!x && x === y;
}
function rowIsClosed(item){
  return isClosedTransit(item);
}

let version=0,selected='',inboundCache=[],prior=[],aliases=new Map();
function clear(){
  version++; selected=''; inboundCache=[]; prior=[];
  $('inbound_preview').replaceChildren();
}
window.loadInboundContainers = async function(){
  var sel = $("inbound_container");
  if(!sel) return;
  sel.innerHTML = '<option value="">加载中…</option>';
  try {
    clear();
    const snap=await transitRows();
    aliases=new Map();
    var docs = [];
    snap.forEach(function(d){ docs.push(d); });
    var map = {};
    var rawName = {};
    docs.forEach(function(d){
      var item = d.data();
      var cn = String(item.containerNo || "").trim();
      var n = normCn(cn);
      if(!n) return;
    if(!aliases.has(n)) aliases.set(n,new Set());
    aliases.get(n).add(item.containerNo);
      if(!rawName[n]) rawName[n] = cn;
      if(item.receiptId || rowIsClosed(item)) return;
      if(!map[n]) map[n] = 0;
      map[n]++;
    });
    var keys = Object.keys(map).sort(function(a,b){ return String(rawName[a]||a).localeCompare(String(rawName[b]||b), "zh-CN"); });
    if(!keys.length){
      sel.innerHTML = '<option value="">暂无可入库的柜子</option>';
      return;
    }
    sel.innerHTML = '<option value="">请选择柜号</option>' + keys.map(function(k){
      var label = rawName[k] || k;
      return '<option value="' + esc(label).replace(/"/g, "") + '">' + esc(label) + "（" + map[k] + "行）</option>";
    }).join("");
  } catch(e){
    console.error(e);
    sel.innerHTML = '<option value="">加载失败</option>';
  }
};


window.loadInboundPreview=async function(){
  clear();
  const cn=val('inbound_container'), box=$('inbound_preview'), ticket=version;
  if(!cn) return;
  box.textContent='正在核对柜号和历史入库…';
  try {
    const names=[...(aliases.get(normCn(cn)) || [cn])];
    const rows=[], history=[];
    for(const name of names) {
      const [transit,logs]=await Promise.all(['in_transit','logs'].map(table=>
        getDocsFromServer(query(collection(db,table),where('containerNo','==',name)))));
      transit.forEach(d=>{
        const item=d.data();
        if(!item.receiptId && !isClosedTransit(item)) rows.push({id:d.id,item});
      });
      logs.forEach(d=>{
        const l=d.data();
        if(l.type==='入库'&&!l.undone) history.push(l);
      });
    }
    if(ticket!==version || val('inbound_container')!==cn) return;
    check(rows.length,'本柜没有待入库明细');
    selected=cn; inboundCache=rows; prior=history;
    const counts=new Map();
    const identity=d=>[d.code,d.color||'',Number(d.qty)].join('|');
    rows.forEach(({item})=>counts.set(identity(item),(counts.get(identity(item))||0)+1));
    var html = '<div style="overflow-x:auto;"><table style="width:100%;border-collapse:collapse;font-size:13px;min-width:900px;">';
    html += '<thead><tr style="background:#f1f5f9;text-align:left;">' +
      '<th>行号 / 处理方式</th>' +
      '<th style="padding:8px;border-bottom:1px solid #e2e8f0;">编号</th>' +
      '<th style="padding:8px;border-bottom:1px solid #e2e8f0;">色号</th>' +
      '<th style="padding:8px;border-bottom:1px solid #e2e8f0;">规格</th>' +
      '<th style="padding:8px;border-bottom:1px solid #e2e8f0;">数量</th>' +
      '<th style="padding:8px;border-bottom:1px solid #e2e8f0;">损坏箱</th>' +
      '<th style="padding:8px;border-bottom:1px solid #e2e8f0;">损坏片</th>' +
      '<th style="padding:8px;border-bottom:1px solid #e2e8f0;">片/箱</th>' +
      '<th style="padding:8px;border-bottom:1px solid #e2e8f0;">箱重kg</th>' +
      '<th style="padding:8px;border-bottom:1px solid #e2e8f0;">包装</th>' +
      '</tr></thead><tbody>';
    rows.forEach(function(row, idx){
      var it = row.item;
      var ppb = it.pieces != null && it.pieces !== "" ? it.pieces : "";
      var wt = it.weight != null && it.weight !== "" ? it.weight : "";
      html += '<tr style="border-bottom:1px solid #f1f5f9;">' +
      '<td><small>'+esc(row.id.slice(-8))+'</small><select id="ib_action_'+idx+'">'+
      ((counts.get(identity(it))>1 || prior.some(l=>l.code===it.code) || Number(it.qty)<=0)?'<option value="">疑似重复，请核对</option>':'')+
      '<option value="add">实收入库</option><option value="skip">暂不处理</option></select></td>'+
        '<td style="padding:6px;"><input id="ib_code_' + idx + '" value="' + esc(it.code||"") + '" style="width:100px;padding:5px;border:1px solid #d1d5db;border-radius:6px;"></td>' +
        '<td style="padding:6px;"><input id="ib_color_' + idx + '" value="' + esc(it.color||"") + '" style="width:80px;padding:5px;border:1px solid #d1d5db;border-radius:6px;"></td>' +
        '<td style="padding:6px;"><input id="ib_spec_' + idx + '" value="' + esc(normalizeSpec(it.spec||"")) + '" style="width:90px;padding:5px;border:1px solid #d1d5db;border-radius:6px;"></td>' +
        '<td style="padding:6px;"><input id="ib_qty_' + idx + '" type="number" step="0.01" value="' + esc(it.qty||0) + '" style="width:70px;padding:5px;border:1px solid #d1d5db;border-radius:6px;"></td>' +
        '<td style="padding:6px;"><input id="ib_dmgbox_' + idx + '" type="number" step="0.01" min="0" value="0" style="width:60px;padding:5px;border:1px solid #d1d5db;border-radius:6px;"></td>' +
        '<td style="padding:6px;"><input id="ib_dmgpc_' + idx + '" type="number" step="1" min="0" value="0" style="width:60px;padding:5px;border:1px solid #d1d5db;border-radius:6px;"></td>' +
        '<td style="padding:6px;"><input id="ib_ppb_' + idx + '" type="number" step="0.01" value="' + esc(ppb) + '" style="width:60px;padding:5px;border:1px solid #d1d5db;border-radius:6px;"></td>' +
        '<td style="padding:6px;"><input id="ib_wt_' + idx + '" type="number" step="0.01" value="' + esc(wt) + '" style="width:70px;padding:5px;border:1px solid #d1d5db;border-radius:6px;"></td>' +
        '<td style="padding:6px;"><input id="ib_pack_' + idx + '" value="' + esc(it.brand || it.packaging || "") + '" placeholder="可空" style="width:70px;padding:5px;border:1px solid #d1d5db;border-radius:6px;" title="默认用箱单牌子"></td>' +
        '</tr>';
    });
    html += '</tbody></table></div>';
    html+='<p>本柜待处理 '+rows.length+' 行，已有入库日志 '+prior.length+' 条。相同数量的打托行分别保留，请逐行核对。仅标记按钮会处理整柜。</p>';
    html += '<div style="margin-top:8px;display:flex;flex-wrap:wrap;gap:8px;">' +
      '<button type="button" id="btnInboundMarkOnly" style="padding:7px 12px;border:1px solid #d1d5db;border-radius:8px;background:#fff;color:#374151;cursor:pointer;font-size:13px;">这些已入过库，只标记已入库（不增加库存）</button>' +
      '</div>';
    box.innerHTML = html;
    var markBtn = $("btnInboundMarkOnly");
    if(markBtn) markBtn.onclick = function(){ window.markContainerInboundOnly(); };
  } catch(e){
    if(ticket===version) box.textContent=e.message;
  }
};

function reset(){
  clear();
  window.loadInboundContainers();
  window.reloadTransitAdmin?.();
}
window.confirmInboundContainer=()=>guard(async()=>{
  const cn=val('inbound_container'), warehouse=wh(val('inbound_warehouse')), ticket=version;
  check(cn && selected===cn && warehouse && inboundCache.length,'请先加载柜号并选择仓库');
  const pending=[], inventory=new Map();
  let skipped=0;
  for(const [i,row] of inboundCache.entries()){
    const field=k=>val('ib_'+k+'_'+i);
    const action=field('action');
    check(action,'第 '+(i+1)+' 行疑似重复，请核对处理方式');
    if(action==='skip'){skipped++;continue;}
    check(!prior.some(l=>l.transitId===row.id),'此明细已有入库日志，禁止重复入库');
    const data={code:field('code'),color:field('color'),spec:field('spec'),qty:field('qty'),
      ppb:field('ppb'),weight:field('wt'),pack:field('pack'),dmgBox:field('dmgbox'),dmgPc:field('dmgpc')};
    const line=receipt(row,data,warehouse,null);
    if(!inventory.has(line.id)) inventory.set(line.id,read(line.id));
    pending.push(line);
  }
  const lines=await Promise.all(pending.map(async l=>({...l,expected:await inventory.get(l.id)})));
  check(ticket===version && selected===cn && wh(val('inbound_warehouse'))===warehouse,'柜号或仓库已更改');
  if(await submit(lines,{title:'整柜入库 '+cn+' · 暂不处理 '+skipped+' 行'})){
    alert('一次提交成功，共 '+lines.length+' 行');
    reset();
  }
});
window.markContainerInboundOnly=()=>guard(async()=>{
  const cn=val('inbound_container'),rows=inboundCache;
  check(cn && selected===cn && rows.length,'请先加载整柜明细');
  check(rows.length<=480,'明细过多，未处理');
  if(!await review('仅标记整柜 '+cn+'，不增加库存',rows.map(({item})=>[item.code,item.color,item.qty].join(' · ')).join('\n'),'标记全部 '+rows.length+' 行已入库')) return;
  await runTransaction(db,async tx=>{
    const refs=rows.map(r=>doc(db,'in_transit',r.id));
    const live=await Promise.all(refs.map(ref=>tx.get(ref)));
    check(live.every((d,i)=>fingerprint(d.data())===fingerprint(rows[i].item)),'在途记录已变化');
    refs.forEach(ref=>tx.update(ref,{status:'已入库',inboundNote:'仅标记，未加库存',updatedAt:serverTimestamp()}));
  });
  reset();
});
window.markWholeContainerInboundOnly=window.markContainerInboundOnly;

function ensureContainerSearch(){
  var sel = $("inbound_container");
  if(!sel) return;
  var inp = $("inbound_container_q");
  if(!inp && sel.parentNode){
    inp = document.createElement("input");
    inp.id = "inbound_container_q";
    inp.placeholder = "输入柜号搜索";
    inp.style.cssText = "width:160px;padding:7px 10px;border:1px solid #d1d5db;border-radius:8px;";
    sel.parentNode.insertBefore(inp, sel);
  }
  if(!inp || inp.__boundQ) return;
  inp.__boundQ = true;
  function applyFilter(){
    var q = String(inp.value || "").trim().toLowerCase();
    var opts = sel.options;
    var hits = [];
    for(var i = 0; i < opts.length; i++){
      var val = String(opts[i].value || "");
      var txt = String(opts[i].text || "");
      var show = !q || val.toLowerCase().indexOf(q) >= 0 || txt.toLowerCase().indexOf(q) >= 0 || normCn(val).indexOf(normCn(q)) >= 0;
      opts[i].hidden = !show && val !== "";
      if(show && val) hits.push(val);
    }
    return hits;
  }
  inp.addEventListener("input", applyFilter);
  inp.addEventListener("keydown", function(e){
    if(e.key !== "Enter") return;
    e.preventDefault();
    var hits = applyFilter();
    var q = String(inp.value || "").trim();
    if(!hits.length) return alert("没有匹配的柜号");
    var exact = hits.filter(function(v){ return v.toLowerCase() === q.toLowerCase() || normCn(v) === normCn(q); });
    sel.value = exact.length ? exact[0] : hits[0];
    window.loadInboundPreview();
  });
}

function bindInboundUI(){
  var pairs = [
    ["btnInboundLoadContainers", function(){ window.loadInboundContainers(); }],
    ["btnInboundPreview", function(){ window.loadInboundPreview(); }],
    ["btnInboundConfirm", function(){ window.confirmInboundContainer(); }],
    ["btnInboundMarkWhole", function(){ window.markWholeContainerInboundOnly(); }]
  ];
  pairs.forEach(function(pair){
    var el = $(pair[0]);
    if(el && !el.__boundIn){
      el.__boundIn = true;
      el.onclick = pair[1];
    }
  });
  var ic = $("inbound_container");
  if(ic && !ic.__boundChange){
    ic.__boundChange = true;
    ic.addEventListener("change", function(){ window.loadInboundPreview(); });
  }
  ensureContainerSearch();
}

function hookShowTab(){
  if(typeof window.showTab !== "function") return false;
  if(window.__inboundHooked) return true;
  var orig = window.showTab;
  window.showTab = function(name){
    orig.apply(this, arguments);
    if(name === "transit"){
      bindInboundUI();
      window.loadInboundContainers();
    }
  };
  window.__inboundHooked = true;
  return true;
}

function ensureWarehouseOptions(){
  ["inbound_warehouse", "stats_warehouse", "r_warehouse"].forEach(function(id){
    var sel = $(id);
    if(!sel) return;
    var has = Array.from(sel.options).some(function(o){ return String(o.value).toLowerCase() === "my"; });
    if(has) return;
    var opt = document.createElement("option");
    opt.value = "my";
    opt.textContent = "MY";
    sel.appendChild(opt);
  });
}

function boot(){
  ensureWarehouseOptions();
  bindInboundUI();
  var n = 0;
  var t = setInterval(function(){
    n++;
    ensureWarehouseOptions();
    if(hookShowTab() || n > 50) clearInterval(t);
  }, 200);
  setInterval(function(){ bindInboundUI(); ensureWarehouseOptions(); }, 2000);
  console.log("transit_inbound.js ready v20261020a (warehouse MY)");
}

if(document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
else boot();
