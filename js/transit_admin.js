import {excelDate,validateRoute,bangkokTime} from './transit_arrival.js?v=1226p';
import {saveManifest,transitRows} from './stock_transit_store.js';
/**
 * 后台在途管理 — 按提单分组表格
 * 1A 柜号只在同柜首行  2B 默认只展开第一个提单  3A+B 数量加粗+浅绿底
 */
import { auth, db } from "./firebase.js";
import {
  collection, doc, getDocs, addDoc, updateDoc, deleteDoc,
  query, limit, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";
import { renderAdminList } from "./transit_status.js?v=1226p";

function $(id){ return document.getElementById(id); }

function fmtTime(v){
  if(!v) return "-";
  try {
    var d = v.toDate ? v.toDate() : new Date(v);
    if(isNaN(d.getTime())) return "-";
    function p(n){ return String(n).padStart(2, "0"); }
    return d.getFullYear() + "-" + p(d.getMonth()+1) + "-" + p(d.getDate()) + " " + p(d.getHours()) + ":" + p(d.getMinutes());
  } catch(e){ return "-"; }
}

function normHeader(h){
  return String(h || "").trim().toLowerCase().replace(/\s+/g, "");
}


/** 规格统一：600*1200*9.0 → 600x1200（去掉厚度，* 改 x） */
function normalizeSpec(s){
  s = String(s == null ? "" : s).trim();
  if(!s) return "";
  s = s.replace(/[＊×✕✖*]/g, "x").replace(/X/g, "x").replace(/\s+/g, "");
  var parts = s.split("x").filter(function(p){ return p !== ""; });
  if(parts.length >= 2) return parts[0] + "x" + parts[1];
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

var HEADER_MAP = {
  "提单号": "blNo", "bl": "blNo", "blno": "blNo", "提单": "blNo",
  "柜号": "containerNo", "集装箱号": "containerNo", "containerno": "containerNo", "container": "containerNo",
  "型号": "code", "编号": "code", "code": "code",
  "色号": "color", "color": "color",
  "规格": "spec", "spec": "spec", "size": "spec",
  "备注": "remark", "remark": "remark", "note": "remark",
  "数量": "qty", "qty": "qty", "quantity": "qty",
  "到港港口":"destinationPort","目的港":"destinationPort","destinationport":"destinationPort","转港港口":"transshipmentPort","转港":"transshipmentPort","transshipmentport":"transshipmentPort","到港时间":"etaTime","etatime":"etaTime",
  "预计到港日期": "eta", "预计到港": "eta", "到港日期": "eta", "到港": "eta", "eta": "eta",
  "吸水率": "absorption", "牌子": "brand", "品牌": "brand",
  "颜色": "colorName", "重量": "weight", "片数": "pieces"
};

function rowFromExcel(obj){
  var out = {
    blNo: "", containerNo: "", code: "", color: "", spec: "", remark: "",
    qty: 0, eta: "", etaTime:"",destinationPort:"",transshipmentPort:"", absorption: "", brand: "", colorName: "", weight: "", pieces: "",
    status: "在途", reservations: []
  };
  Object.keys(obj).forEach(function(k){
    var field = HEADER_MAP[normHeader(k)] || HEADER_MAP[String(k).trim()];
    if(!field) return;
    var v = obj[k];
    if(v == null) v = "";
    if(field === "qty" || field === "pieces"){
      var n = Number(String(v).replace(/,/g, "").replace(/[^\d.-]/g, ""));
      out[field] = isNaN(n) ? 0 : n;
      if(field === "qty" && isNaN(Number(String(v).replace(/,/g, "")))){
        var raw = String(v).trim();
        if(raw && !out.remark) out.remark = raw;
      }
    } else if(field==="etaTime"&&typeof v==="number"&&v>=0&&v<1){
      const mins=Math.round(1440*v);out.etaTime=String(Math.floor(mins/60)).padStart(2,'0')+':'+String(mins%60).padStart(2,'0');
    } else if(field === "eta"){
      if(typeof v === "number" && v > 20000 && v < 80000 && window.XLSX && XLSX.SSF){
        try {
          var d = XLSX.SSF.parse_date_code(v);
          out.eta = d ? (d.y + "-" + String(d.m).padStart(2,"0") + "-" + String(d.d).padStart(2,"0")) : String(v);
        } catch(e){ out.eta = String(v); }
      } else if(Object.prototype.toString.call(v) === "[object Date]" && !isNaN(v.getTime())){
        out.eta = v.getFullYear() + "-" + String(v.getMonth()+1).padStart(2,"0") + "-" + String(v.getDate()).padStart(2,"0");
      } else {
        out.eta = String(v == null ? "" : v).trim();
      }
    } else if(field === "color" || field === "code" || field === "spec" || field === "remark" || field === "blNo" || field === "containerNo" || field === "brand" || field === "colorName" || field === "absorption" || field === "weight"){
      if(Object.prototype.toString.call(v) === "[object Date]" && !isNaN(v.getTime())){
        out[field] = v.getFullYear() + "-" + String(v.getMonth()+1).padStart(2,"0") + "-" + String(v.getDate()).padStart(2,"0");
      } else {
        out[field] = String(v == null ? "" : v).trim();
      }
    } else {
      out[field] = String(v == null ? "" : v).trim();
    }
  });
  out.eta=excelDate(out.eta);
  if(out.transshipmentPort==='直达')out.transshipmentPort='';
  return out;
}

var transitImportRows = [];

function renderTransitImportPreview(){
  var box = $("transitImportPreview");
  if(!box) return;
  if(!transitImportRows.length){
    box.innerHTML = "";
    return;
  }
  var html = '<div style="margin-top:12px;padding:10px;background:#fff;border:1px solid #bfdbfe;border-radius:10px;">';
  html += '<div style="font-weight:700;color:#1e40af;margin-bottom:8px;">箱单预览 ' + transitImportRows.length + ' 行，可改后再确认导入（还没写入在途）</div>';
  html += '<div style="overflow-x:auto;"><table style="width:100%;border-collapse:collapse;font-size:12px;min-width:980px;">';
  html += '<thead><tr style="background:#eff6ff;text-align:left;"><th style="padding:6px;">提单</th><th style="padding:6px;">柜号</th><th style="padding:6px;">编号</th><th style="padding:6px;">色号</th><th style="padding:6px;">规格</th><th style="padding:6px;">数量</th><th style="padding:6px;">到港日期</th><th>到港时间</th><th>到港港口</th><th>转港港口</th><th style="padding:6px;">牌子</th><th style="padding:6px;">备注</th><th style="padding:6px;"></th></tr></thead><tbody>';
  transitImportRows.forEach(function(it, idx){
    html += '<tr style="border-top:1px solid #e5e7eb;">';
    html += '<td style="padding:4px;"><input data-ti="blNo" data-i="' + idx + '" value="' + esc(it.blNo) + '" style="width:110px;padding:4px;border:1px solid #d1d5db;border-radius:6px;"></td>';
    html += '<td style="padding:4px;"><input data-ti="containerNo" data-i="' + idx + '" value="' + esc(it.containerNo) + '" style="width:110px;padding:4px;border:1px solid #d1d5db;border-radius:6px;"></td>';
    html += '<td style="padding:4px;"><input data-ti="code" data-i="' + idx + '" value="' + esc(it.code) + '" style="width:110px;padding:4px;border:1px solid #d1d5db;border-radius:6px;"></td>';
    html += '<td style="padding:4px;"><input data-ti="color" data-i="' + idx + '" value="' + esc(it.color) + '" style="width:70px;padding:4px;border:1px solid #d1d5db;border-radius:6px;"></td>';
    html += '<td style="padding:4px;"><input data-ti="spec" data-i="' + idx + '" value="' + esc(it.spec) + '" style="width:90px;padding:4px;border:1px solid #d1d5db;border-radius:6px;"></td>';
    html += '<td style="padding:4px;"><input data-ti="qty" data-i="' + idx + '" type="number" value="' + esc(it.qty) + '" style="width:70px;padding:4px;border:1px solid #d1d5db;border-radius:6px;"></td>';
    html += '<td style="padding:4px;"><input data-ti="eta" data-i="' + idx + '" value="' + esc(it.eta) + '" style="width:100px;padding:4px;border:1px solid #d1d5db;border-radius:6px;"></td>';
    for(const k of ['etaTime','destinationPort','transshipmentPort']){
      html+='<td><input style="width:125px" data-ti="'+k+'" data-i="'+idx+'" value="'+esc(it[k])+'"></td>';
    }
    html += '<td style="padding:4px;"><input data-ti="brand" data-i="' + idx + '" value="' + esc(it.brand) + '" style="width:70px;padding:4px;border:1px solid #d1d5db;border-radius:6px;"></td>';
    html += '<td style="padding:4px;"><input data-ti="remark" data-i="' + idx + '" value="' + esc(it.remark) + '" style="width:120px;padding:4px;border:1px solid #d1d5db;border-radius:6px;"></td>';
    html += '<td style="padding:4px;"><button type="button" data-ti-del="' + idx + '" style="padding:4px 8px;border:1px solid #fecaca;background:#fee2e2;color:#b91c1c;border-radius:6px;cursor:pointer;">删</button></td>';
    html += '</tr>';
  });
  html += '</tbody></table></div>';
  html += '<div style="margin-top:10px;display:flex;gap:8px;"><button type="button" id="btnTransitConfirmImport" style="padding:8px 16px;border:none;border-radius:8px;background:#16a34a;color:#fff;cursor:pointer;font-weight:700;">确认导入在途</button><button type="button" id="btnTransitCancelImport" style="padding:8px 14px;border:1px solid #d1d5db;border-radius:8px;background:#fff;cursor:pointer;">取消</button></div></div>';
  box.innerHTML = html;
  box.querySelectorAll("[data-ti]").forEach(function(inp){
    inp.onchange = inp.onblur = function(){
      var i = Number(inp.getAttribute("data-i"));
      var key = inp.getAttribute("data-ti");
      if(!transitImportRows[i]) return;
      transitImportRows[i][key] = key === "qty" ? (Number(inp.value) || 0) : String(inp.value || "").trim();
    };
  });
  box.querySelectorAll("[data-ti-del]").forEach(function(btn){
    btn.onclick = function(){
      transitImportRows.splice(Number(btn.getAttribute("data-ti-del")), 1);
      renderTransitImportPreview();
    };
  });
  var okBtn = $("btnTransitConfirmImport");
  if(okBtn) okBtn.onclick = function(){ window.confirmTransitImport(); };
  var cancelBtn = $("btnTransitCancelImport");
  if(cancelBtn) cancelBtn.onclick = function(){ transitImportRows = []; renderTransitImportPreview(); };
}

window.importTransitExcel = async function(){
  try {
    if(!auth.currentUser) return alert("请先登录");
    var fileEl = $("transitExcel");
    if(!fileEl || !fileEl.files || !fileEl.files[0]) return alert("请先选择 Excel 文件");
    if(typeof XLSX === "undefined") return alert("XLSX 未加载，请强制刷新页面 (Ctrl+Shift+R)");

    var wb = XLSX.read(await fileEl.files[0].arrayBuffer(), { type: "array", cellDates: false });
    var rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: "" });
    if(!rows.length) return alert("Excel 没有数据行");

    var lastBl = "", lastContainer = "";
    var parsed = [];
    var skipped = 0;
    for(var i = 0; i < rows.length; i++){
      var item = rowFromExcel(rows[i]);
      if(item.blNo&&item.blNo!==lastBl)lastContainer="";
      if(item.blNo) lastBl = item.blNo; else item.blNo = lastBl;
      if(item.containerNo) lastContainer = item.containerNo; else item.containerNo = lastContainer;

      if(!item.code){ skipped++; continue; }
      if(item.color != null) item.color = String(item.color).trim();
      item.spec = normalizeSpec(item.spec);
      parsed.push(item);
    }
    if(!parsed.length) return alert("没有识别到编号，请检查表头是否有型号/编号");
    transitImportRows = parsed;
    renderTransitImportPreview();
    alert("已读出 " + parsed.length + " 行" + (skipped ? "，跳过无编号 " + skipped + " 行" : "") + "。\n请先核对、修改，再点「确认导入在途」。还没有写入系统。");
  } catch(e){
    console.error(e);
    alert("读取箱单失败：" + ((e && e.message) || e));
  }
};

