
import {readFileSync} from 'node:fs';import {runInNewContext} from 'node:vm';import test from 'node:test';import assert from 'node:assert/strict';import {ports,summary,routeText,portGroup,bangkokTime,validateRoute,arrivalPlan,excelDate} from '../js/transit_arrival.js';
const r={id:'1',blNo:'BL1',containerNo:'BOX1',eta:'2026-12-20',qty:60,status:'在途',reservations:[{qty:8}]};
const rows=[r,{...r,id:'2',containerNo:'BOX2',eta:''}],v={eta:'2026-12-30',etaTime:'02:30',destinationPort:ports[0],transshipmentPort:'高雄'};
test('blank and split arrivals are explicit, Bangkok time, ports, direct and custom',()=>{
 assert.match(summary(rows),/不一致/);
 assert.match(summary([v,{...v,destinationPort:ports[1]}]),/不一致/);
 assert.match(routeText(v),/12-30 02:30.*到曼谷港 Bangkok.*经高雄转港/);
 assert.equal(routeText({eta:'2027-01-02'}),'2027-01-02 · 到港港口未填 · 直达');
 assert.equal(portGroup(ports[1]),'lcb');assert.equal(portGroup('宋卡港'),'other');
 assert.equal(bangkokTime('2026-12-25T20:30:00Z'),'2026-12-26 03:30');
 assert.throws(()=>validateRoute({...v,eta:''}));assert.throws(()=>validateRoute({...v,eta:'2026-02-29'}))
});
test('bill or container only, append grouped changes, no inventory fields, no-op',()=>{
 const {patch,ids,log}=arrivalPlan(rows,{blNo:'BL1'},v,'test',77,'operator');
 assert.deepEqual(ids,['1','2']);assert.deepEqual(Object.keys(patch).sort(),['destinationPort','eta','etaSource','etaTime','etaUpdatedAt','transshipmentPort']);
 assert.equal(log.changes[1].oldValue.eta,'');assert.equal(log.changes[0].newValue.etaTime,'02:30');assert.equal(log.operator,'operator');
 assert.throws(()=>arrivalPlan(rows,{blNo:'BL1',containerNo:'BOX1'},v,'test',77,'operator'));
 assert.equal(arrivalPlan([r],{blNo:'BL1',containerNo:'BOX1'},v,'test',77,'op').log.containerNo,'BOX1');
 assert.equal(arrivalPlan(rows.map(x=>({...x,...patch})),{blNo:'BL1'},v,'test',77,'op').ids.length,0)
});
test('actual Excel import preview does not inherit blank cells within or across bills',async()=>{
 const code=readFileSync(new URL('../js/transit_admin.js',import.meta.url),'utf8');
 const block=code.slice(code.indexOf('function normHeader'),code.indexOf('window.confirmTransitImport ='));
 let html;
 const box={set innerHTML(v){html=v},querySelectorAll:()=>[]};
 const XLSX={read:()=>({SheetNames:['s'],Sheets:{s:{}}}),utils:{sheet_to_json:()=>[
 {提单号:'A',柜号:'C1',编号:'x',数量:2,预计到港日期:'2026/12/27',到港港口:'曼谷港',转港港口:'香港'},
 {编号:'y',数量:1,预计到港日期:' ',到港港口:' '},
 {提单号:'B',柜号:'C2',编号:'z',数量:3}
 ]}};
 const scope={window:{XLSX},auth:{currentUser:{}},XLSX,excelDate,$:id=>id==='transitExcel'?{files:[{arrayBuffer(){}}]}:id==='transitImportPreview'?box:null,alert(){}};
 runInNewContext(block+'; window.get=()=>transitImportRows',scope);
 await scope.window.importTransitExcel();
 const a=scope.window.get();assert.equal(a[0].eta,'2026-12-27');assert.equal(a[0].transshipmentPort,'香港');
 for(const x of a.slice(1))for(const k of ['eta','destinationPort','transshipmentPort'])assert.equal(x[k],'');
 assert.equal(a[1].containerNo,'C1');assert.equal(a[2].blNo,'B');assert.ok(html.includes('data-ti="destinationPort"'))
});
