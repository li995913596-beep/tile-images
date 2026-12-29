import {logReader,filterLogs} from './log_history.js?v=safe29';
import {onAuthStateChanged} from 'https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js';
import {remember} from './stock_store.js?v=safe29';
import {comparison,impact,order} from './stock_audit.js?v=safe29';
/**
 * 日志：翻页 + 撤销；留货列表翻页
 * v20260821b reserve list: edit qty/time/customer + page
 */
import { db, auth } from "./firebase.js?v=safe29";
import {
  collection, doc, getDocsFromServer, getDocs, getDoc, updateDoc, deleteDoc, addDoc, setDoc,
  serverTimestamp, query, orderBy, where, limit, startAfter
} from "./d1_store.js?v=safe29";

function $(id){ return document.getElementById(id); }

var LOG_PAGE = 50;
var RES_PAGE = 50;
var logCache = [];
var logPage = 1;
var resCache = [];
var resPage = 1;

function esc(s){
  var t = String(s == null ? "" : s);
  var amp = String.fromCharCode(38);
  t = t.split(amp).join(amp + "amp;");
  t = t.split('"').join(amp + "quot;");
  t = t.split("'").join(amp + "#39;");
  t = t.split("<").join(amp + "lt;");
  t = t.split(">").join(amp + "gt;");
  return t;
}


function parseReserveAt(at){
  if(at == null || at === "") return null;
  try {
    if(at.toDate) return at.toDate();
    var d = new Date(at);
    return isNaN(d.getTime()) ? null : d;
  } catch(e){ return null; }
}
function reserveDays(at){
  var d = parseReserveAt(at);
  if(!d) return null;
  return Math.floor((Date.now() - d.getTime()) / 86400000);
}
function fmtReserveAt(at){
  var d = parseReserveAt(at);
  if(!d) return "无时间";
  function p(n){ return String(n).padStart(2, "0"); }
  return d.getFullYear() + "-" + p(d.getMonth()+1) + "-" + p(d.getDate()) + " " + p(d.getHours()) + ":" + p(d.getMinutes());
}

function renderLogPage(){
  var tbody = $("logTable");
  if(!tbody) return;
  var total = logCache.length;
  var pages = Math.max(1, Math.ceil(total / LOG_PAGE));
  if(logPage > pages) logPage = pages;
  if(logPage < 1) logPage = 1;
  var start = (logPage - 1) * LOG_PAGE;
  var slice = logCache.slice(start, start + LOG_PAGE);
  tbody.innerHTML = "";
  if(!slice.length){
    tbody.innerHTML = "<tr><td colspan='10' style='padding:16px;text-align:center;color:#888;'>"+(currentLogs&&!currentLogs.done?"已加载部分没有匹配项，可继续加载":currentLogs?.rows.length?"没有匹配项，请核对筛选条件":"暂无日志")+"</td></tr>";
  } else {
    slice.forEach(function(row){
      var l = row.data;
      var time = l.timestamp && l.timestamp.toDate ? l.timestamp.toDate().toLocaleString() : "";
      var undone = l.undone ? "（已撤销）" : "";
      var canUndo = !l.returnOf && !l.customerReturnQty && (l.before || (l.type==='出库' && l.fromFree===l.qty)) && !l.undone && !l.containerNo && !l.transitId && /^(出库|入库|留货|取消留货|修改留货)$/.test(l.type || "");
      var btn = canUndo
        ? "<button type='button' data-undo='" + esc(row.id) + "' style='padding:4px 10px;border:1px solid #fca5a5;background:#fef2f2;color:#b91c1c;border-radius:6px;cursor:pointer;font-size:12px;'>撤销</button>"
        : "<span style='font-size:12px;color:#94a3b8;'>" + (undone || "-") + "</span>";
      tbody.innerHTML += "<tr style='border-bottom:1px solid #eef2f6;" + (l.undone ? "opacity:0.55;" : "") + "'>" +
        "<td style='padding:8px 10px;font-size:12px;'>" + esc(time) + "</td>" +
        "<td style='padding:8px 10px;'>" + esc(l.type || "") + "</td>" +
        "<td style='padding:8px 10px;'>" + esc(l.code ?? "") + "</td>" +
        "<td style='padding:8px 10px;'>" + esc(l.spec || "") + "</td>" +
        "<td style='padding:8px 10px;'>" + esc(l.color || "") + "</td>" +
        "<td style='padding:8px 10px;'>" + esc(l.qty) + "</td>" +
        "<td style='padding:8px 10px;'>" + esc(l.warehouse || "") + "</td>" +
        "<td style='padding:8px 10px;'>" + esc(l.customer || "") + "</td>" +
      "<td style='padding:8px;font-size:12px;min-width:200px;'>"+esc(l.type==='到港更新'?[l.blNo,l.description].join(' · '):comparison(l))+"<br>"+esc([l.source,l.containerNo && !String(l.customer||"").includes(l.containerNo)?l.containerNo:""].filter(Boolean).join(" · "))+"</td>"+
        "<td style='padding:8px 10px;'>" + btn + "</td></tr>";
    });
  }
  tbody.querySelectorAll("[data-undo]").forEach(function(b){
    b.onclick = function(){ window.undoLogEntry(b.getAttribute("data-undo")); };
  });
  var info = $("logPageInfo");
  if(info) info.textContent = "第 " + logPage + " / " + pages + " 页，共 " + total + " 条";
  var prev = $("logPrev");
  var next = $("logNext");
  if(prev) prev.disabled = logPage <= 1;
  if(next) next.disabled = logPage >= pages;
}

