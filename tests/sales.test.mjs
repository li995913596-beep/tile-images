import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {publish, project} from '../js/sales_publish.js';

const old='2026-12-16T07:17:18.944540Z', version='2026-12-25T05:11:23.420Z';
const row={readTime:version,document:{fields:{code:{stringValue:'TEST'}, stock:{doubleValue:2.5}}}};
const ok=v=>Response.json(v);
function fixture(docs=[row], status=200) {
  const calls=[];
  const request=async (url,opts)=>{
    const data=opts.body && JSON.parse(opts.body);
    calls.push({url,method:opts.method,data});
    if(opts.method==='GET') return ok({fields:{count:{integerValue:'1'}},updateTime:old});
    if(opts.method==='POST')return ok(docs);
    if(status!==200) return new Response(null,{status});
    return ok(data);
  };
  return {calls,request};
}
test('free boxes unchanged, both reservation formats, no arbitrary private fields',()=>{
  const a=project([{code:'ZERO',stock:0},{code:'AA',stock:2.75,reservedList:[{qty:'0.1'},{quantity:0.2}],private:'secret'},
    {code:'BB',stock:0,reservedList:[{qty:8}]}]);
  assert.equal(a.length,2);
  assert.equal(a[0].stock,2.75);
  assert.equal(a[0].reserved,0.3);
  assert.equal(a[1].reserved,8);
  assert.equal(a[0].private,undefined);
  assert.throws(()=>project([{code:'A',stock:'bad'}]));
});
test('one query, compare-and-set snapshot only, confirm receipt from server',async()=>{
  const f=fixture();
  const result=await publish('mock',undefined,f.request);
  assert.equal(result.updatedAt,'2026-12-25 13:11:23');
  assert.deepEqual(f.calls.map(x=>x.method),['GET','POST','PATCH']);
  assert.equal(f.calls[1].data.structuredQuery.limit,901);
  assert.match(f.calls[2].url,/salesSnapshot\/current\?/);
  assert.equal(new URL(f.calls[2].url).searchParams.get('currentDocument.updateTime'),old);
});
test('invalid input, oversized and failed query never write',async()=>{
  for(const docs of [[],[{readTime:version}],Array(901).fill(row),[row,{error:{}}]]){
    const f=fixture(docs);
    await assert.rejects(publish('mock',undefined,f.request));
    assert.equal(f.calls.length,2);
  }
});
test('quota errors and version conflict are never retried',async()=>{
  for (const status of [409,412,429]) {
    const f=fixture([row],status);
    await assert.rejects(publish('mock',undefined,f.request));
    assert.equal(f.calls.length,3);
  }
});
test('rapid repeat reuses saved version without listing inventory',async()=>{
  let n=0;
  const a=await publish('mock',undefined, async()=>{n++;return ok({fields:{version:{stringValue:version}},updateTime:new Date().toISOString()})});
  assert.equal(n,1);assert.equal(a.reused,true);
});
test('fixed URL, parallel queries share one read and reject malformed snapshots',async t=>{
  const f=fixture(); await publish('mock',undefined,f.request);
  let n=0;
  t.mock.method(globalThis,'fetch',async url=>{
    n++;
    assert.ok(url.endsWith('/salesSnapshot/current'));
    return ok(f.calls[2].data);
  });
  const {onRequestGet}=await import('../edge-functions/api/sales.js');
  const [a,b]=await Promise.all([onRequestGet(),onRequestGet()]);
  assert.equal((await a.json()).version,version);
  assert.equal((await b.json()).items[0].stock,2.5);
  assert.equal((await onRequestGet()).status,200);assert.equal(n,1);
  f.calls[2].data.fields.count.integerValue='10';
  const other=await import('../edge-functions/api/sales.js?bad');
  assert.equal((await other.onRequestGet()).status,503);
});
test('sales page filters locally, refreshes visible results and clears stale data on failure',async()=>{
  const html=fs.readFileSync(new URL('../sales.html',import.meta.url),'utf8');
  assert.doesNotMatch(html,/sales_data|firebase|googleapis/);
  const nodes={}; const node=id=>nodes[id]??={style:{},value:'AA',addEventListener(){},replaceChildren(){this.innerHTML=''}};
  let n=0; const ctx={location:{hostname:'kysonlovee.site',origin:'https://kysonlovee.site'},AbortSignal,window:{addEventListener(){},innerWidth:1024},
    document:{getElementById:node,addEventListener(){}},fetch:async url=>{
      assert.equal(url,'/api/sales');n++;return n>2?new Response(null,{status:503}):ok({version,updatedAt:version,items:[{code:'AA',stock:20+n,reserved:0}],count:1});
    }};
  vm.runInNewContext(html.split('<script>')[1].split('</script>')[0],ctx);
  await new Promise(resolve=>setImmediate(resolve));
  node('btnSearch').onclick();node('btnSearch').onclick();assert.equal(n,1);
  assert.match(node('result').innerHTML,/>21</);
  await node('reloadSales').onclick();assert.match(node('result').innerHTML,/>22</);
  await node('reloadSales').onclick();assert.equal(node('result').innerHTML,'');assert.ok(node('btnSearch').disabled);
});
