import {displayed} from './stock_store.js';
/**
 * Pack fields: boxWeight / packaging. Labels follow tile_lang.
 * v20260902i
 */
import { db } from "./firebase.js";
import {
  collection, getDocs
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

function $(id){ return document.getElementById(id); }
function packLang(){
  try {
    var v = localStorage.getItem("tile_lang");
    if (v === "en" || v === "th" || v === "zh") return v;
  } catch (e) {}
  if (window.I18N && I18N.getLang) return I18N.getLang();
  return "zh";
}
function L(zh, en, th){
  var l = packLang();
  if (l === "en") return en == null ? zh : en;
  if (l === "th") return th == null ? zh : th;
  return zh;
}

function ensureNewPackFields(){
  var ppb = $("new_piecesPerBox");
  if(!ppb) return;
  if($("new_boxWeight")) return;
  var wrap = document.createElement("div");
  wrap.id = "new_pack_fields";
  wrap.innerHTML =
    '<div style="margin-top:8px;">' + L("\u4e00\u7bb1\u591a\u91cdkg\uff08\u53ef\u7a7a\uff09", "Weight/box kg (optional)", "\u0e19\u0e49\u0e33\u0e2b\u0e19\u0e31\u0e01/\u0e01\u0e25\u0e48\u0e2d\u0e07 kg (\u0e27\u0e48\u0e32\u0e07\u0e44\u0e14\u0e49)") + '</div>' +
    '<input id="new_boxWeight" type="number" step="0.01">' +
    '<div style="margin-top:8px;">' + L("\u5305\u88c5\uff08\u53ef\u7a7a\uff09", "Packaging (optional)", "\u0e1a\u0e23\u0e23\u0e08\u0e38\u0e20\u0e31\u0e13\u0e11\u0e4c (\u0e27\u0e48\u0e32\u0e07\u0e44\u0e14\u0e49)") + '</div>' +
    '<input id="new_packaging" placeholder="' + L("\u5982\u7eb8\u7bb1", "e.g. carton", "\u0e40\u0e0a\u0e48\u0e19 \u0e01\u0e25\u0e48\u0e2d\u0e07") + '">';
  var next = ppb.nextSibling;
  while(next && next.nodeType === 3) next = next.nextSibling;
  if(next && next.parentNode === ppb.parentNode) ppb.parentNode.insertBefore(wrap, next);
  else ppb.parentNode.appendChild(wrap);
}

function injectEditPackFields(root){
  if(!root) return;
  root.querySelectorAll("[id^='edit_ppb_']").forEach(function(ppb){
    var id = ppb.id.replace("edit_ppb_", "");
    if($("edit_bw_" + id)) return;
    var btn = ppb.parentNode && ppb.parentNode.querySelector("button[onclick*='saveEdit']");
    var frag = document.createElement("span");
    frag.style.cssText = "display:contents";
    frag.innerHTML =
      '<span style="font-size:12px;color:#666;">' + L("\u4e00\u7bb1\u591a\u91cd(kg)", "kg/box", "\u0e01\u0e01./\u0e01\u0e25\u0e48\u0e2d\u0e07") + '</span>' +
      '<input id="edit_bw_' + id + '" type="number" step="0.01" style="width:70px;padding:6px 8px;border:1px solid #ddd;border-radius:8px;">' +
      '<span style="font-size:12px;color:#666;">' + L("\u5305\u88c5", "Packaging", "\u0e1a\u0e23\u0e23\u0e08\u0e38\u0e20\u0e31\u0e13\u0e11\u0e4c") + '</span>' +
      '<input id="edit_pack_' + id + '" placeholder="' + L("\u5982\u7eb8\u7bb1", "e.g. carton", "\u0e40\u0e0a\u0e48\u0e19 \u0e01\u0e25\u0e48\u0e2d\u0e07") + '" style="width:80px;padding:6px 8px;border:1px solid #ddd;border-radius:8px;">';
    if(btn) ppb.parentNode.insertBefore(frag, btn);
    else ppb.parentNode.appendChild(frag);
    const d=displayed('in',id);
      var bw = $("edit_bw_" + id);
      var pk = $("edit_pack_" + id);
      if(bw && d.boxWeight != null && d.boxWeight !== "") bw.value = d.boxWeight;
      if(pk && d.packaging) pk.value = d.packaging;
  });
}

window.exportInventory = async function(){
    try{
      if(typeof XLSX === "undefined") return alert("XLSX \u672a\u52a0\u8f7d");
      var snap = await getDocs(collection(db,"inventory"));
      var warehouseMap = {}, allRows = [];
      snap.forEach(function(d){
        var i = d.data();
        if(i.hidden) return;
        var reserved = 0;
        if(Array.isArray(i.reservedList)) i.reservedList.forEach(function(r){ if(r) reserved += Number(r.qty||r.quantity||0); });
        var row = {
          "\u7f16\u53f7": i.code||"", "\u89c4\u683c": i.spec||"", "\u8272\u53f7": i.color||"",
          "\u6570\u91cf": Number(i.stock||0), "\u6240\u5728\u4ed3\u5e93": i.warehouse||"", "\u7559\u8d27": reserved,
          "\u6bcf\u7bb1\u7247\u6570": i.piecesPerBox||"", "\u4e00\u7bb1\u591a\u91cd": i.boxWeight||"", "\u5305\u88c5": i.packaging||""
        };
        var w = (i.warehouse||"\u672a\u5206\u7c7b").toString().replace(/[\\\/\?\*\[\]\:]/g,"_").trim().substring(0,31)||"\u672a\u5206\u7c7b";
        if(!warehouseMap[w]) warehouseMap[w]=[];
        warehouseMap[w].push(row);
        allRows.push(row);
      });
      if(!Object.keys(warehouseMap).length) return alert("\u6ca1\u6709\u53ef\u5bfc\u51fa\u7684\u6570\u636e");
      var wb = XLSX.utils.book_new();
      for(var w in warehouseMap) XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(warehouseMap[w]), w);
      allRows.sort(function(a,b){
        var s = String(a["\u89c4\u683c"]||"").localeCompare(String(b["\u89c4\u683c"]||""),"zh-CN"); if(s) return s;
        var q = Number(a["\u6570\u91cf"]||0)-Number(b["\u6570\u91cf"]||0); if(q) return q;
        return String(a["\u7f16\u53f7"]||"").localeCompare(String(b["\u7f16\u53f7"]||""),"zh-CN");
      });
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(allRows), "\u5168\u90e8\u6392\u5e8f");
      XLSX.writeFile(wb, "\u5f53\u524d\u5e93\u5b58_" + new Date().toISOString().split("T")[0] + ".xlsx");
      alert("\u5bfc\u51fa\u6210\u529f\uff01");
    }catch(err){ alert("\u5bfc\u51fa\u5931\u8d25\uff1a" + (err.message||err)); }
  };
function watchInResult(){
  var box = $("in_result");
  if(!box || box.__packObs) return;
  box.__packObs = true;
  var obs = new MutationObserver(function(){ injectEditPackFields(box); });
  obs.observe(box, { childList: true, subtree: true });
}
function boot(){
  ensureNewPackFields(); watchInResult();
}
if(document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
else boot();
var tries = 0;
var timer = setInterval(function(){
  tries++;
  ensureNewPackFields(); watchInResult();
  if(($("new_boxWeight") && $("new_piecesPerBox")) || tries > 30) clearInterval(timer);
}, 500);
console.log("admin_pack.js ready v20260902i");
window.addEventListener('admin-ready',boot);
