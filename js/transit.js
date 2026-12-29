import {routeText,bill,portGroup,summary,bangkokTime} from './transit_arrival.js?v=safe29';
/**
 * 前台：在途货物 — 按提单分组表格
 * 预计到港中文；色号不被长日期刷屏；顶部常驻过期说明
 */
import { db } from "./firebase.js?v=safe29";
import {
  collection, query, where, onSnapshot
} from "./d1_store.js?v=safe29";

function $(id){ return document.getElementById(id); }
function tt(key, vars){ return (window.I18N && window.I18N.t(key, vars)) || key; }
function stLabel(st){ return (window.I18N && window.I18N.statusLabel(st)) || st; }

function pad2(n){ return String(n).padStart(2, "0"); }

function fmtTime(v){
  if(!v) return "";
  try {
    var d = v.toDate ? v.toDate() : new Date(v);
    if(isNaN(d.getTime())) return "";
    return d.getFullYear() + "-" + pad2(d.getMonth()+1) + "-" + pad2(d.getDate()) + " " + pad2(d.getHours()) + ":" + pad2(d.getMinutes());
  } catch(e){ return ""; }
}

function fmtColor(c){
  if(c == null || c === "") return "";
  if(Object.prototype.toString.call(c) === "[object Date]" && !isNaN(c.getTime())){
    return c.getFullYear() + "-" + pad2(c.getMonth()+1) + "-" + pad2(c.getDate());
  }
  var s = String(c).trim();
  if(/GMT|UTC|标准时间|[A-Z][a-z]{2} [A-Z][a-z]{2} \d{1,2} \d{4}/.test(s)){
    var t = Date.parse(s);
    if(!isNaN(t)){
      var d = new Date(t);
      return d.getFullYear() + "-" + pad2(d.getMonth()+1) + "-" + pad2(d.getDate());
    }
  }
  return s;
}

function esc(s){
  var t = String(s == null ? "" : s);
  var amp = String.fromCharCode(38);
  var lt = String.fromCharCode(60);
  var gt = String.fromCharCode(62);
  var quot = String.fromCharCode(34);
  t = t.split(amp).join(amp + "amp;");
  t = t.split(quot).join(amp + "quot;");
  t = t.split(lt).join(amp + "lt;");
  t = t.split(gt).join(amp + "gt;");
  return t;
}

function qtyPill(qty){
  if(qty == null || qty === "") return "-";
  var n = Number(qty);
  var bg = "#22c55e";
  if(!isNaN(n)){
    if(n === 0) bg = "#ef4444";
    else if(n < 10) bg = "#f59e0b";
  }
  return '<span class="qty-pill" style="background:' + bg + ';">' + esc(String(qty)) + "</span>";
}

function statusLabel(st){
  return stLabel(st);
}

function statusBadge(st){
  var cls = "badge-zt";
  if(st === "已到港") cls = "badge-dg";
  else if(st === "已入库") cls = "badge-rk";
  else if(st === "取消") cls = "badge-qx";
  return '<span class="badge ' + cls + '">' + esc(statusLabel(st || "在途")) + "</span>";
}

function getUpdatedMs(v){
  if(!v) return 0;
  try {
    var d = v.toDate ? v.toDate() : new Date(v);
    var t = d.getTime();
    return isNaN(t) ? 0 : t;
  } catch(e){ return 0; }
}

function statusOk(item, status){
  var st = item.status || "在途";
  if(status === "active") return st === "在途" || st === "已到港";
  if(status === "history") return st === "已入库" || st === "取消";
  if(status === "all") return true;
  return st === status;
}
function itemBlob(item){
  return [item.code, item.spec, item.color, item.containerNo, item.blNo,bill(item.blNo),item.destinationPort,item.transshipmentPort]
    .map(function(x){ return String(x || "").toLowerCase(); }).join(" ");
}
function filterList(list){
  var status = ($("tStatus") && $("tStatus").value) || "active";
  var kw = (($("tSearch") && $("tSearch").value) || "").trim().toLowerCase();
  const port=$('tPort').value;
  return list.filter(it=>statusOk(it,status)&&(!port||portGroup(it.destinationPort)===port)&&(!kw||itemBlob(it).includes(kw)));
}