window.confirmTransitImport = async function(){
  try {
    if(!auth.currentUser) return alert("请先登录");
    var box = $("transitImportPreview");
    if(box){
      box.querySelectorAll("[data-ti]").forEach(function(inp){
        var i = Number(inp.getAttribute("data-i"));
        var key = inp.getAttribute("data-ti");
        if(!transitImportRows[i]) return;
        transitImportRows[i][key] = key === "qty" ? (Number(inp.value) || 0) : String(inp.value || "").trim();
      });
    }
    var lines = transitImportRows.filter(function(it){ return String(it.code || "").trim(); });
    if(!lines.length) return alert("没有可导入的行");
    if(!confirm("确认导入在途？\n共 " + lines.length + " 行\n写入后才会出现在在途列表。")) return;
    lines.forEach(item=>{item.spec=normalizeSpec(item.spec);});
    lines.forEach((item,i)=>{
      try{
        Object.assign(item,validateRoute({...item,eta:excelDate(item.eta)}));
        if(item.eta||item.destinationPort||item.transshipmentPort){
          item.etaSource="Excel 导入";item.etaUpdatedAt=serverTimestamp();
        }
      }catch(e){throw Error('第 '+(i+1)+' 行：'+e.message)}
    });
    await saveManifest(lines);
    alert("成功导入 "+lines.length+" 行");
    {
      transitImportRows = [];
      renderTransitImportPreview();
      var fileEl = $("transitExcel");
      if(fileEl) fileEl.value = "";
      window.reloadTransitAdmin?.(); window.loadInboundContainers?.();
    }
  } catch(e){
    console.error(e);
    alert("导入失败：" + ((e && e.message) || e));
  }
};