const historyReader=logReader(async (codes,cursor,size)=>{
  const constraints=[codes ? where('code','in',codes) : orderBy('timestamp','desc')];
  if(cursor) constraints.push(startAfter(cursor));
  const result=await getDocsFromServer(query(collection(db,'logs'),...constraints,limit(size)));
  return result.docs;
});
let currentLogs=null, logBusy=false, logGeneration=0, logsDirty=false;
function resetLogs(){
  historyReader.clear();
  logsDirty=false; currentLogs=null; logCache=[]; logBusy=false; logGeneration++;
  if($('logStatus')) {
    $('logTable').replaceChildren();
    $('logStatus').textContent='请重新查询';
    $('logCode').value=''; $('logSearch').value=''; $('logType').value='';
    updateControls();
    renderLogPage();
  }
}
window.addEventListener('admin-ready',resetLogs);
onAuthStateChanged(auth,user=>{if(!user) resetLogs();});
window.addEventListener('inventory-changed',()=>{
  logsDirty=true;
  historyReader.clear(); logGeneration++; logBusy=false;
  if($('logStatus')){
    $('logStatus').textContent='库存已变动，请刷新当前日志';
    updateControls();
  }
});
function updateControls(){
  for(const id of ['logCode','logFind','logRecent','logReload','logSearch','logType']){
    $(id).disabled=logBusy;
  }
  $('logMore').disabled=logBusy||logsDirty||!currentLogs||currentLogs.done;
  $('logMore').hidden=!currentLogs||currentLogs.done;
  $('logMore').textContent=currentLogs?.code?'继续查此编号':'加载更早记录';
  $('logExport').disabled=logBusy||logsDirty||!logCache.length;
}
function applyLogFilter(resetPage=true){
  logCache=filterLogs(currentLogs?.rows||[], $('logSearch').value,$('logType').value);
  if(resetPage) logPage=1;
  renderLogPage();
  updateControls();
}
async function showLogs(code,options={}){
  if(logBusy||!auth.currentUser) return;
  const ticket=logGeneration;
  const status=$('logStatus');
  logBusy=true;
  updateControls();
  status.textContent='正在查询…';
  try{
    const result=await historyReader.load(code,options);
    if(!result||ticket!==logGeneration) return;
    if(currentLogs?.code!==result.code){
      $('logSearch').value=''; $('logType').value='';
    }
    logsDirty=false;
    currentLogs=result;
    $('logCode').value=result.code;
    const label=result.code ? '编号 '+result.code : '最近日志';
    const scope=result.done?'已查完':(result.code?'尚未查完，当前仅按已加载记录排序':'可加载更早记录');
    status.textContent=label+' · 已加载 '+result.rows.length+' 条 · '+scope+' · '+new Date(result.loadedAt).toLocaleTimeString();
    applyLogFilter();
  }catch(e){
    if(ticket!==logGeneration)return;
    if(!options.more) currentLogs=null;
    applyLogFilter();
    status.textContent=(e.code==='resource-exhausted'?'Firebase 额度不足，暂停查询':'查询失败，请稍后再试')+
      (options.more?'，仅保留已加载的记录':'，没有取得日志');
    if(!options.more) $('logTable').replaceChildren();
  }finally{
    if(ticket===logGeneration){logBusy=false;updateControls();}
  }
}
window.reloadLogsPaged=()=>showLogs(currentLogs?.code||'',{refresh:true});

