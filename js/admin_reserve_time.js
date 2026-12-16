import {displayed,guard,submit} from './stock_store.js';
import {changeHold,check,quantity} from './stock_engine.js';
/**
 * 留货时间 + 超过30天提醒 + 修改留货（数量/时间/客户）
 * 新留货写入 at(ISO)；旧记录无时间显示「无时间」，不计入超期
 * 修改数量时：增加从可售扣，减少退回可售
 */
import { db } from "./firebase.js";
import {
  collection, getDocs, query, where
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

function $(id){ return document.getElementById(id); }

function parseReserveAt(at){
  if(at == null || at === "") return null;
  try {
    if(at.toDate) return at.toDate();
    const d = new Date(at);
    return isNaN(d.getTime()) ? null : d;
  } catch(e){ return null; }
}

function reserveDays(at){
  const d = parseReserveAt(at);
  if(!d) return null;
  return Math.floor((Date.now() - d.getTime()) / 86400000);
}

function fmtReserveAt(at){
  const d = parseReserveAt(at);
  if(!d) return "无时间";
  function p(n){ return String(n).padStart(2, "0"); }
  return d.getFullYear() + "-" + p(d.getMonth()+1) + "-" + p(d.getDate()) + " " + p(d.getHours()) + ":" + p(d.getMinutes());
}

/** ISO / Date → datetime-local value (YYYY-MM-DDTHH:mm) */
function toDatetimeLocalValue(at){
  const d = parseReserveAt(at) || new Date();
  function p(n){ return String(n).padStart(2, "0"); }
  return d.getFullYear() + "-" + p(d.getMonth()+1) + "-" + p(d.getDate()) + "T" + p(d.getHours()) + ":" + p(d.getMinutes());
}

/** datetime-local value → ISO string */
function fromDatetimeLocalValue(val){
  if(!val) return new Date().toISOString();
  const d = new Date(val);
  if(isNaN(d.getTime())) return new Date().toISOString();
  return d.toISOString();
}

function esc(s){
  var t = String(s == null ? "" : s);
  var out = "";
  for(var i = 0; i < t.length; i++){
    var c = t.charAt(i);
    if(c === "&") out += "\u0026amp;";
    else if(c === "<") out += "\u0026lt;";
    else if(c === ">") out += "\u0026gt;";
    else if(c === '"') out += "\u0026quot;";
    else out += c;
  }
  return out;
}
function closeEditModal(){
  var m = document.getElementById("reserveEditModal");
  if(m) m.remove();
}

function openEditModal(opts){
  closeEditModal();
  var overlay = document.createElement("div");
  overlay.id = "reserveEditModal";
  overlay.style.cssText = "position:fixed;inset:0;z-index:9999;background:rgba(15,23,42,0.45);display:flex;align-items:center;justify-content:center;padding:16px;";
  overlay.innerHTML =
    '<div style="background:#fff;border-radius:14px;width:100%;max-width:420px;box-shadow:0 20px 50px rgba(0,0,0,0.2);overflow:hidden;">' +
      '<div style="padding:14px 16px;background:#f8fafc;border-bottom:1px solid #e2e8f0;font-weight:700;color:#1f2937;font-size:15px;">修改留货</div>' +
      '<div style="padding:16px;">' +
        '<div style="font-size:12px;color:#64748b;margin-bottom:12px;line-height:1.5;">编号 <b style="color:#0f172a;">' + esc(opts.code) + '</b> · 色号 ' + esc(opts.color || "-") + ' · ' + esc(opts.warehouse || "-") + '</div>' +
        '<label style="display:block;font-size:13px;color:#374151;margin-bottom:4px;">客户名</label>' +
        '<input id="re_edit_customer" value="' + esc(opts.customer) + '" style="width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid #d1d5db;border-radius:8px;font-size:14px;margin-bottom:12px;">' +
        '<label style="display:block;font-size:13px;color:#374151;margin-bottom:4px;">留货数量</label>' +
        '<input id="re_edit_qty" type="number" step="0.01" min="0.01" value="' + esc(opts.qty) + '" style="width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid #d1d5db;border-radius:8px;font-size:14px;margin-bottom:4px;">' +
        '<div style="font-size:12px;color:#64748b;margin-bottom:12px;">当前可售库存：<b>' + opts.freeStock + '</b>（增加数量时从可售扣）</div>' +
        '<label style="display:block;font-size:13px;color:#374151;margin-bottom:4px;">留货时间</label>' +
        '<input id="re_edit_at" type="datetime-local" value="' + esc(opts.atLocal) + '" style="width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid #d1d5db;border-radius:8px;font-size:14px;margin-bottom:6px;">' +
        '<div style="font-size:12px;color:#94a3b8;margin-bottom:14px;">可改成业务员实际要求留货的日期，用于天数统计</div>' +
        '<div style="display:flex;gap:10px;justify-content:flex-end;">' +
          '<button type="button" id="re_edit_cancel" style="padding:8px 16px;border:1px solid #d1d5db;background:#fff;color:#374151;border-radius:8px;cursor:pointer;font-size:13px;">取消</button>' +
          '<button type="button" id="re_edit_save" style="padding:8px 18px;border:none;background:#2563eb;color:#fff;border-radius:8px;cursor:pointer;font-weight:600;font-size:13px;">保存</button>' +
        '</div>' +
      '</div>' +
    '</div>';
  document.body.appendChild(overlay);
  overlay.addEventListener("click", function(e){
    if(e.target === overlay) closeEditModal();
  });
  $("re_edit_cancel").onclick = closeEditModal;
  $("re_edit_save").onclick = function(){ opts.onSave(); };
  setTimeout(function(){
    var q = $("re_edit_qty");
    if(q) q.focus();
  }, 50);
}

window.editReserve = async function(id, index){
  try {
    const data=displayed("held",id);
    const list = Array.isArray(data.reservedList) ? data.reservedList.slice() : [];
    const item = list[index];
    if(!item || !(Number(item.qty || 0) > 0)) return alert("留货记录不存在");

    const freeStock = Math.max(0, Number(data.stock || 0));
    const oldQty = Number(item.qty || 0);

    openEditModal({
      code: data.code || "",
      color: data.color || "",
      warehouse: data.warehouse || "",
      customer: item.customer || "",
      qty: oldQty,
      freeStock: freeStock,
      atLocal: item.at ? toDatetimeLocalValue(item.at) : "",
      onSave: async function(){
        try {
          const newCustomer = (($("re_edit_customer") && $("re_edit_customer").value) || "").trim();
          const newQty = Number(($("re_edit_qty") && $("re_edit_qty").value) || 0);
          const atVal = ($("re_edit_at") && $("re_edit_at").value) || "";
          if(!newQty || newQty <= 0) return alert("留货数量必须大于 0");

          const delta = Number((newQty - oldQty).toFixed(4));
          if(delta > 0 && delta > freeStock){
            return alert("可售库存不足，最多可再留 " + freeStock + "（当前可售 " + freeStock + "）");
          }

          const newAt = !atVal || (item.at && atVal===toDatetimeLocalValue(item.at)) ? (item.at ?? null) : fromDatetimeLocalValue(atVal);
          const newStock = Number((freeStock - delta).toFixed(4));

          check(newCustomer,'请填写留货客户');
          const entry={customer:newCustomer,qty:quantity(newQty),at:newAt};
          const saved=await guard(()=>submit([{id,expected:data,type:'修改留货',qty:newQty,delta:0,
            customer:newCustomer,apply:(d,t)=>changeHold(d,index,entry,t)}],
            {title:'修改留货 · '+(item.customer||'未填')+' '+oldQty+' → '+newCustomer+' '+newQty}));
          if(!saved) return;

          closeEditModal();
          alert("已保存修改\n数量：" + oldQty + " → " + newQty +
            (delta !== 0 ? "\n可售库存：" + freeStock + " → " + (newStock < 0 ? 0 : newStock) : "") +
            "\n时间：" + fmtReserveAt(newAt));
          if(window.loadReserve) window.loadReserve();
        } catch(err){
          console.error(err);
          alert("保存失败：" + ((err && err.message) || err));
        }
      }
    });
  } catch(e){
    console.error(e);
    alert("打开修改失败：" + ((e && e.message) || e));
  }
};
window.exportReserve = async function(){
  try {
    if(typeof XLSX === "undefined") return alert("XLSX 未加载");
    const snap = await getDocs(query(collection(db, "inventory"), where("reservedList", "!=", [])));
    const rows = [];
    snap.forEach(d => {
      const i = d.data();
      (i.reservedList || []).forEach(r => {
        if(!r || !(Number(r.qty || 0) > 0)) return;
        const days = reserveDays(r.at);
        rows.push({
          "编号": i.code || "",
          "规格": i.spec || "",
          "留货数量": Number(r.qty || 0),
          "客户名": r.customer || "",
          "留货时间": fmtReserveAt(r.at),
          "已留天数": days == null ? "" : days,
          "是否超30天": days != null && days >= 30 ? "是" : ""
        });
      });
    });
    if(!rows.length) return alert("当前没有留货记录");
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(rows, {
        header: ["编号", "规格", "留货数量", "客户名", "留货时间", "已留天数", "是否超30天"]
      }),
      "留货清单"
    );
    XLSX.writeFile(wb, "留货信息_" + new Date().toISOString().split("T")[0] + ".xlsx");
    alert("导出成功！");
  } catch(err){
    alert("导出失败：" + (err.message || err));
  }
};
