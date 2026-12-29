import {auth} from './firebase.js?v=safe29';
import {publish} from './sales_publish.js?v=safe29';

const btn=document.getElementById('btnSalesSnapshot');
const state=document.getElementById('salesPublishStatus');
const show=message=>{ state.textContent=message; };
let saved;
async function checkPublished() {
  const r=await fetch('/api/sales',{cache:'no-store',signal:AbortSignal.timeout(12000)});
  if(!r.ok) throw Error('员工页面暂不可用');
  const data=await r.json();
  if (!data.version || !data.count || data.count!==data.items?.length) throw Error('未查到有效版本');
  const message='业务员页面 '+data.updatedAt+'（北京时间） · '+data.count+' 条';
  if (saved && saved.version!==data.version && Date.parse(data.version)<Date.parse(saved.version)) {
    show('已保存 '+saved.updatedAt+'，尚未发布。'+message+'。约 2 分钟后点“核对发布”，不用重新更新。');
  } else if(saved && saved.version===data.version && data.count!==saved.count){
    show('发布条数不符，请勿使用。');
  } else {
    show('已核实 · '+message);
    saved=null;
  }
}
async function act(update) {
  if (btn.disabled || !auth.currentUser) return;
  if (location.hostname==='kysonlovee.xyz') {
    show('请从 https://kysonlovee.site/admin.html 更新业务员查询。');
    return;
  }
  if(update && !confirm('读取一次库存，更新国内业务员查询？只保存查询快照，不改库存。')) return;
  btn.disabled=true;
  try {
    if(update) {
      show('正在检查上次版本…');
      saved=await publish(await auth.currentUser.getIdToken(),show);
    }
    show((saved?'已保存 '+saved.updatedAt+'。':'')+'正在核对业务员页面…');
    await checkPublished();
  } catch(e) {
    show((saved?'已保存 '+saved.updatedAt+'，员工页尚未核实。':'未确认发布。')+
      (e.name==='SyntaxError'?'数据格式异常':e.message)+'。请先点“核对发布”，不要反复更新。');
  } finally {btn.disabled=false;}
}
btn.onclick=()=>act(true);
document.getElementById('checkSales').onclick=()=>act(false);