function enhanceLogPage(){
  const tab=$('tab_log');
  if(!tab||tab.style.display==='none'||!auth.currentUser) return;
  if($('logStatus')){
    if(logsDirty) return window.reloadLogsPaged();
    return;
  }
  tab.innerHTML=`
    <h3 style="margin:0 0 12px">日志</h3>
    <form id="logForm" style="display:flex;flex-wrap:wrap;gap:8px;align-items:center">
      <input id="logCode" aria-label="完整编号" placeholder="完整编号，如 NB3600" autocomplete="off" style="flex:1;min-width:150px">
      <button type="submit" id="logFind">查全部历史</button>
      <button type="button" id="logRecent">最近日志</button>
      <button type="button" id="logReload">刷新</button>
    </form>
    <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:10px 0">
      <span id="logStatus" role="status" style="font-size:14px;color:#185984"></span>
      <button id="logMore" type="button" hidden>继续加载</button>
    </div>
    <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:10px">
      <input id="logSearch" placeholder="筛选已加载的编号、色号、仓库、客户、柜号" style="flex:1;min-width:200px">
      <select id="logType" aria-label="操作类型" style="padding:7px;border:1px solid #d1d5db;border-radius:8px">
      <option value="">全部类型</option><option>入库</option><option>出库</option><option>留货</option><option>取消留货</option><option>撤销</option><option>调入</option><option>调出</option><option>修改留货</option><option>删除库存</option><option>盘点</option><option>到港更新</option></select>
      <button type="button" id="logExport">导出当前结果</button>
    </div>
    <div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;min-width:780px">
      <thead><tr style="background:#f1f5f9;text-align:left">${['时间','类型','编号','规格','色号','数量','仓库','客户','变动前后 / 来源','操作'].map(x=>'<th style="padding:8px">'+x+'</th>').join('')}</tr></thead>
      <tbody id="logTable"></tbody></table></div>
    <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:12px 0">
      <button id="logPrev" type="button">上一页</button><span id="logPageInfo"></span><button id="logNext" type="button">下一页</button>
    </div>
    <div id="logOther" style="display:flex;flex-wrap:wrap;gap:8px"><button type="button" onclick="downloadLogs()">导出全部日志 CSV</button></div>`;
  $('logForm').onsubmit=e=>{
    e.preventDefault();
    const code=$('logCode').value.trim();
    if(!code){$('logCode').focus();return;}
    showLogs(code);
  };
  $('logRecent').onclick=()=>showLogs('');
  $('logMore').onclick=()=>showLogs(currentLogs.code,{more:true});
  $('logReload').onclick=()=>window.reloadLogsPaged();
  $('logExport').onclick=()=>window.downloadLogs(true);
  $('logPrev').onclick=()=>{ logPage--;renderLogPage(); };
  $('logNext').onclick=()=>{ logPage++;renderLogPage(); };
  $('logSearch').oninput=$('logType').onchange=()=>applyLogFilter();
  showLogs('');
}

