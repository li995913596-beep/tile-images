// Local UI from admin.js @946e1b1. All stock writes go through stock_store.
import {remember} from './stock_store.js';
import { db, auth } from "./firebase.js";
import {
  collection, getDocs, query, orderBy, where, limit
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";
import {
  signInWithEmailAndPassword, signOut, onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";

function $(id){ return document.getElementById(id); }

function bindLogin(){
  const btnLogin = $("btnLogin");
  const btnLogout = $("btnLogout");
  const emailEl = $("email");
  const passwordEl = $("password");
  const loginSection = $("loginSection");
  const adminSection = $("adminSection");

  if(btnLogin){
    btnLogin.onclick = async () => {
      try {
        await signInWithEmailAndPassword(auth, emailEl.value, passwordEl.value);
        alert("登录成功");
      } catch (e) {
        console.error(e);
        alert("登录失败");
      }
    };
  }

  if(btnLogout){
    btnLogout.onclick = async () => {
      await signOut(auth);
    };
  }

  onAuthStateChanged(auth, user => {
    if (user) {
      if(loginSection) loginSection.style.display = "none";
      if(adminSection) adminSection.style.display = "block";
      try { initTabs(); } catch(e){ console.error("initTabs 失败:", e); }
    } else {
      if(loginSection) loginSection.style.display = "block";
      if(adminSection) adminSection.style.display = "none";
    }
  });
}

if(document.readyState === "loading"){
  document.addEventListener("DOMContentLoaded", bindLogin);
} else {
  bindLogin();
}

window.showTab = (name) => {
  document.querySelectorAll(".tab").forEach(t => t.style.display="none");
  const el = $("tab_"+name);
  if(el) el.style.display="block";
  window.dispatchEvent(new CustomEvent('admin-tab',{detail:name}));
  if(name==="stats") setTimeout(()=>{ if(typeof runSalesStats==="function") runSalesStats("month"); }, 50);
};

async function searchInventory(area, raw, fields) {
  const result=$(area+'_result');
  result.textContent='正在查询…';
  try { return await findInventoryDocs(raw, fields); }
  catch(e){
    result.textContent=e.code==='resource-exhausted'||/quota exceeded/i.test(e.message)
      ? 'Firebase 额度不足，暂时无法查询库存。请勿重复提交。'
      : '库存查询失败，未获得最新库存。'+e.message;
    return null;
  }
}
async function findInventoryDocs(rawKeyword, fuzzyFields = ["code"]){
  const raw = (rawKeyword || "").trim();
  if(!raw) return [];
  const keyword = raw.toLowerCase();
  const seen = new Set(); const results = [];
  function addSnap(snap){ snap.forEach(d => { if(seen.has(d.id)) return; seen.add(d.id); results.push(d); }); }
  const variants=[...new Set([raw, keyword, raw.toUpperCase()])];
  addSnap(await getDocs(query(collection(db, "inventory"), where("code", "in", variants))));
  if(results.length > 0) return results;
  const snap = await getDocs(query(collection(db, "inventory"), limit(5000)));
  snap.forEach(d => {
    const i = d.data();
    const fullId = d.id.toLowerCase();
    const code = String(i.code || "").toLowerCase();
    const spec = String(i.spec || "").toLowerCase();
    const color = String(i.color || "").toLowerCase();
    const warehouse = String(i.warehouse || "").toLowerCase();
    let ok = fullId.includes(keyword) || code.includes(keyword);
    if(fuzzyFields.includes("spec") && spec.includes(keyword)) ok = true;
    if(fuzzyFields.includes("color") && color.includes(keyword)) ok = true;
    if(fuzzyFields.includes("warehouse") && warehouse.includes(keyword)) ok = true;
    if(ok && !seen.has(d.id)){ seen.add(d.id); results.push(d); }
  });
  return results;
}

function initTabs(){
  buildInPage();
  buildOutPage();
  buildReservePage();
  buildLogPage();
  buildStatsPage();
  window.showTab("home");
  window.dispatchEvent(new Event("admin-ready"));
}

function buildAdminCard(d, i, actionsHtml){
  const w = String(i.warehouse || "").toLowerCase();
  let bgColor = "#f3f4f6", warehouseBg = "#e5e7eb", warehouseColor = "#555";
  if(w === "k38"){ bgColor = "#e8f1fb"; warehouseBg = "#dbeafe"; warehouseColor = "#2563eb"; }
  else if(w === "k39"){ bgColor = "#eaf7f1"; warehouseBg = "#dcfce7"; warehouseColor = "#16a34a"; }
  else if(w === "1"){ bgColor = "#f3ecff"; warehouseBg = "#ffedd5"; warehouseColor = "#ea580c"; }
  else if(w === "c9"){ bgColor = "#fdf2f8"; warehouseBg = "#fce7f3"; warehouseColor = "#db2777"; }
  let stockColor = "#22c55e"; const stockNum = Number(i.stock || 0);
  if(stockNum === 0) stockColor = "#ef4444"; else if(stockNum < 10) stockColor = "#f59e0b";
  const reserved = Array.isArray(i.reservedList) ? i.reservedList.reduce((s,r)=>s+Number(r.qty||0),0) : 0;
  const imageUrl = window.location.origin + "/images/" + (i.code || "") + ".jpg";
  const reserveHtml = reserved > 0
    ? `<span style="font-size:11px;padding:3px 8px;border-radius:999px;background:#ef4444;color:#fff;">留货 ${reserved}</span>`
    : `<span style="font-size:11px;padding:3px 8px;border-radius:999px;background:#e5e7eb;color:#666;">留货 0</span>`;
  return `<div style="background:${bgColor};padding:12px;border-radius:14px;margin-bottom:12px;">
    <div style="display:flex;align-items:center;gap:12px;">
      <img src="${imageUrl}" style="width:58px;height:58px;border-radius:8px;object-fit:cover;background:#fff;" onerror="this.style.display='none'">
      <div style="flex:1;"><div style="font-weight:600;font-size:15px;">${i.code || ""}</div>
      <div style="font-size:13px;color:#555;margin-top:2px;">${i.spec || "-"} | 色号 ${i.color || "-"}</div>
      <div style="margin-top:6px;">${reserveHtml}</div></div>
      <div style="text-align:right;"><div style="display:inline-block;font-size:11px;padding:4px 10px;border-radius:999px;background:${warehouseBg};color:${warehouseColor};font-weight:500;margin-bottom:6px;">${i.warehouse || "-"}</div>
      <div style="font-size:16px;font-weight:700;padding:6px 12px;border-radius:10px;background:${stockColor};color:#fff;">${i.stock}</div></div></div>
    <div style="margin-top:10px;padding-top:10px;border-top:1px solid rgba(0,0,0,0.06);">${actionsHtml}</div></div>`;
}

function escAttr(s){
  return String(s ?? "").replace(/&/g,"&amp;").replace(/"/g,"&quot;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
}

function editPanelHtml(id, i){
  return `<div style="margin-top:10px;padding:10px;background:rgba(47,125,209,0.06);border-radius:10px;border:1px solid rgba(47,125,209,0.15);">
    <div style="font-size:13px;font-weight:600;color:#2f7dd1;margin-bottom:8px;">修改信息（编号/色号/仓库改了会自动换记录）</div>
    <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
      <span style="font-size:12px;color:#666;">编号</span>
      <input id="edit_code_${id}" value="${escAttr(i.code||"")}" style="width:110px;padding:6px 8px;border:1px solid #ddd;border-radius:8px;">
      <span style="font-size:12px;color:#666;">规格</span>
      <input id="edit_spec_${id}" value="${escAttr(i.spec||"")}" style="width:100px;padding:6px 8px;border:1px solid #ddd;border-radius:8px;">
      <span style="font-size:12px;color:#666;">色号</span>
      <input id="edit_color_${id}" value="${escAttr(i.color||"")}" style="width:80px;padding:6px 8px;border:1px solid #ddd;border-radius:8px;">
      <span style="font-size:12px;color:#666;">仓库</span>
      <input id="edit_wh_${id}" value="${escAttr(i.warehouse||"")}" style="width:70px;padding:6px 8px;border:1px solid #ddd;border-radius:8px;">
      <span style="font-size:12px;color:#666;">每箱片数</span>
      <input id="edit_ppb_${id}" type="number" value="${i.piecesPerBox!=null&&i.piecesPerBox!==""?escAttr(i.piecesPerBox):""}" style="width:70px;padding:6px 8px;border:1px solid #ddd;border-radius:8px;">
      <button type="button" onclick="saveEdit('${id}')" style="padding:6px 14px;border:none;border-radius:8px;background:#2f7dd1;color:#fff;cursor:pointer;">保存修改</button>
    </div>
  </div>`;
}

function buildInPage(){
  const tab_in = $("tab_in");
  if(!tab_in) return;
  tab_in.innerHTML = `<h3>库存资料维护</h3><p style="font-size:13px;color:#666;margin:0 0 8px;">日常收货请使用入库管理。改编号/色号/仓库会自动换记录，库存和留货保留。</p><input id="in_search" placeholder="搜索编号"><button onclick="searchIn()">搜索</button><div id="in_result"></div>
  <h4 style="margin-top:25px;">新增库存资料</h4>
  <div>编号</div><input id="new_code"><div>规格</div><input id="new_spec"><div>色号</div><input id="new_color">
  <div>仓库</div><input id="new_warehouse" placeholder="自动转小写"><div>每箱片数（可空）</div><input id="new_piecesPerBox" type="number">
  <div>数量（箱）</div><input id="new_qty" type="number" step="0.01"><br><br><button onclick="addNewStock()">新增</button>`;
}

window.searchIn = async ()=>{
  const raw = $("in_search").value.trim(); if(!raw) return alert("请输入编号");
  const docs = await searchInventory('in',raw, ["code"]);
  if(!docs) return;
  const in_result = $("in_result"); in_result.innerHTML = "";
  if(!docs.length){ in_result.innerHTML = "未找到库存"; return; }
  docs.forEach(d=>{ const i=d.data();
    remember('in',d.id,i);
    const actions = `<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">数量：<input id="in_qty_${d.id}" type="number" step="0.01" style="width:100px;padding:6px 8px;border:1px solid #ddd;border-radius:8px;"><button onclick="inStock('${d.id}')" style="padding:6px 14px;border:none;border-radius:8px;background:#3498db;color:#fff;cursor:pointer;">入库</button></div>` + editPanelHtml(d.id, i);
    in_result.innerHTML += buildAdminCard(d,i,actions);
  });
};
function buildOutPage(){
  const tab_out = $("tab_out");
  if(!tab_out) return;
  tab_out.innerHTML=`<h3>出库</h3><input id="out_search" placeholder="搜索编号"><button onclick="searchOut()">搜索</button><div id="out_result"></div>`;
}

window.searchOut = async ()=>{
  const raw=$("out_search").value.trim(); if(!raw) return alert("请输入编号");
  const docs=await searchInventory('out',raw,["code","spec","color","warehouse"]);
  if(!docs) return;
  const out_result=$("out_result"); out_result.innerHTML="";
  if(!docs.length){ out_result.innerHTML="未找到库存"; return; }
  docs.forEach(d=>{ const i=d.data();
    remember('out',d.id,i);
    let actions=`<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:8px;"><span style="font-size:13px;color:#666;width:100%;">可售库存出库：</span>客户：<input id="out_c_${d.id}" style="width:100px;padding:6px 8px;border:1px solid #ddd;border-radius:8px;">数量：<input id="out_q_${d.id}" type="number" step="0.01" style="width:80px;padding:6px 8px;border:1px solid #ddd;border-radius:8px;"><select id="out_unit_${d.id}" style="padding:6px 8px;border:1px solid #ddd;border-radius:8px;"><option value="箱">箱</option><option value="片">片</option></select><button onclick="outStock('${d.id}')" style="padding:6px 14px;border:none;border-radius:8px;background:#e67e22;color:#fff;cursor:pointer;">出库</button></div>`;
    const list=Array.isArray(i.reservedList)?i.reservedList:[];
    if(list.length){ actions+=`<div style="margin-top:4px;padding:10px;background:rgba(231,76,60,0.06);border-radius:10px;border:1px solid rgba(231,76,60,0.15);"><div style="font-size:13px;font-weight:600;color:#c0392b;margin-bottom:8px;">从留货出库（可改数量）：</div>`;
      list.forEach((r,index)=>{ actions+=`<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:8px;"><span style="font-size:13px;min-width:120px;">客户：${r.customer||"未填"}（留 ${r.qty}）</span>本次：<input id="ship_q_${d.id}_${index}" type="number" step="0.01" value="${r.qty}" style="width:80px;padding:6px 8px;border:1px solid #ddd;border-radius:8px;"><button type="button" onclick="shipReserve('${d.id}',${index})" style="padding:6px 14px;border:none;border-radius:8px;background:#c0392b;color:#fff;cursor:pointer;">从留货出库</button></div>`; });
      actions+=`</div>`; }
    out_result.innerHTML+=buildAdminCard(d,i,actions);
  });
};

function buildReservePage(){
  const tab_reserve = $("tab_reserve");
  if(!tab_reserve) return;
  tab_reserve.innerHTML=`<h3>留货</h3><input id="re_search" placeholder="搜索编号"><button onclick="searchReserve()">搜索</button><div id="re_result"></div>
  <div style="display:flex;align-items:center;justify-content:space-between;margin-top:25px;margin-bottom:12px;flex-wrap:wrap;gap:10px;"><h4 style="margin:0;">留货清单</h4><button type="button" onclick="exportReserve()">导出留货信息</button></div>
  <div style="overflow-x:auto;"><table width="100%" style="border-collapse:collapse;min-width:480px;"><thead><tr style="background:linear-gradient(90deg,#3a8dde,#2f7dd1);color:#fff;"><th style="padding:10px 12px;text-align:left;">编号</th><th style="padding:10px 12px;text-align:left;">规格</th><th style="padding:10px 12px;text-align:left;">留货数量</th><th style="padding:10px 12px;text-align:left;">客户名</th><th style="padding:10px 12px;text-align:left;">操作</th></tr></thead><tbody id="reserveList"></tbody></table></div>`;
}

window.searchReserve=async()=>{ const raw=$("re_search").value.trim(); if(!raw) return alert("请输入编号");
  const docs=await searchInventory('re',raw,["code","spec","color","warehouse"]);
  if(!docs) return;
  const re_result=$("re_result"); re_result.innerHTML="";
  if(!docs.length){ re_result.innerHTML="未找到库存"; return; }
  docs.forEach(d=>{ const i=d.data(); remember("reserve",d.id,i); re_result.innerHTML+=buildAdminCard(d,i,`<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">客户：<input id="re_c_${d.id}" style="width:100px;padding:6px 8px;border:1px solid #ddd;border-radius:8px;">数量：<input id="re_q_${d.id}" type="number" style="width:80px;padding:6px 8px;border:1px solid #ddd;border-radius:8px;"><button onclick="reserveStock('${d.id}')" style="padding:6px 14px;border:none;border-radius:8px;background:#9b59b6;color:#fff;cursor:pointer;">留货</button></div>`); });
};
function buildLogPage(){
  const tab_log = $("tab_log");
  if(!tab_log) return;
  tab_log.innerHTML=`<h3>日志</h3><button onclick="downloadLogs()">下载CSV</button><table border="1" width="100%" style="margin-top:15px;border-collapse:collapse"><thead><tr><th>时间</th><th>类型</th><th>编号</th><th>规格</th><th>色号</th><th>数量</th><th>仓库</th><th>客户</th></tr></thead><tbody id="logTable"></tbody></table>`;
}
let salesBarChart=null, salesPieChart=null;
let adminRankedCache=[];
let adminSortBy="qty";
let adminLastPreset="month"; window.adminLastPreset="month";

function getRange(preset){
  const end=new Date(); end.setHours(23,59,59,999); const start=new Date(); start.setHours(0,0,0,0);
  if(preset==="week"){ const day=start.getDay()||7; start.setDate(start.getDate()-(day-1)); }
  else if(preset==="month") start.setDate(1);
  else if(preset==="year") start.setMonth(0,1);
  return {start,end};
}

function renderAdminStatsTable(){
  const list=[...adminRankedCache];
  if(adminSortBy==="count") list.sort((a,b)=>b.count-a.count||b.qty-a.qty);
  else list.sort((a,b)=>b.qty-a.qty||b.count-a.count);
  const tbody=$("statsTableBody");
  if(!tbody) return;
  if(!list.length){
    tbody.innerHTML=`<tr><td colspan="4" style="padding:16px;text-align:center;color:#888;">暂无数据</td></tr>`;
    return;
  }
  tbody.innerHTML=list.map((r,i)=>`<tr style="border-bottom:1px solid #eef2f6;"><td style="padding:10px 12px;">${i+1}</td><td style="padding:10px 12px;">${r.code}</td><td style="padding:10px 12px;">${r.qty}</td><td style="padding:10px 12px;">${r.count}</td></tr>`).join("");
}

window.setAdminSort=function(mode){
  adminSortBy=mode==="count"?"count":"qty";
  const q=$("admin_sort_qty"), c=$("admin_sort_count");
  if(q) q.style.background=adminSortBy==="qty"?"#2f7dd1":"";
  if(q) q.style.color=adminSortBy==="qty"?"#fff":"";
  if(c) c.style.background=adminSortBy==="count"?"#2f7dd1":"";
  if(c) c.style.color=adminSortBy==="count"?"#fff":"";
  renderAdminStatsTable();
};

function buildStatsPage(){
  const tab_stats = $("tab_stats");
  if(!tab_stats) return;
  tab_stats.innerHTML=`<h3>卖货分析（出库排行）</h3>
  <p style="font-size:13px;color:#666;margin-top:0;">不用搜编号。老板不登录也可看：打开 <a href="report.html" target="_blank">report.html</a></p>
  <div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:12px;align-items:center;">
  <button type="button" onclick="runSalesStats('today')">今天</button><button type="button" onclick="runSalesStats('week')">本周</button>
  <button type="button" onclick="runSalesStats('month')">本月</button><button type="button" onclick="runSalesStats('year')">本年</button>
  <span style="margin-left:8px;color:#888;">或</span><input type="date" id="stats_start"><span>~</span><input type="date" id="stats_end">
  <button type="button" onclick="runSalesStats('custom')">查询</button>
  <span style="margin-left:8px;color:#888;">仓库</span>
  <select id="stats_warehouse" onchange="runSalesStats(adminLastPreset||'month')" style="padding:6px 10px;border-radius:8px;border:1px solid #ddd;">
    <option value="">全部仓库</option>
    <option value="k38">k38</option>
    <option value="k39">k39</option>
    <option value="1">1</option>
    <option value="c9">C9</option>
  </select>
  </div>
  <div id="statsSummary" style="font-size:15px;font-weight:600;margin-bottom:16px;"></div>
  <div style="background:#fafbfd;border-radius:12px;padding:12px;margin-bottom:16px;"><div style="font-weight:600;margin-bottom:8px;">出库 Top 15</div><canvas id="salesBarChart" height="120"></canvas></div>
  <div style="background:#fafbfd;border-radius:12px;padding:12px;max-width:480px;margin-bottom:16px;"><div style="font-weight:600;margin-bottom:8px;">Top 10 占比</div><canvas id="salesPieChart" height="200"></canvas></div>
  <div style="display:flex;gap:8px;align-items:center;margin-bottom:10px;flex-wrap:wrap;">
    <span style="font-size:13px;color:#555;">排名排序：</span>
    <button type="button" id="admin_sort_qty" onclick="setAdminSort('qty')" style="background:#2f7dd1;color:#fff;">按出库数量</button>
    <button type="button" id="admin_sort_count" onclick="setAdminSort('count')">按出库次数</button>
  </div>
  <div style="overflow-x:auto;"><table width="100%" style="border-collapse:collapse;min-width:400px;"><thead><tr style="background:linear-gradient(90deg,#3a8dde,#2f7dd1);color:#fff;"><th style="padding:10px 12px;text-align:left;">排名</th><th style="padding:10px 12px;text-align:left;">编号</th><th style="padding:10px 12px;text-align:left;">出库总量</th><th style="padding:10px 12px;text-align:left;">出库次数</th></tr></thead><tbody id="statsTableBody"></tbody></table></div>`;
}

window.runSalesStats=async function(preset){
  window.adminLastPreset = adminLastPreset = preset || adminLastPreset || "month";
  let start,end;
  if(preset==="custom"){
    const sv=$("stats_start").value, ev=$("stats_end").value;
    if(!sv||!ev) return alert("请选择开始和结束日期");
    start=new Date(sv); start.setHours(0,0,0,0); end=new Date(ev); end.setHours(23,59,59,999);
  } else {
    const r=getRange(preset||"month"); start=r.start; end=r.end;
    const toI=d=>d.toISOString().split("T")[0];
    if($("stats_start")) $("stats_start").value=toI(start);
    if($("stats_end")) $("stats_end").value=toI(end);
  }
  const whFilter = (($("stats_warehouse") && $("stats_warehouse").value) || "").trim().toLowerCase();
  const summaryEl=$("statsSummary"); if(summaryEl) summaryEl.innerText="加载中…";
  try{
    const snap=await getDocs(query(
      collection(db,"logs"),
      where("timestamp",">=",start),
      where("timestamp","<=",end),
      orderBy("timestamp","desc")
    ));
    const map={}; let totalQty=0,totalOrders=0;
    snap.forEach(d=>{
      const l=d.data();
      if(l.undone || l.type !== "出库") return;
      if(whFilter && String(l.warehouse||"").toLowerCase() !== whFilter) return;
      const code=(l.code||"未知").toString(); const qty=Number(l.qty||0);
      if(!map[code]) map[code]={qty:0,count:0};
      map[code].qty+=qty; map[code].count+=1;
      totalQty+=qty; totalOrders+=1;
    });
    adminRankedCache=Object.entries(map).map(([code,v])=>({code,qty:Number(v.qty.toFixed(4)),count:v.count}));
    const whText = whFilter ? `（仓库 ${whFilter}）` : "";
    if(summaryEl) summaryEl.innerText=adminRankedCache.length?`共 ${totalOrders} 笔出库${whText}，总量 ${Number(totalQty.toFixed(2))}，涉及 ${adminRankedCache.length} 个编号`:`该时间段没有出库记录${whText}`;
    renderAdminStatsTable();
    const byQty=[...adminRankedCache].sort((a,b)=>b.qty-a.qty);
    const colors=["#3498db","#e67e22","#2ecc71","#9b59b6","#e74c3c","#1abc9c","#f39c12","#2980b9","#16a085","#c0392b","#8e44ad","#27ae60","#d35400","#34495e","#7f8c8d"];
    const top15=byQty.slice(0,15), top10=byQty.slice(0,10);
    if(typeof Chart!=="undefined"){
      if(salesBarChart){ salesBarChart.destroy(); salesBarChart=null; } if(salesPieChart){ salesPieChart.destroy(); salesPieChart=null; }
      const barCanvas=$("salesBarChart"), pieCanvas=$("salesPieChart");
      if(barCanvas) salesBarChart=new Chart(barCanvas,{type:"bar",data:{labels:top15.map(r=>r.code),datasets:[{label:"出库数量",data:top15.map(r=>r.qty),backgroundColor:colors.slice(0,top15.length)}]},options:{responsive:true,plugins:{legend:{display:false}},scales:{y:{beginAtZero:true}}}});
      if(pieCanvas) salesPieChart=new Chart(pieCanvas,{type:"pie",data:{labels:top10.map(r=>r.code),datasets:[{data:top10.map(r=>r.qty),backgroundColor:colors.slice(0,top10.length)}]},options:{responsive:true,plugins:{legend:{position:"bottom"}}}});
    }
  }catch(err){ console.error(err); if(summaryEl) summaryEl.innerText="统计失败："+(err.message||err); alert("统计失败："+(err.message||err)); }
};