function groupByBL(list){
  var order = [];
  var map = Object.create(null);
  list.forEach(function(item){
    var bl = bill(item.blNo)||tt("transit.noBl");
    if(!map[bl]){ map[bl] = []; order.push(bl); }
    map[bl].push(item);
  });
  order.forEach(function(bl){
    map[bl].sort(function(a, b){
      var ca = String(a.containerNo || "");
      var cb = String(b.containerNo || "");
      if(ca !== cb) return ca < cb ? -1 : 1;
      return String(a.code || "").localeCompare(String(b.code || ""));
    });
  });
  return order.map(function(bl){ return { blNo: bl, items: map[bl] }; });
}

function renderStaleBanner(list){
  var tip = $("tTip");
  var warn = $("tStale");
  if(tip) tip.style.display = "block";
  if(!warn) return;
  var week = 7 * 24 * 60 * 60 * 1000;
  var now = Date.now();
  var oldest = 0;
  var hasActive = false;
  list.forEach(function(item){
    var st = item.status || "在途";
    if(st !== "在途" && st !== "已到港") return;
    hasActive = true;
    var t = getUpdatedMs(item.etaUpdatedAt||item.updatedAt);
    if(t && (!oldest || t < oldest)) oldest = t;
  });
  if(!hasActive || !oldest){
    warn.style.display = "none";
    warn.innerHTML = "";
    return;
  }
  if(now - oldest > week){
    var days = Math.floor((now - oldest) / (24 * 60 * 60 * 1000));
    warn.style.display = "block";
    warn.innerHTML = tt("transit.stale", { days: days });
  } else {
    warn.style.display = "none";
    warn.innerHTML = "";
  }
}