function renderResPage(){
  var tbody = $("reserveList");
  if(!tbody) return;
  const keyword=($('resFilter')?.value||'').trim().toLowerCase();
  const matches=resCache.filter(r=>[r.code,r.color,r.warehouse,r.customer,r.spec].some(x=>String(x||'').toLowerCase().includes(keyword)));
  var total = matches.length;
  var pages = Math.max(1, Math.ceil(total / RES_PAGE));
  if(resPage > pages) resPage = pages;
  if(resPage < 1) resPage = 1;
  var start = (resPage - 1) * RES_PAGE;
  var slice = matches.slice(start, start + RES_PAGE);
  tbody.innerHTML = "";
  if(!slice.length){
    tbody.innerHTML = "<tr><td colspan='8' style='padding:16px;text-align:center;color:#888;'>暂无留货记录</td></tr>";
  } else {
    slice.forEach(function(row){
      var days = reserveDays(row.at);
      var isOver = days != null && days >= 30;
      var rowStyle = isOver
        ? "border-bottom:1px solid #fecaca;background:#fef2f2;"
        : "border-bottom:1px solid #eef2f6;";
      var daysHtml = days == null
        ? "<span style='color:#888;'>—</span>"
        : (isOver
          ? "<span style='color:#b91c1c;font-weight:700;'>" + days + " 天 ⚠</span>"
          : "<span>" + days + " 天</span>");
      tbody.innerHTML += "<tr style='" + rowStyle + "'>" +
        "<td style='padding:10px 12px;'>" + esc(row.code) + "</td>" +
        "<td style='padding:10px 12px;'>" + esc(row.spec || "-") + "</td>" +
        "<td style='padding:10px 12px;'>" + esc(row.color || "-") + " / " + esc(row.warehouse || "-") + "</td>" +
        "<td style='padding:10px 12px;font-weight:600;'>" + esc(row.qty) + "</td>" +
        "<td style='padding:10px 12px;'>" + esc(row.customer || "") + "</td>" +
        "<td style='padding:10px 12px;font-size:12px;color:#475569;'>" + esc(fmtReserveAt(row.at)) + "</td>" +
        "<td style='padding:10px 12px;'>" + daysHtml + "</td>" +
        "<td style='padding:10px 12px;white-space:nowrap;'>" +
          "<button type='button' onclick=\"editReserve('" + row.id + "'," + row.index + ")\" style='padding:5px 10px;margin-right:6px;background:#eff6ff;color:#1d4ed8;border:1px solid #bfdbfe;border-radius:8px;cursor:pointer;font-size:12px;'>修改</button>" +
          "<button type='button' onclick=\"deleteReserve('" + row.id + "'," + row.index + ")\" style='padding:5px 10px;background:#fdecea;color:#e74c3c;border:none;border-radius:8px;cursor:pointer;font-size:12px;'>取消</button>" +
        "</td></tr>";
    });
  }
  var info = $("resPageInfo");
  if(info) info.textContent = "第 " + resPage + " / " + pages + " 页，共 " + total + " 条";
  var prev = $("resPrev");
  var next = $("resNext");
  if(prev) prev.disabled = resPage <= 1;
  if(next) next.disabled = resPage >= pages;
}

async function loadReservePaged(){
  var tbody = $("reserveList");
  try {
    var snap = await getDocs(query(collection(db, "inventory"), where("reservedList", "!=", [])));
    resCache = [];
    snap.forEach(function(d){
      var i = d.data();
      if(i.hidden)return;
      remember('held',d.id,i);
      (i.reservedList || []).forEach(function(r, index){
        if(!r || Number(r.qty ?? r.quantity ?? 0) <= 0) return;
        resCache.push({
          id: d.id, index: index,
          code: i.code || "", spec: i.spec || "", color: i.color || "", warehouse: i.warehouse || "",
          qty: r.qty ?? r.quantity, customer: r.customer || "", at: r.at || null
        });
      });
    });
    resPage = 1;
    renderResPage();
  } catch(e){
    console.error(e);
    if(tbody) tbody.innerHTML = "<tr><td colspan='8' style='padding:12px;color:#b91c1c;'>加载失败</td></tr>";
  }
}

function enhanceReservePage(){
  var tab = $("tab_reserve");
  if(!tab) return;
  var listWrap = tab.querySelector("#reserveList");
  if(!listWrap) return;
  if(!$('resFilter')){
    const input=document.createElement('input');
    input.id='resFilter';input.placeholder='筛选已留货的编号、仓库或客户';
    input.oninput=()=>{resPage=1;renderResPage()};
    listWrap.closest('table').before(input);
  }
  if(tab.dataset.resTools === "1" && $("resPageInfo")) {
    loadReservePaged();
    return;
  }
  if(!$("resPageInfo")){
    var pager = document.createElement("div");
    pager.style.cssText = "display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-top:12px;";
    pager.innerHTML =
      "<button type='button' id='resPrev' style='padding:6px 12px;border:1px solid #d1d5db;border-radius:8px;background:#fff;color:#374151;cursor:pointer;'>上一页</button>" +
      "<span id='resPageInfo' style='font-size:13px;color:#475569;'></span>" +
      "<button type='button' id='resNext' style='padding:6px 12px;border:1px solid #d1d5db;border-radius:8px;background:#fff;color:#374151;cursor:pointer;'>下一页</button>";
    if(listWrap.parentElement) listWrap.parentElement.appendChild(pager);
    else tab.appendChild(pager);
    $("resPrev").onclick = function(){ resPage--; renderResPage(); };
    $("resNext").onclick = function(){ resPage++; renderResPage(); };
  }
  var thead = tab.querySelector("thead tr");
  if(thead){
    thead.innerHTML =
      "<th style='padding:10px 12px;text-align:left;'>编号</th>" +
      "<th style='padding:10px 12px;text-align:left;'>规格</th>" +
      "<th style='padding:10px 12px;text-align:left;'>色号 / 仓库</th>" +
      "<th style='padding:10px 12px;text-align:left;'>留货数量</th>" +
      "<th style='padding:10px 12px;text-align:left;'>客户名</th>" +
      "<th style='padding:10px 12px;text-align:left;'>留货时间</th>" +
      "<th style='padding:10px 12px;text-align:left;'>已留天数</th>" +
      "<th style='padding:10px 12px;text-align:left;'>操作</th>";
    thead.dataset.timeCol = "1";
  }
  tab.dataset.resTools = "1";
  window.loadReserve = loadReservePaged;
  loadReservePaged();
}