window.addTransitManual = async function(){
  try {
    if(!auth.currentUser) return alert("请先登录");
    var code = (($("tm_code") && $("tm_code").value) || "").trim();
    if(!code) return alert("请填写型号/编号（色号可以不填）");
    var item = {
      blNo: (($("tm_bl") && $("tm_bl").value) || "").trim(),
      containerNo: (($("tm_container") && $("tm_container").value) || "").trim(),
      code: code,
      color: (($("tm_color") && $("tm_color").value) || "").trim(),
      spec: normalizeSpec((($("tm_spec") && $("tm_spec").value) || "").trim()),
      remark: (($("tm_remark") && $("tm_remark").value) || "").trim(),
      qty: Number(($("tm_qty") && $("tm_qty").value) || 0) || 0,
      eta: (($("tm_eta") && $("tm_eta").value) || "").trim(),
      absorption: "", brand: "", colorName: "", weight: "", pieces: "",
      status: (($("tm_status") && $("tm_status").value) || "在途"),
      reservations: [],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    };
    Object.assign(item,validateRoute({...item,eta:excelDate(item.eta)}));
    if(item.eta){item.etaSource='手动新增';item.etaUpdatedAt=serverTimestamp()}
    await addDoc(collection(db, "in_transit"), item);
    alert("已新增\n同一柜号可继续新增其他型号");
    ["tm_code", "tm_color", "tm_spec", "tm_remark", "tm_qty"].forEach(function(id){
      if($(id)) $(id).value = "";
    });
    window.reloadTransitAdmin?.(); window.loadInboundContainers?.();
  } catch(e){
    console.error(e);
    alert("新增失败：" + ((e && e.message) || e));
  }
};

