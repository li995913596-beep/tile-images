import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {codeValues,filterLogs,logReader} from '../js/log_history.js';
import {comparison,order} from '../js/stock_audit.js';

const doc=i=>({id:String(i),data:()=>({
  code:'NB3600',type:'入库',qty:i,warehouse:'K38',color:'261030',
  ...(i===0 ? {containerNo:'OLD-01'} : {timestamp:{seconds:i}}),
})});
const batch=Array.from({length:100},(_,i)=>doc(i));

test('query by full code only, allow numeric legacy codes, preserve leading zeros',()=>{
  assert.throws(()=>codeValues(' '));
  assert.deepEqual(codeValues(' 3611 '),['3611',3611]);
  assert.deepEqual(codeValues('001'),['001']);
  assert.ok(codeValues('nb3600').includes('NB3600'));
  assert.ok(!codeValues('NB3611').includes('NB3611G'));
});

test('cursor follows snapshot order, include undated rows, deduplicate and sort loaded pages',async()=>{
  const calls=[];
  const reader=logReader(async(codes,last,n)=>{
    calls.push([codes,last,n]);
    return last?[doc(99),doc(100)]:batch;
  });
  const first=await reader.load('NB3600');
  assert.equal(first.done,false);
  assert.equal(first.rows[0].id,'99');
  assert.equal(calls[0][2],100);
  const all=await reader.load('NB3600',{more:true});
  assert.equal(calls[1][1],batch[99]);
  assert.equal(all.done,true);
  assert.equal(all.rows.length,101);
  assert.equal(all.rows[0].id,'100');
  assert.equal(filterLogs(all.rows,'261030 k38 old-01','入库')[0].id,'0');
  assert.equal(filterLogs(all.rows,'','出库').length,0);
  await reader.load('NB3600',{more:true});
  assert.equal(calls.length,2);
});

test('no automatic next page, no retries, short cache, explicit refresh, cancellation',async()=>{
  let time=0,calls=0,resolve;
  const reader=logReader(async(codes,cursor,n)=>{
    calls++;
    if(cursor) throw Error('quota');
    if(codes) return new Promise(done=>{resolve=done;});
    return batch.slice(0,n);
  },()=>time);
  const first=await reader.load('');
  assert.equal(first.rows.length,50);
  assert.equal(calls,1);
  await assert.rejects(reader.load('',{more:true}),/quota/);
  assert.equal(await reader.load(''),first);
  assert.equal(calls,2);
  time=120001;
  await reader.load('');
  await reader.load('',{refresh:true});
  assert.equal(calls,4);
  const pending=reader.load('NB3600');
  await reader.load('NB3600');
  assert.equal(calls,5);
  reader.clear();
  resolve(batch);
  assert.equal(await pending,undefined);
  await reader.load('');
  assert.equal(calls,6);
});

test('admin page sends only limited log queries, local paging, filtering and CSV use no reads',async()=>{
  const el=()=>({style:{},value:'',querySelectorAll:()=>[],replaceChildren(){this.innerHTML='';}});
  const items={tab_log:el()},calls=[],events={};
  Object.defineProperty(items.tab_log,'innerHTML',{set(html){
    for(const [,id] of html.matchAll(/id="(\w+)"/g)) items[id]=el();
  }});
  let blob,logout;
  const window={showTab(){},addEventListener(name,fn){events[name]=fn;}};
  const ctx={window,document:{getElementById:id=>items[id],createElement:()=>({click(){}})},
    auth:{currentUser:{}},db:{},onAuthStateChanged(_,fn){logout=fn;},
    setTimeout:fn=>fn(),setInterval(){},alert(){},confirm:()=>false,
    Blob,URL:{createObjectURL(b){blob=b;}},
    collection:(_,name)=>name,query:(...args)=>args,where:(...args)=>args,orderBy:(...args)=>args,
    startAfter:d=>d.id,limit:n=>n,filterLogs,logReader,comparison,order,
    async getDocsFromServer(q){
      calls.push(q);
      if(q[1][0]==='timestamp')return {docs:[]};
      return {docs:q.length===3?batch:[doc(100)]};
    }};
  const src=readFileSync(new URL('../js/admin_log_tools.js',import.meta.url),'utf8');
  runInNewContext(src.replace(/^import\s*\{[^}]*\}\s*from\s*[^;]+;/gm,''),ctx);
  const tick=()=>new Promise(r=>setImmediate(r));
  window.showTab('log');
  await tick();
  window.showTab('log');
  items.logCode.value='NB3600';
  items.logCode.oninput?.();
  assert.deepEqual(calls,[['logs',['timestamp','desc'],50]]);
  items.logForm.onsubmit({preventDefault(){}});
  await tick();
  assert.deepEqual(calls[1],['logs',['code','in',codeValues('NB3600')],100]);
  assert.match(items.logStatus.textContent,/尚未查完/);
  items.logNext.onclick();
  assert.match(items.logPageInfo.textContent,/2 \/ 2/);
  items.logSearch.value='old-01';
  items.logSearch.oninput();
  assert.match(items.logTable.innerHTML,/OLD-01/);
  await items.logExport.onclick();
  assert.equal((await blob.text()).split('\n').length,2);
  assert.equal(calls.length,2);
  await items.logMore.onclick();
  assert.deepEqual(calls[2],['logs',['code','in',codeValues('NB3600')],'99',100]);
  assert.match(items.logStatus.textContent,/101 条 · 已查完/);
  assert.equal(items.logMore.hidden,true);
  assert.match(items.logTable.innerHTML,/OLD-01/);
  events['inventory-changed']();
  assert.equal(items.logMore.disabled,true);
  logout(null);
  assert.equal(items.logCode.value,'');
  assert.doesNotMatch(items.logTable.innerHTML,/OLD-01/);
  assert.equal(calls.length,3);
});