function hookShowTab(){
  if(typeof window.showTab !== "function") return false;
  if(window.__logToolsHooked) return true;
  var orig = window.showTab;
  window.showTab = function(name){
    orig.apply(this, arguments);
    if(name === "log") setTimeout(enhanceLogPage, 50);
    if(name === "reserve") setTimeout(enhanceReservePage, 80);
  };
  window.__logToolsHooked = true;
  return true;
}

function boot(){
  hookShowTab();

  window.checkReserveShips = async function(){
    if(!confirm("检查留货出库会读取全部日志，消耗较多 Firebase 额度。继续检查？")) return;
    var logs = [];
    var last = null;
    while(true){
      var q = last
        ? query(collection(db, "logs"), orderBy("timestamp", "desc"), startAfter(last), limit(500))
        : query(collection(db, "logs"), orderBy("timestamp", "desc"), limit(500));
      var snap = await getDocs(q);
      if(snap.empty) break;
      snap.forEach(function(d){ logs.push(d.data() || {}); });
      last = snap.docs[snap.docs.length - 1];
      if(snap.size < 500) break;
    }
    var lines = ["时间,编号,色号,仓库,出库数,扣可售,扣留货,来源,客户,判断"];
    var bad = 0, ok = 0;
    logs.forEach(function(l){
      var source = String(l.source || "");
      if(source.indexOf("留货出库") < 0) return;
      var qty = Number(l.qty || 0);
      var free = l.fromFree == null || l.fromFree === "" ? null : Number(l.fromFree);
      var res = l.fromReserve == null || l.fromReserve === "" ? null : Number(l.fromReserve);
      var time = "";
      try { time = l.timestamp && l.timestamp.toDate ? l.timestamp.toDate().toLocaleString() : ""; } catch(e){}
      var judge = "只扣留货，可售正常";
      if(free == null){ judge = "老记录没有拆分，导出可能算错，可售不一定被扣"; }
      else if(free > 0){ judge = "这笔扣了可售 " + free; bad++; }
      else ok++;
      lines.push([time, l.code || "", l.color || "", l.warehouse || "", qty, free == null ? "" : free, res == null ? "" : res, source, l.customer || "", judge].map(function(c){
        var s = String(c == null ? "" : c);
        if(/[",\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
        return s;
      }).join(","));
    });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\ufeff" + lines.join("\n")], { type: "text/csv;charset=utf-8" }));
    a.download = "留货出库检查.csv";
    a.click();
    alert("留货出库共 " + (lines.length - 1) + " 笔。其中明确扣了可售的 " + bad + " 笔，只扣留货的 " + ok + " 笔。明细已下载。");
  };
  function addCheckButton(){
    var box = document.getElementById("tab_log");
    if(!box || box.querySelector("#btnCheckReserve")) return;
    var btn = document.createElement("button");
    btn.id = "btnCheckReserve";
    btn.type = "button";
    btn.textContent = "检查留货出库";
    btn.style.marginLeft = "8px";
    btn.onclick = function(){ window.checkReserveShips().catch(function(e){ alert("检查失败：" + (e.message || e)); }); };
    var dl = box.querySelector("#logOther button");
    if(!dl) return;
    if(dl && dl.parentNode) dl.parentNode.insertBefore(btn, dl.nextSibling);
    else box.insertBefore(btn, box.firstChild);
  }
  setInterval(addCheckButton, 1000);
  window.downloadLogs = async function(currentOnly=false){
    try {
      if(currentOnly && !logCache.length) return alert("当前没有可导出的记录");
      if(!currentOnly && !confirm("这会读取全部日志和库存，消耗较多 Firebase 额度。只需查询结果请取消并点「导出当前结果」。继续全量导出？")) return;
      var logs = [];
      if(currentOnly){
        logs=logCache.map(row=>({...row,after:row.data.after?.free}));
      }else{
      var last = null;
      while(logs.length < 20000){
        var q = last
          ? query(collection(db, "logs"), orderBy("timestamp", "desc"), startAfter(last), limit(500))
          : query(collection(db, "logs"), orderBy("timestamp", "desc"), limit(500));
        var snap = await getDocs(q);
        if(snap.empty) break;
        snap.forEach(function(d){ logs.push({ id: d.id, data: d.data() || {} }); });
        last = snap.docs[snap.docs.length - 1];
        if(snap.size < 500) break;
      }
      var stockMap = {};
      var invSnap = await getDocs(collection(db, "inventory"));
      invSnap.forEach(function(d){
        var i = d.data() || {};
        var key = String(i.code || "") + "|" + String(i.color || "") + "|" + String(i.warehouse || "").toLowerCase();
        stockMap[key] = Number(i.stock || 0);
      });
      function msOf(l){
        if(l._ms) return l._ms;
        try { return l.timestamp && l.timestamp.toDate ? l.timestamp.toDate().getTime() : 0; } catch(e){ return 0; }
      }
      var groups = {};
      logs.forEach(function(row){
        var l = row.data;
        var key = String(l.code || "") + "|" + String(l.color || "") + "|" + String(l.warehouse || "").toLowerCase();
        if(!groups[key]) groups[key] = [];
        groups[key].push(row);
      });
      Object.keys(groups).forEach(function(key){
        var arr = groups[key].slice().sort(function(a, b){ return order(b,a); });
        var running = stockMap.hasOwnProperty(key) ? stockMap[key] : 0;
        arr.forEach(function(row){
          var l = row.data;
          row.after = running;
          const delta=impact(l);
          if(l.after) row.after=l.after.free;
          running=l.before ? l.before.free : delta && running!==null ? Number((running-delta.free).toFixed(4)) : null;
        });
      });
      }
      var rows = [["时间","类型","编号","规格","色号","数量","扣可售","扣留货","操作后可售","仓库","客户","来源","柜号","变动前后","已撤销"]];
      logs.sort(function(a, b){ return order(b,a); });
      logs.forEach(function(row){
        var l = row.data;
        var time = "";
        try { time = l.timestamp && l.timestamp.toDate ? l.timestamp.toDate().toLocaleString() : ""; } catch(e){}
        rows.push([
          time, l.type || "", l.code ?? "", l.spec || "", l.color || "",
          l.qty == null ? "" : l.qty,
          l.fromFree == null ? "" : l.fromFree,
          l.fromReserve == null ? "" : l.fromReserve,
          row.after == null ? "" : row.after,
          l.warehouse || "", l.customer || "", l.source || "", l.containerNo || "", l.type==="到港更新"?[l.blNo,l.description].join(" · "):comparison(l), l.undone?"是":""
        ]);
      });
      var csv = rows.map(function(r){
        return r.map(function(c){
          var s = String(c == null ? "" : c);
          if(typeof c==="string" && /^\s*[=+@-]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s="'"+s;
          if(/[",\r\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
          return s;
        }).join(",");
      }).join("\n");
      var a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
      a.download = currentOnly?"已加载日志.csv":"logs.csv";
      a.click();
      if(currentOnly) return alert("已导出已加载的筛选结果 "+logs.length+" 条。旧日志没有可售快照时留空。"+(currentLogs.done?"":"历史尚未查完。"));
      alert("已导出 " + (rows.length - 1) + " 行。操作后可售只按实际扣的可售计算，留货出库不再重复减可售。");
    } catch(e){
      console.error(e);
      alert("导出失败：" + (e.message || e));
    }
  };
  console.log("admin_log_tools.js ready v20261031a: full log csv + after-qty + transit inbound");
}

if(document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
else boot();