window.saveTransitReservations = async function(id){
  try {
    if(!auth.currentUser) return alert("请先登录");
    var box = $("res_box_" + id);
    if(!box) return alert("找不到预定编辑区，请先点「编辑」展开");
    var list = [];
    var incomplete = 0;
    box.querySelectorAll("[data-res-row]").forEach(function(row){
      var qtyEl = row.querySelector(".res-qty");
      var cusEl = row.querySelector(".res-customer");
      var qty = Number((qtyEl && qtyEl.value) || 0);
      var customer = ((cusEl && cusEl.value) || "").trim();
      if(qty > 0 && customer){
        list.push({ qty: qty, customer: customer });
      } else if(qty > 0 || customer){
        incomplete++;
      }
    });
    if(incomplete) return alert("有 " + incomplete + " 行预定不完整（数量和客户名都要填）");
    var total = list.reduce(function(s, r){ return s + Number(r.qty || 0); }, 0);
    var tip = list.length
      ? ("共 " + list.length + " 人预定，合计 " + total + "：\n" + list.map(function(r){ return r.customer + " ×" + r.qty; }).join("\n"))
      : "将清空该编号的全部预定";
    if(!confirm("确认保存预定？\n" + tip)) return;
    await updateDoc(doc(db, "in_transit", id), {
      reservations: list,
      updatedAt: serverTimestamp()
    });
    alert(list.length ? ("预定已保存（" + list.length + " 人）") : "已清空预定");
    window.reloadTransitAdmin?.(); window.loadInboundContainers?.();
  } catch(e){
    console.error(e);
    alert("保存失败：" + ((e && e.message) || e));
  }
};

