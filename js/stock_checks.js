import {db,auth} from './firebase.js?v=safe29';
import {collection,getDocs,query,where,orderBy,limit} from './d1_store.js?v=safe29';
import {checkPending} from './d1_client.js?v=safe29';
import {healthCheck} from './health.js';
import {countDiff} from './count-diff.js';
const box=document.getElementById('tab_safety');
const panel=document.createElement('div');
panel.innerHTML='<h3>只读核对</h3><div class="line"><button id="hScan">库存健康检查</button><button id="hPending">核对上一笔</button></div><div class="line"><input placeholder="编号" aria-label="核对编号"><input placeholder="色号" aria-label="核对色号"><input placeholder="仓库" aria-label="核对仓库"><input type="number" min="0" step="any" placeholder="实盘箱数（含留货）" aria-label="实盘箱数"><button id="hCount">计算差异</button></div><pre style="white-space:pre-wrap;overflow-wrap:anywhere" role="status"></pre>';
box.prepend(panel);
const out=panel.querySelector('pre');
const load=async(c,...args)=>await getDocs(query(collection(db,c),...args));
const rows=r=>r.docs.map(d=>({id:d.id,data:d.data()}));
const run=(id,fn)=>panel.querySelector('#'+id).onclick=async()=>{
 if(!auth.currentUser||panel.dataset.busy)return;
 const user=auth.currentUser;
 panel.dataset.busy='1';out.textContent='正在核对…';
 try{const msg=await fn();out.textContent=user===auth.currentUser?msg:''}
 catch(e){out.textContent=e.message}finally{delete panel.dataset.busy}
};
run('hScan',async()=>{
 const [a,b,c]=await Promise.all([load('inventory'),load('in_transit'),load('logs',orderBy('timestamp','desc'),limit(300))]);
 if(a._rev!==b._rev||a._rev!==c._rev)throw Error('库存有更新，请重新检查');
 const logs=rows(c).filter(x=>x.data.timestamp?.toMillis?.()>=Date.parse('2026-12-28T01:40:52.509Z'));
 const h=healthCheck({inventory:rows(a),transit:rows(b),logs});
 return '库存 '+a.size+' 条，最近 '+logs.length+' 条切换后日志（最多 300 条），待核实 '+h.findings.length+' 项。仅提示，不改账。\n'+h.findings.map(x=>x.entity+' · '+x.detail).join('\n');
});
run('hCount',async()=>{
 const [code,color,warehouse,qty]=Array.from(panel.querySelectorAll('input'),x=>x.value.trim());
 if(!code||!warehouse||!qty||Number(qty)<0||!Number.isFinite(Number(qty)))throw Error('请填写编号、仓库及非负实盘数');
 const inventory=rows(await load('inventory'));
 const r=countDiff({inventory,counts:[{code,color,warehouse,counted:Number(qty)}]}).rows[0];
 if(!r.id)return r.detail||'未找到唯一库存，请核对色号';
 const d=inventory.find(x=>x.id===r.id).data;
 const history=rows(await load('logs',where('code','==',d.code),orderBy('timestamp','desc'),limit(30)));
 return r.id+' 可售 '+r.bookFree+' 留货 '+r.bookHeld+' 合计 '+r.bookTotal+' 实盘 '+qty+' 差异 '+r.diffTotal+' 箱\n近期同色号流水（包含其他仓）\n'+history.filter(x=>String(x.data.color??'')===String(d.color??'')).map(({data:l})=>[l.timestamp?.toDate?.().toLocaleString(),l.warehouse,l.type,l.qty,l.undone?'已撤销':''].join(' ')).join('\n');
});
run('hPending',async()=>{
 const p=await checkPending();
 if(!p)return '本机没有待核对的提交';
 if(p.rev)return '已入账，版本 '+p.rev+'，请刷新，勿重提';
 if(confirm('暂未查到回执，不能据此判断失败。仅在已核对库存与日志后解除本机提示，不会自动重提。已人工核对？') && localStorage.getItem('noble-pending-write-v1')===p.req)localStorage.removeItem('noble-pending-write-v1');
 return '请求号 '+p.req+'，请核对日志，勿盲目重复操作。';
});
