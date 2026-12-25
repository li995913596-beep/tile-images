// Only the admin can initiate a refresh. No retries or background inventory scans.
const root = 'https://firestore.googleapis.com/v1/projects/kucunguanli-13d73/databases/(default)/documents';
const target = root + '/salesSnapshot/current';
const cap = 900;
const select = ['code','spec','color','warehouse','stock','reservedList','piecesPerBox','boxWeight','packaging'];
const mask = '?mask.fieldPaths=updatedAt&mask.fieldPaths=count&mask.fieldPaths=version';

function requireOk(ok, message) { if (!ok) throw new Error(message); }
function num(v) {
  const n = Number(v ?? 0);
  requireOk(Number.isFinite(n), '库存字段异常，已停止发布');
  return n;
}
function decode(v) {
  if (v.arrayValue) return (v.arrayValue.values || []).map(decode);
  if (v.mapValue) return unpack(v.mapValue.fields || {});
  return v.stringValue ?? v.integerValue ?? v.doubleValue ?? v.booleanValue ?? null;
}
function unpack(fields) {
  return Object.fromEntries(Object.entries(fields).map(([key,v]) => [key, decode(v)]));
}
function encode(v) {
  if (Array.isArray(v)) return {arrayValue:{values:v.map(encode)}};
  if (typeof v === 'object') return {mapValue:{fields:Object.fromEntries(Object.entries(v).map(([k,x])=>[k,encode(x)]))}};
  if (typeof v === 'number') return Number.isInteger(v) ? {integerValue:String(v)} : {doubleValue:v};
  return {stringValue:v};
}
export function project(rows) {
  const items = [];
  for (const i of rows) {
    const stock = num(i.stock);
    const list = i.reservedList ?? [];
    requireOk(Array.isArray(list), '留货格式异常，已停止发布');
    const qty = r => num(r.qty ?? r.quantity);
    const reserved = Math.round(list.reduce((s,r)=>s+qty(r),0)*10000)/10000;
    if (stock <= 0 && reserved <= 0) continue;
    const code = String(i.code ?? '').trim();
    requireOk(code, '有库存记录缺少编号，已停止发布');
    items.push({code, spec:String(i.spec ?? ''), color:String(i.color ?? ''), warehouse:String(i.warehouse ?? ''),
      stock, reserved, reserveDetail:list.filter(r=>qty(r)>0).map(r=>(r.customer || '未填客户')+'('+qty(r)+')').join('、'),
      piecesPerBox:num(i.piecesPerBox), boxWeight:num(i.boxWeight), packaging:String(i.packaging ?? '')});
  }
  requireOk(items.length, '快照为空，已保留上次版本');
  return items.sort((a,b)=>a.code.localeCompare(b.code,'zh-CN'));
}

export async function publish(token, progress=()=>{}, request=fetch) {
  requireOk(token,'请先登录');
  const call = async (url,method='GET',data) => {
    const r = await request(url,{method,redirect:'error',cache:'no-store',
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
      body:data && JSON.stringify(data), signal:AbortSignal.timeout(35000)});
    if (r.status===429) throw new Error('Firebase 额度不足，请勿反复更新');
    if (r.status===409 || r.status===412) throw new Error('已有其他人更新，请先核对发布状态');
    requireOk(r.ok,'快照服务返回 '+r.status+'，请先核对发布状态');
    return r.json();
  };
  const previous = await call(target+mask);
  const prior = unpack(previous.fields || {});
  requireOk(previous.updateTime,'缺少历史版本，停止覆盖');
  if (prior.version && Date.now()-Date.parse(previous.updateTime)<120000 && Date.now()>=Date.parse(previous.updateTime)) {
    return {...prior,reused:true};
  }
  progress('正在读取一次库存…');
  const res = await call(root+':runQuery','POST',{structuredQuery:{
    from:[{collectionId:'inventory'}],select:{fields:select.map(fieldPath=>({fieldPath}))}, limit:cap+1
  }});
  requireOk(Array.isArray(res) && res.length && res.every(x=>!x.error && x.readTime),'库存读取不完整，停止发布');
  const docs=res.filter(r=>r.document);
  requireOk(docs.length<=cap,'库存超过 '+cap+' 条，已停止发布，未截断库存');
  const items=project(docs.map(x=>unpack(x.document.fields || {})));
  requireOk(!prior.count || items.length>=Number(prior.count)*0.7,'可发布条数下降超过 30%，请核对库存后再发布');
  const version=res.at(-1).readTime;
  requireOk(Date.parse(version)>Date.parse(previous.updateTime),'读取时间异常，已保留原版本');
  const updatedAt=new Date(Date.parse(version)+8*3600000).toISOString().slice(0,19).replace('T',' ');
  const info={version,updatedAt,count:items.length};
  const payload=encode({...info,items}).mapValue;
  progress('正在保存 '+items.length+' 条业务员数据…');
  const saved=await call(target+mask+'&currentDocument.updateTime='+encodeURIComponent(previous.updateTime),'PATCH',payload);
  requireOk(saved.fields?.version?.stringValue===version && Number(saved.fields?.count?.integerValue)===items.length,
    '无法确认保存，请核对员工页面时间，勿反复提交');
  return {...info,rows:docs.length};
}