window.addResRow = function(id){
  var box = $("res_box_" + id);
  if(!box) return alert("请先点「编辑」展开预定区域");
  var div = document.createElement("div");
  div.setAttribute("data-res-row", "1");
  div.style.cssText = "display:flex;gap:6px;margin-bottom:4px;flex-wrap:wrap;align-items:center;";
  var n = box.querySelectorAll("[data-res-row]").length + 1;
  div.innerHTML =
    '<span style="font-size:11px;color:#64748b;min-width:36px;">#' + n + "</span>" +
    '<input class="res-qty" type="number" placeholder="数量" style="width:80px;padding:4px 6px;border:1px solid #d1d5db;border-radius:6px;">' +
    '<input class="res-customer" placeholder="客户名 / 业务员" style="flex:1;min-width:120px;padding:4px 6px;border:1px solid #d1d5db;border-radius:6px;">' +
    '<button type="button" style="padding:4px 10px;border:1px solid #fecaca;background:#fee2e2;color:#b91c1c;border-radius:6px;cursor:pointer;">删</button>';
  div.querySelector("button").onclick = function(){ div.remove(); };
  box.appendChild(div);
  var cus = div.querySelector(".res-customer");
  if(cus) cus.focus();
};

window.deleteTransitItem = async function(id){
  try {
    if(!auth.currentUser) return alert("请先登录");
    if(!confirm("确定删除？建议改为「已入库」或「取消」保留历史。")) return;
    await deleteDoc(doc(db, "in_transit", id));
    alert("已删除");
    window.reloadTransitAdmin?.(); window.loadInboundContainers?.();
  } catch(e){
    alert("删除失败：" + ((e && e.message) || e));
  }
};

async function loadList(){
  const snap=await transitRows(($("transitFilter")?.value || "active")!=="active");
  var list = [];
  snap.forEach(function(d){ list.push(Object.assign({ id: d.id }, d.data())); });
  list.sort(function(a, b){
    var ta = a.updatedAt && a.updatedAt.toDate ? a.updatedAt.toDate().getTime() : 0;
    var tb = b.updatedAt && b.updatedAt.toDate ? b.updatedAt.toDate().getTime() : 0;
    return tb - ta;
  });
  return list;
}

window.reloadTransitAdmin = async function(){
  var box = $("transitList");
  if(!box) return;
  box.innerHTML = '<div style="color:#666;padding:12px;">加载中…</div>';
  try {
    renderAdminList(await loadList());
  } catch(e){
    console.error(e);
    box.innerHTML = '<div style="color:#b91c1c;padding:12px;">加载失败：' + ((e && e.message) || e) +
      '<br>若提示权限，请在 Firebase 规则中允许 in_transit 读写</div>';
  }
};

