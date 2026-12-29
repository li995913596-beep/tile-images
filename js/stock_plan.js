import {wh,check,issue} from './stock_engine.js?v=safe29';
function cleanTok(s){
  return String(s || "").replace(/[。．.、，,\s]+$/g, "").replace(/^[。．.、，,\s]+/g, "").trim();
}
function classifyPayAccount(tok){
  var t = cleanTok(tok);
  if(!t) return null;
  if(/已付款|已经付款|已付完|付清/.test(t)) return { pay: "已付款" };
  if(/未付款|没付款|尚未付款/.test(t)) return { pay: "未付款" };
  if(/部分付款|已付定金|定金/.test(t)) return { pay: "部分付款" };
  if(/货到付款|到付/.test(t)) return { pay: "货到付款" };
  if(/^(已付|付了)$/.test(t)) return { pay: "已付款" };
  if(/^(未付|没付)$/.test(t)) return { pay: "未付款" };
  if(/未开票|不开票|不要票|不开发票|未开发票/.test(t)) return { account: "私账" };
  if(/开票|发票|要票|对公|公账|公司账/.test(t)) return { account: "公账" };
  if(/对私|私账|个人账|现金$/.test(t)) return { account: "私账" };
  return null;
}
function parseCustomerBlob(raw){
  var s = String(raw || "").replace(/^(客户名称|客户名|客户)\s*[:：]?\s*/, "");
  var parts = s.split(/[，,、；;\/|]/).map(cleanTok).filter(Boolean);
  var customer = "", pay = "", account = "";
  var nameParts = [];
  for(var i = 0; i < parts.length; i++){
    var tagged = classifyPayAccount(parts[i]);
    if(tagged && tagged.pay){ pay = tagged.pay; continue; }
    if(tagged && tagged.account){ account = tagged.account; continue; }
    nameParts.push(parts[i]);
  }
  customer = nameParts.join("").trim() ? nameParts.join(" ") : "";
  return { customer: customer, pay: pay, account: account };
}

function afterLabel(line, labels){
  var s = String(line || "");
  for(var i = 0; i < labels.length; i++){
    var idx = s.indexOf(labels[i]);
    if(idx < 0) continue;
    return s.slice(idx + labels[i].length).replace(/^[\s]*[:：︰﹕\-–—／/]?\s*/, "").trim();
  }
  return "";
}
function cleanColorVal(s){
  s = String(s == null ? "" : s).trim();
  s = s.replace(/^(色号|色碼|色码|အရောင်ကုဒ်|အရောင်)\s*[:：]?\s*/, "");
  s = s.replace(/\s+(规格|数量|仓库|编号).*$/, "");
  if(!s || s === "-" || s === "—" || s === "/" || s === "无" || s === "無" || s === "默认" || s === "默認") return "";
  return s;
}
function applyInlineFields(current, line){
  if(!current || !line) return;
  if(!current.color){
    var c = cleanColorVal(afterLabel(line, ["色号", "色碼", "色码", "အရောင်ကုဒ်"]));
    if(c) current.color = c;
  }
  if(!current.spec){
    var spec = afterLabel(line, ["规格", "အလျားအနံ"]);
    if(spec) current.spec = spec;
  }
  if(!current.qty){
    var qRaw = afterLabel(line, ["数量", "အရေအတွက်"]);
    var q = Number(String(qRaw).match(/[\d.]+/));
    if(q > 0) current.qty = q;
  }
  if(!current.warehouse){
    var wh = afterLabel(line, ["仓库", "倉庫", "ဂိုဒေါင်"]);
    if(wh) current.warehouse = wh.replace(/\s+/g, "");
  }
}