function renderGroups(list){
  var box = $("tResult");
  if(!box) return;
  var filtered = filterList(list);
  renderStaleBanner(filtered);
  var groups = groupByBL(filtered);
  const lookup=new Map();
  list.filter(r=>statusOk(r,$('tStatus').value)).forEach(it=>{
    const key=bill(it.blNo)||tt("transit.noBl");
    if(!lookup.has(key))lookup.set(key,[]);
    lookup.get(key).push(it);
  });
  if(!groups.length){
    box.innerHTML = '<div class="empty">' + tt("msg.noTransit") + '</div>';
    if($("tHint")) $("tHint").textContent = "";
    return;
  }
  if($("tHint")) $("tHint").textContent = tt("transit.hint", { g: groups.length, n: filtered.length });
  box.innerHTML = "";
  groups.forEach(function(g, gi){
    var items = g.items;
    var containers = {};
    items.forEach(function(it){ containers[it.containerNo || "-"] = true; });
    const scope=lookup.get(g.blNo)||items;
    const etaCN=summary(scope);
    const updated=scope.map(r=>bangkokTime(r.etaUpdatedAt||r.updatedAt)).sort().at(-1);
    var sec = document.createElement("div");
    sec.className = "bl-section";
    var open = gi === 0||!!$('tSearch').value.trim()||!!$('tPort').value||expanded.has(g.blNo);
    var head = document.createElement("div");
    head.className = "bl-head" + (open ? " open" : "");
    head.innerHTML =
      '<span class="bl-toggle">' + (open ? "▼" : "▶") + "</span>" +
      '<span class="bl-title">' + tt("transit.bl") + " " + esc(g.blNo) + "</span>" +
      '<span class="bl-meta">' + tt("transit.meta", { c: Object.keys(containers).length, n: items.length }) + "</span>" +
      (etaCN ? '<span class="bl-eta">' + esc(etaCN) + "</span>" : "") +
      (updated ? '<span class="bl-updated">' + tt("transit.updated") + esc(updated) + "</span>" : "");
    var body = document.createElement("div");
    body.className = "bl-body";
    body.style.display = open ? "block" : "none";
    var table = document.createElement("table");
    table.className = "bl-table";
    table.innerHTML =
      "<thead><tr>" +
      "<th>" + tt("col.container") + "</th><th>" + tt("col.model") + "</th><th>" + tt("col.color") + "</th><th>" + tt("col.spec") + "</th>" +
      '<th class="col-qty">' + tt("col.qty") + "</th><th>预计到港 · 港口</th><th>" + tt("col.status") + "</th><th>" + tt("col.remark") + "</th><th>" + tt("col.booked") + "</th>" +
      "</tr></thead>";
    var tbody = document.createElement("tbody");
    var lastContainer = null;
    items.forEach(function(item){
      var cNo = item.containerNo || "";
      var showC = (cNo !== lastContainer);
      lastContainer = cNo;
      var reserves = Array.isArray(item.reservations) ? item.reservations : [];
      var resHtml = Number(item.reserved)>0 ? "留货 "+Number(item.reserved) : "";
      if(reserves.length){
        resHtml = reserves.map(function(r){ return esc(r.customer) + " ×" + (r.qty || 0); }).join("；");
      }
      var tr = document.createElement("tr");
      if(showC) tr.className = "row-new-container";
      tr.innerHTML =
        '<td class="td-cno">' + esc(cNo || "-") + "</td>" +
        '<td class="td-code">' + esc(item.code || "") + "</td>" +
        "<td>" + esc(fmtColor(item.color)) + "</td>" +
        "<td>" + esc(item.spec || "") + "</td>" +
        '<td class="td-qty">' + qtyPill(item.qty) + "</td>" +
        '<td class="route-cell">'+esc(routeText(item))+'<small>'+esc([bill(item.blNo)!==item.blNo?item.blNo:'',item.etaSource,bangkokTime(item.etaUpdatedAt)].filter(Boolean).join(' · '))+'</small></td>'+
        "<td>" + statusBadge(item.status) + "</td>" +
        '<td class="td-remark">' + esc(item.remark || "") + "</td>" +
        '<td class="td-res">' + (resHtml || "") + "</td>";
      Array.from(tr.cells).forEach((cell,i)=>cell.dataset.title=table.tHead.rows[0].cells[i].textContent);
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    body.appendChild(table);
    sec.appendChild(head);
    sec.appendChild(body);
    box.appendChild(sec);
    head.onclick = function(){
      var isOpen = body.style.display !== "none";
      body.style.display = isOpen ? "none" : "block";
      if(isOpen)expanded.delete(g.blNo);else expanded.add(g.blNo);
      head.classList.toggle("open", !isOpen);
      head.querySelector(".bl-toggle").textContent = isOpen ? "▶" : "▼";
    };
  });
}

var cache=[];
const expanded=new Set();
let unsubscribe,mode='';
function refresh(){
  const st=$("tStatus").value;
  const next=st==="all"?'all':st==="history"?'history':'active';
  if(mode===next&&unsubscribe){renderGroups(cache);return}
  if(unsubscribe)unsubscribe();
  cache=[];mode=next;
  const box=$("tResult");box.textContent=tt("msg.loading");
  const ref=collection(db,'in_transit');
  const q=mode==='all'?ref:query(ref,where('status','in',mode==='history'?['已入库','取消']:['在途','已到港']));
  unsubscribe=onSnapshot(q,snap=>{
    cache=snap.docs.map(d=>({...d.data(),id:d.id}));
    renderGroups(cache);
  },err=>{mode='';box.textContent=tt("msg.loadFail")+'：'+err.message});
}
function boot(){
  if($("tBtnSearch")) $("tBtnSearch").onclick = function(){ renderGroups(cache); };
  if($("tBtnAll")) $("tBtnAll").onclick = function(){
    if($("tSearch")) $("tSearch").value = "";
    if($("tStatus")) $("tStatus").value = "active";
    $("tPort").value="";refresh();
  };
  if($("tSearch")){
    $("tSearch").addEventListener("keydown", function(e){
      if(e.key === "Enter") renderGroups(cache);
    });
  }
  $("tStatus").onchange=refresh;
  $("tPort").onchange=()=>renderGroups(cache);
  refresh();
}
window.addEventListener("tile-lang-change", function(){ if(cache && cache.length) renderGroups(cache); });
if(document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
else boot();