window.exportTransit = async function(){
  try {
    if(typeof XLSX === "undefined") return alert("XLSX 未加载，请强制刷新页面");
    var list = await loadList();
    var filter = ($("transitFilter") && $("transitFilter").value) || "active";
    var kw = (($("transitSearch") && $("transitSearch").value) || "").trim().toLowerCase();
    var filtered = list.filter(function(item){
      var st = item.status || "在途";
      if(filter === "active" && st !== "在途" && st !== "已到港") return false;
      if(filter === "history" && st !== "已入库" && st !== "取消") return false;
      if(filter !== "active" && filter !== "history" && filter !== "all" && st !== filter) return false;
      if(kw){
        var hay = [item.blNo, item.containerNo, item.code, item.color, item.spec, item.remark]
          .map(function(x){ return String(x || "").toLowerCase(); }).join(" ");
        if(hay.indexOf(kw) < 0) return false;
      }
      return true;
    });
    if(!filtered.length) return alert("当前筛选条件下没有可导出的在途记录");
    function fmtEta(v){
      if(v == null || v === "") return "";
      try {
        if(v && v.toDate) v = v.toDate();
        var d = (v instanceof Date) ? v : new Date(v);
        if(!isNaN(d.getTime()) && d.getFullYear() > 1990){
          function p(n){ return String(n).padStart(2,"0"); }
          return d.getFullYear() + "-" + p(d.getMonth()+1) + "-" + p(d.getDate());
        }
      } catch(e){}
      return String(v);
    }
    function fmtRes(arr){
      if(!Array.isArray(arr) || !arr.length) return "";
      return arr.map(function(r){
        return (r.customer || "") + "×" + (r.qty || 0);
      }).join("；");
    }
    function fmtUp(v){
      if(!v) return "";
      try {
        var d = v.toDate ? v.toDate() : new Date(v);
        if(isNaN(d.getTime())) return "";
        function p(n){ return String(n).padStart(2,"0"); }
        return d.getFullYear() + "-" + p(d.getMonth()+1) + "-" + p(d.getDate()) + " " + p(d.getHours()) + ":" + p(d.getMinutes());
      } catch(e){ return ""; }
    }
    var rows = filtered.map(function(item){
      return {
        "提单号": item.blNo || "",
        "柜号": item.containerNo || "",
        "型号": item.code || "",
        "色号": item.color || "",
        "规格": normalizeSpec(item.spec) || item.spec || "",
        "数量": Number(item.qty || 0),
        "状态": item.status || "在途",
        "预计到港日期": fmtEta(item.eta),"到港时间": item.etaTime||"","到港港口":item.destinationPort||"","转港港口":item.transshipmentPort||"","到港信息更新":bangkokTime(item.etaUpdatedAt),"到港来源":item.etaSource||"",
        "备注": item.remark || "",
        "预定": fmtRes(item.reservations),
        "吸水率": item.absorption || "",
        "牌子": item.brand || "",
        "颜色": item.colorName || "",
        "重量": item.weight || "",
        "片数": item.pieces || "",
        "更新时间": fmtUp(item.updatedAt)
      };
    });
    rows.sort(function(a, b){
      return String(a["提单号"]).localeCompare(String(b["提单号"]), "zh-CN")
        || String(a["柜号"]).localeCompare(String(b["柜号"]), "zh-CN")
        || String(a["型号"]).localeCompare(String(b["型号"]), "zh-CN");
    });
    var headers = ["提单号","柜号","型号","色号","规格","数量","状态","预计到港","备注","预定","吸水率","牌子","颜色","重量","片数","更新时间"];
    var wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows, { header: headers }), "在途货物");
    var name = "在途货物_" + new Date().toISOString().split("T")[0] + ".xlsx";
    XLSX.writeFile(wb, name);
    alert("导出成功！共 " + rows.length + " 条\n（按当前筛选/搜索）");
  } catch(e){
    console.error(e);
    alert("导出失败：" + ((e && e.message) || e));
  }
};

function ensureTransitUI(){
  var pairs = [
    ["btnTransitImport", function(){ window.importTransitExcel(); }],
    ["btnTransitAdd", function(){ window.addTransitManual(); }],
    ["btnTransitReload", function(){ window.reloadTransitAdmin(); }],
    ["btnTransitExport", function(){ window.exportTransit(); }]
  ];
  pairs.forEach(function(pair){
    var el = $(pair[0]);
    if(el && !el.__bound){
      el.__bound = true;
      el.onclick = pair[1];
    }
  });
  var filter = $("transitFilter");
  if(filter && !filter.__bound){
    filter.onchange = function(){ window.reloadTransitAdmin(); };
    filter.__bound = true;
  }
  var search = $("transitSearch");
  if(search && !search.__bound){
    search.__bound = true;
    search.addEventListener("keydown", function(e){
      if(e.key === "Enter") window.reloadTransitAdmin();
    });
  }
}

function hookShowTab(){
  function tryHook(){
    if(typeof window.showTab !== "function") return false;
    if(window.__transitHooked) return true;
    var orig = window.showTab;
    window.showTab = function(name){
      orig.apply(this, arguments);
      if(name === "transit"){
        ensureTransitUI();
        window.reloadTransitAdmin();
      }
    };
    window.__transitHooked = true;
    return true;
  }
  if(tryHook()) return;
  var n = 0;
  var t = setInterval(function(){
    n++;
    if(tryHook() || n > 40) clearInterval(t);
  }, 200);
}

function boot(){
  ensureTransitUI();
  hookShowTab();
  console.log("transit_admin.js ready v20261001c OK");
}

if(document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
else boot();
setInterval(ensureTransitUI, 2000);
