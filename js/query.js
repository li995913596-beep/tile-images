import {readInventory,clearInventoryCache} from './public_inventory.js?v=rel29b';

/** 规格统一：600*1200*9.0 -> 600x1200（去掉厚度，* 改 x） */
function normalizeSpec(s){
  s = String(s == null ? "" : s).trim();
  if(!s) return "";
  s = s.replace(/[＊×✕✖*]/g, "x").replace(/X/g, "x").replace(/\s+/g, "");
  var parts = s.split("x").filter(function(p){ return p !== ""; });
  if(parts.length >= 2) return parts[0] + "x" + parts[1];
  return s;
}

function escHtml(s){return String(s==null?"":s).replace(/[&<>"']/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c];});}
function tt(key, vars){
  return (window.I18N && window.I18N.t(key, vars)) || key;
}

/* 汇总留货数量 + 客户明细 */
function getReserveInfo(item){
  const list = Array.isArray(item.reservedList) ? item.reservedList : [];
  const total = Number.isFinite(Number(item.reserved)) ? Number(item.reserved) : list.reduce((s, r) => s + Number(r.qty || 0), 0);
  const detail = list
    .filter(r => r && (r.customer || r.qty))
    .map(r => {
      const name = (r.customer || tt("reserve.unknown")).toString();
      const qty = Number(r.qty || 0);
      return `${name}(${qty})`;
    })
    .join("、");
  return { total, detail };
}

function formatPackLine(item){
  var parts = [];
  if(item.piecesPerBox != null && item.piecesPerBox !== "" && Number(item.piecesPerBox) > 0){
    parts.push(tt("pack.pcsBox", { n: Number(item.piecesPerBox) }));
  }
  if(item.boxWeight != null && item.boxWeight !== "" && Number(item.boxWeight) > 0){
    parts.push(Number(item.boxWeight) + "kg");
  }
  var pack = (item.packaging || "").toString().trim();
  if(pack) parts.push(pack);
  return parts.length ? parts.join(" · ") : "";
}

window.clearInventoryCache = clearInventoryCache;
let activeQuery=0;
const setStatus=message=>{
  const el=document.getElementById('stockAsOf');
  if(el)el.textContent=message;
};
async function getInventory(force,request){
  setStatus('正在核对实时库存…');
  showReserveOverdueBanner([]);
  const rows=await readInventory(force);
  if(request!==activeQuery)return [];
  const items=[];
  for(const item of rows){
    const {total,detail}=getReserveInfo(item);
    if(Number(item.stock)===0 && !total)continue;
    items.push({...item,_id:item.key,reserved:total,reserveDetail:detail,
      _code:String(item.code||'').toLowerCase(),
      _spec:normalizeSpec(item.spec||'').toLowerCase(),
      _color:String(item.color||'').toLowerCase(),
      _warehouse:String(item.warehouse||'').toLowerCase(),
      _fullId:item.key.toLowerCase()});
  }
  setStatus('库存核对时间 '+new Date().toLocaleString());
  showReserveOverdueBanner(items);
  return items;
}

function parseReserveAt(at){
  if(at == null || at === "") return null;
  try {
    if(Array.isArray(at._stockTime))return new Date(at._stockTime[0]*1000+at._stockTime[1]/1e6);
    var d = new Date(at);
    return isNaN(d.getTime()) ? null : d;
  } catch(e){ return null; }
}

function collectOverdueReserves(items){
  var overdue = [];
  (items || []).forEach(function(item){
    (item.reservedList || []).forEach(function(r){
      if(!r || !(Number(r.qty || 0) > 0)) return;
      var d = parseReserveAt(r.at);
      if(!d) return;
      var days = Math.floor((Date.now() - d.getTime()) / 86400000);
      if(days >= 30){
        overdue.push({
          code: item.code || "",
          customer: r.customer || tt("reserve.unknown"),
          qty: r.qty,
          days: days
        });
      }
    });
  });
  overdue.sort(function(a, b){ return b.days - a.days; });
  return overdue;
}

var reserveBannerOpen = false;
function showReserveOverdueBanner(items){
  var el = document.getElementById("reserveBanner");
  if(!el) return;
  var overdue = collectOverdueReserves(items);
  if(!overdue.length){
    el.style.display = "none";
    el.innerHTML = "";
    return;
  }
  var lines = overdue.slice(0, 8).map(function(o){
    return "· " + o.code + " / " + o.customer + " ×" + o.qty + " " + tt("banner.overdueItem", { days: o.days });
  }).join("<br>");
  if(overdue.length > 8) lines += "<br>" + tt("banner.more", { n: overdue.length - 8 });
  el.style.display = "block";
  el.innerHTML =
    '<div style="border-radius:12px;background:linear-gradient(90deg,#fef2f2,#fff7ed);border:1px solid #fecaca;color:#9a3412;font-size:14px;line-height:1.5;overflow:hidden;">' +
      '<button type="button" id="reserveBannerToggle" style="width:100%;text-align:left;padding:10px 14px;border:none;background:transparent;color:#9a3412;font-weight:700;cursor:pointer;">' +
        (reserveBannerOpen ? "▾ " : "▸ ") + tt("banner.overdueTitle", { n: overdue.length }) +
      "</button>" +
      '<div id="reserveBannerBody" style="display:' + (reserveBannerOpen ? "block" : "none") + ';padding:0 14px 10px;font-size:13px;">' + lines + "</div>" +
    "</div>";
  var btn = document.getElementById("reserveBannerToggle");
  if(btn) btn.onclick = function(){
    reserveBannerOpen = !reserveBannerOpen;
    showReserveOverdueBanner(items);
  };
}

window.searchData = async function(){
  const searchInput = document.getElementById("searchInput");
  const resultDiv = document.getElementById("result");
  const request=++activeQuery;
  const raw = searchInput.value.trim();
  const keyword = raw.toLowerCase();
  resultDiv.innerHTML = "";
  if (!raw) {
    setStatus("");
    resultDiv.innerHTML = tt("msg.needKeyword");
    return;
  }
  resultDiv.textContent=tt('msg.searching');
  let list = [];
  try {
    const all = await getInventory(false,request);
    if(request!==activeQuery)return;
    const kwSpec = normalizeSpec(raw).toLowerCase();
    list = all.filter(item =>
      item._fullId.includes(keyword) ||
      item._code.includes(keyword) ||
      item._spec.includes(keyword) ||
      (kwSpec && item._spec.includes(kwSpec)) ||
      item._color.includes(keyword) ||
      item._warehouse.includes(keyword)
    );
  } catch (e) {
    if(request!==activeQuery)return;
    setStatus('未能核实实时库存，请重新查询');
    resultDiv.innerHTML = tt("msg.searchFail");
    return;
  }
  if (list.length === 0) {
    resultDiv.innerHTML = tt("msg.notFound");
    return;
  }
  list.sort((a, b) => {
    const ca = String(a.code || "").toLowerCase();
    const cb = String(b.code || "").toLowerCase();
    const exactA = ca === keyword ? 0 : (ca.startsWith(keyword) ? 1 : 2);
    const exactB = cb === keyword ? 0 : (cb.startsWith(keyword) ? 1 : 2);
    if (exactA !== exactB) return exactA - exactB;
    return ca.localeCompare(cb, "zh-CN");
  });

  const isDesktop = window.innerWidth >= 768;

  if (isDesktop) {
    let html = `
      <div class="result-table">
        <div class="result-header">
          <div>${tt("col.image")}</div>
          <div>${tt("col.code")}</div>
          <div>${tt("col.spec")}</div>
          <div>${tt("col.color")}</div>
          <div>${tt("col.stock")}</div>
          <div>${tt("col.reserve")}</div>
          <div>${tt("col.warehouse")}</div>
        </div>
    `;
    list.forEach(item => {
      const imageUrl = window.location.origin + "/images/" + item.code + ".jpg";
      const stockColor = item.stock > 10 ? "#2ecc71" : item.stock > 0 ? "#f39c12" : "#e74c3c";
      const reserveHtml = item.reserved > 0
        ? `${item.reserved}${item.reserveDetail ? "<br><span style=\"font-size:12px;color:#c0392b;\">" + escHtml(item.reserveDetail) + "</span>" : ""}`
        : "0";
      html += `
        <div class="result-row">
          <div onclick="openModal('${imageUrl}')">
            <img src="${imageUrl}" style="width:50px;height:50px;border-radius:6px;object-fit:cover;" onerror="this.style.display='none'">
          </div>
          <div>${item.code}${formatPackLine(item) ? `<div style="font-size:11px;color:#64748b;margin-top:2px;">${formatPackLine(item)}</div>` : ""}</div>
          <div>${normalizeSpec(item.spec) || item.spec || "-"}</div>
          <div>${item.color||"-"}</div>
          <div style="font-weight:700;color:${stockColor}">${item.stock}</div>
          <div>${reserveHtml}</div>
          <div>${item.warehouse}</div>
        </div>
      `;
    });
    html += `</div>`;
    resultDiv.innerHTML = html;
    return;
  }

  let mobileHtml = "";
  list.forEach(item => {
    const imageUrl = window.location.origin + "/images/" + item.code + ".jpg";
    const stockColor = item.stock > 10 ? "#2ecc71" : item.stock > 0 ? "#f39c12" : "#e74c3c";
    const warehouseBg = "#eef3f8";
    const warehouseColor = "#2c3e50";
    let reserveHtml = `<span style="font-size:11px;padding:3px 8px;border-radius:999px;background:#e5e7eb;color:#666;">${tt("reserve.none")}</span>`;
    if (item.reserved > 0) {
      reserveHtml = `<div style="margin-top:2px;"><span style="font-size:11px;padding:3px 8px;border-radius:999px;background:#ef4444;color:#fff;">${tt("reserve.has", { n: item.reserved })}</span>${item.reserveDetail ? `<div style="margin-top:4px;font-size:12px;color:#c0392b;line-height:1.4;">${tt("reserve.customer")}${escHtml(item.reserveDetail)}</div>` : ""}</div>`;
    }
    mobileHtml += `
      <div class="card" style="display:flex;align-items:center;gap:12px;">
        <div onclick="openModal('${imageUrl}')">
          <img src="${imageUrl}" style="width:58px;height:58px;border-radius:8px;object-fit:cover;" onerror="this.style.display='none'">
        </div>
        <div style="flex:1;min-width:0;">
          <div style="font-weight:600;font-size:15px;">${item.code}</div>
          <div style="font-size:13px;color:#555;margin-top:2px;">${normalizeSpec(item.spec) || item.spec || "-"} | ${tt("col.color")} ${item.color}</div>
          ${formatPackLine(item) ? `<div style="font-size:12px;color:#64748b;margin-top:3px;">${formatPackLine(item)}</div>` : ""}
          <div style="margin-top:6px;">${reserveHtml}</div>
        </div>
        <div style="text-align:right;flex-shrink:0;">
          <div style="display:inline-block;font-size:11px;padding:4px 10px;border-radius:999px;background:${warehouseBg};color:${warehouseColor};font-weight:500;margin-bottom:6px;">${item.warehouse}</div>
          <div style="font-size:16px;font-weight:700;padding:6px 12px;border-radius:10px;background:${stockColor};color:#fff;">${item.stock}</div>
        </div>
      </div>
    `;
  });
  resultDiv.innerHTML = mobileHtml;
};

function startQueries(){
  const btnSearch = document.getElementById("btnSearch");
  const btnRefresh = document.getElementById("btnRefresh");
  const searchInput = document.getElementById("searchInput");
  const resultDiv = document.getElementById("result");
  if (btnSearch) btnSearch.addEventListener("click", window.searchData);
  if (searchInput) {
    searchInput.addEventListener('input',()=>{
      ++activeQuery;
      resultDiv.innerHTML='';
      setStatus('');
    });
    searchInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        window.searchData();
      }
    });
  }
  if (btnRefresh) {
    btnRefresh.addEventListener("click", async () => {
      const request=++activeQuery;
      if (searchInput) searchInput.value = "";
      if (resultDiv) {
        resultDiv.innerHTML = "<div style='padding:16px;color:#666;font-size:14px;'>" + tt("msg.refreshing") + "</div>";
      }
      try {
        const items = await getInventory(true,request);
        if(request!==activeQuery)return;
        if (resultDiv) {
          resultDiv.innerHTML = "<div style='padding:16px;color:#16a34a;font-size:14px;'>" + tt("msg.refreshed", { n: items.length }) + "</div>";
        }
      } catch (e) {
        if(request!==activeQuery)return;
        setStatus('未能核实实时库存，请重新查询');
        if (resultDiv) {
          resultDiv.innerHTML = "<div style='padding:16px;color:#b91c1c;font-size:14px;'>" + tt("msg.refreshFail") + "</div>";
        }
      }
    });
  }
  window.addEventListener('tile-lang-change',()=>{
    if(searchInput && searchInput.value.trim())window.searchData();
  });
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",startQueries);else startQueries();
