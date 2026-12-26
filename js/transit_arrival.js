
const ports=['曼谷港 Bangkok (PAT)','林查班 Laem Chabang'];
const routeKeys=['eta','etaTime','destinationPort','transshipmentPort'];
const labels=['预计到港日期','时间（泰国）','到港港口','转港港口'];
// Booking references remain stored verbatim. A real B/L can cover multiple references.
const bookings={NNS0857690:['CN07150736','CN07150449']};
const clean=v=>String(v??'').trim();
function bill(v){
 const b=clean(v);
 return Object.keys(bookings).find(k=>bookings[k].includes(b))||b;
}
function refs(v){
 const b=bill(v);
 return [b,...(Object.hasOwn(bookings,b)?bookings[b]:[])];
}
function portGroup(v){
 const p=clean(v);
 if(/曼谷|bangkok|\bpat\b/i.test(p))return 'bkk';
 if(/林查班|laem\s*chabang/i.test(p))return 'lcb';
 return p?'other':'blank';
}
function route(r){
 return Object.fromEntries(routeKeys.map(k=>[k,clean(r[k])]));
}
function validateRoute(row){
 const a=route(row);
 if(a.eta){
  const d=new Date(a.eta+'T00:00:00Z');
  if(!/^\d{4}-\d\d-\d\d$/.test(a.eta)||!Number.isFinite(+d)||d.toISOString().slice(0,10)!==a.eta)throw Error('预计到港日期请用 YYYY-MM-DD');
 }
 if(a.etaTime&&(!a.eta||!/^([01]\d|2[0-3]):[0-5]\d$/.test(a.etaTime)))throw Error('请填写日期及有效的泰国时间 HH:mm');
 if(a.transshipmentPort==='直达')a.transshipmentPort='';
 if(a.destinationPort.length>100||a.transshipmentPort.length>100)throw Error('港口名称过长');
 return a;
}
function excelDate(v){
 const d=clean(v).match(/^(\d{4})[年./-](\d\d?)[月./-](\d\d?)日?(?:\s+00:00(?::00)?)?$/);
 return d?[d[1],d[2].padStart(2,'0'),d[3].padStart(2,'0')].join('-'):clean(v);
}
function etaLabel(row){
 const a=route(row);
 return a.eta?a.eta+(a.etaTime?' '+a.etaTime+'（泰国时间）':''):'到港日期未填';
}
function routeText(row){
 const a=route(row);
 return [etaLabel(a),a.destinationPort?'到'+a.destinationPort:'到港港口未填',a.transshipmentPort&&a.transshipmentPort!=='直达'?'经'+a.transshipmentPort+'转港':'直达'].join(' · ');
}
function differences(rows){
 return labels.filter((_,i)=>new Set(rows.map(r=>clean(r[routeKeys[i]]))).size>1);
}
function summary(rows){
 const fields=differences(rows);
 if(!rows.length)return '';
 return fields.length?'同提单'+fields.join('、')+'不一致，请按明细核对':routeText(rows[0]);
}
function bangkokTime(v){
 if(!v)return '';
 const t=v.toDate?v.toDate():new Date(v);
 return Number.isFinite(+t)?new Date(+t+7*3600000).toISOString().slice(0,16).replace('T',' '):'';
}
function arrivalPlan(rows,scope,input,source,stamp,actor){
 const blNo=bill(scope.blNo),containerNo=clean(scope.containerNo);
 if(!blNo||blNo==='(无提单号)'||!rows.length||rows.some(r=>!r.id||bill(r.blNo)!==blNo||(containerNo&&clean(r.containerNo)!==containerNo)))throw Error('提单或柜号范围不符');
 const etaSource=clean(source);
 if(!etaSource||etaSource.length>100)throw Error('请填写来源（最多100字）');
 const next=validateRoute(input);
 const changes=[],groups=new Map();
 for(const row of rows){
  const old=route(row);
  const fields=routeKeys.filter(k=>old[k]!==next[k]);
  if(!fields.length)continue;
  const key=JSON.stringify([row.blNo,row.containerNo,old]);
  if(!groups.has(key))groups.set(key,{blNo:clean(row.blNo),containerNo:clean(row.containerNo),fields,oldValue:old,newValue:next,rowIds:[]});
  groups.get(key).rowIds.push(row.id);
  changes.push(row.id);
 }
 const records=[...groups.values()];
 const notes=[...new Set(records.map(g=>g.fields.map(k=>labels[routeKeys.indexOf(k)]+' '+(g.oldValue[k]||'空')+' → '+(next[k]||'空')).join('，')))];
 return {ids:changes,patch:{...next,etaSource,etaUpdatedAt:stamp},log:{type:'到港更新',blNo,containerNo,containerNos:[...new Set(records.map(g=>g.containerNo))],changes:records,description:notes.join('；'),timestamp:stamp,source:etaSource,operator:actor||'',rowCount:changes.length}};
}

export { ports,routeKeys,labels,bill,refs,portGroup,route,validateRoute,excelDate,etaLabel,routeText,differences,summary,bangkokTime,arrivalPlan };