function parseShipPlanText(text){
  var lines = String(text || "").split(/\r?\n/).map(function(l){ return l.trim(); }).filter(Boolean);
  var customer = "", pay = "", account = "";
  var items = [];
  var current = null;
  function pushCurrent(){
    if(current && current.code){
      current.color = cleanColorVal(current.color);
      items.push(current);
    }
    current = null;
  }
  for(var i = 0; i < lines.length; i++){
    var line = lines[i];
    var isCustLine = /^(客户名称|客户名|客户)\s*[:：]/.test(line) || (/已付款|未付款|公账|私账|开票|未开票|发票/.test(line) && !/编号|规格|色号|数量|仓库/.test(line));
    if(isCustLine && !customer){
      var parsedC = parseCustomerBlob(line);
      if(parsedC.customer) customer = parsedC.customer;
      if(parsedC.pay) pay = parsedC.pay;
      if(parsedC.account) account = parsedC.account;
      if(customer || pay || account) continue;
    }
    if(/编号\s*[:：]/.test(line) || /ကုဒ်နိပတ်/.test(line)){
      var codeM = line.match(/编号\s*[:：]\s*([A-Za-z0-9][A-Za-z0-9\-_]*)/);
      if(!codeM) codeM = line.match(/[:：]\s*([A-Za-z0-9][A-Za-z0-9\-_]*)/);
      if(codeM){
        pushCurrent();
        current = { code: codeM[1].trim(), spec: "", color: "", qty: 0, warehouse: "" };
        applyInlineFields(current, line);
      }
      continue;
    }
    if(!current) continue;
    if(/规格\s*[:：]/.test(line) || /အလျားအနံ/.test(line)){
      var sm = afterLabel(line, ["规格", "အလျားအနံ"]);
      if(sm) current.spec = sm;
      applyInlineFields(current, line);
      continue;
    }
    if(/色号/.test(line) || /色碼/.test(line) || /အရောင်/.test(line)){
      var col = cleanColorVal(afterLabel(line, ["色号", "色碼", "色码", "အရောင်ကုဒ်", "အရောင်"]));
      if(!col){
        var colM = line.match(/色号\s*[:：]?\s*(.*)$/);
        if(colM) col = cleanColorVal(colM[1]);
      }
      if(col) current.color = col;
      applyInlineFields(current, line);
      continue;
    }
    if(/数量\s*[:：]/.test(line) || /အရေအတွက်/.test(line)){
      var qm = line.match(/数量\s*[:：]\s*([\d.]+)/);
      if(!qm) qm = line.match(/([\d.]+)\s*$/);
      if(qm) current.qty = Number(qm[1]) || 0;
      applyInlineFields(current, line);
      continue;
    }
    if(/仓库/.test(line) || /ဂိုဒေါင်/.test(line)){
      var wh = afterLabel(line, ["仓库", "倉庫", "ဂိုဒေါင်"]);
      if(wh) current.warehouse = wh.replace(/\s+/g, "");
      continue;
    }
    applyInlineFields(current, line);
  }
  pushCurrent();
  return { customer: customer, pay: pay, account: account, items: items };
}

export function parsePlan(text) {
  const normalized=text.replace(/(数量\s*[:：]\s*)([\d,，.]+)/g,(_,label,raw)=>{
    check(/^(?:\d+|\d{1,3}(?:[,，]\d{3})+)(?:\.\d+)?$/.test(raw),'数量格式不清楚，请核对');
    return label+raw.replace(/[,，]/g,'');
  });
  check(!/数量\s*[:：]\s*[-+]/.test(normalized),'计划中有带符号的数量，请核对');
  const p=parseShipPlanText(normalized);
  const labels=(normalized.match(/编号\s*[:：]/g)||[]).length;
  check(!labels || p.items.length===labels,'编号行识别不完整，请整理计划后一行一个编号');
  for (const it of p.items) {
    const match=it.color.match(/[（(]\s*((?:第?\d+号?(?:仓库|仓)|(?:k\d+|c9|my)(?:仓库|仓)?))\s*[)）]/i);
    const inline=match ? wh(match[1].replace(/号$/,'仓')) : '';
    const explicit=wh(it.warehouse);
    it.conflict=!!(inline && explicit && inline!==explicit);
    if (match) it.color=it.color.replace(match[0],'').trim();
    it.warehouse=explicit||inline;
  }
  return p;
}
const norm=x=>String(x||'').trim().toUpperCase();
const spec=x=>norm(x).replace(/\s+/g,'').replace(/[×*＊]/g,'X').split('X').slice(0,2).join('X');
export function exact(it,d) {
  return !it.conflict && norm(it.code)===norm(d.code) && norm(it.color)===norm(d.color) &&
    it.warehouse && it.warehouse===wh(d.warehouse) && (!it.spec || spec(it.spec)===spec(d.spec));
}
export function pick(it,candidates) {
  const found=candidates.filter(c=>exact(it,c.data));
  return found.length===1 ? found[0].id : '';
}
export function validatePlan(row) {
  const c=row.candidates.find(v=>v.id===row.id);
  check(c,'请逐行选择库存');
  check(exact(row.item,c.data)||row.confirmed,'编号、色号、规格或仓库不一致，请人工核对');
  check(Number(row.item.qty)===Number(row.qty)||row.confirmed,'出库数与计划不符，请人工核对');
  return c;
}

// Preserve the original selection even after an earlier line removes a reservation.
export function planDeductions() {
  const positions=new Map();
  return (id,stock,params,token)=>{
    if(!positions.has(id)) positions.set(id,(stock.reservedList||[]).map((_,i)=>i));
    const map=positions.get(id);
    const index=params.index<0?-1:map.indexOf(params.index);
    check(params.index<0||index>=0,'这笔留货已被前一行用完');
    const result=issue(stock,{...params,index},token);
    if(result.next.reservedList.length<map.length) map.splice(index,1);
    return result;
  };
}
