import {sameSpec,check,round,quantity,wh,key,balances} from './stock_engine.js?v=safe29';

export const containerKey=v=>String(v||'').trim().toUpperCase().replace(/[\s\-_.]/g,'');
export function receipt({id,item},d,warehouse,original) {
  const qty=quantity(d.qty);
  const remaining=round(quantity(item.qty)-qty);
  check(remaining>=0,'实收不能超过剩余在途数量');
  const broken=quantity(d.dmgBox||0,true), pieces=quantity(d.dmgPc||0,true);
  check(Number.isInteger(pieces),'损坏片数应为整数');
  const per=d.ppb?quantity(d.ppb):null;
  check(!pieces || per,'有损坏片数，请填写每箱片数');
  const net=quantity(round(qty-broken-(pieces?pieces/per:0)),true);
  const data={code:d.code,color:d.color,spec:d.spec,warehouse:wh(warehouse),
    piecesPerBox:per,boxWeight:d.weight?quantity(d.weight):null,packaging:d.pack};
  const seq=item.receiptSeq||0;
  check(!seq||item.receiptTarget===key(data),'续收编号、色号和仓库必须与上次一致');
  const source=remaining?'整柜入库 · 剩余在途 '+remaining+' 箱':'整柜入库', containerNo=item.containerNo;
  check(!item.receiptId && !item.inboundWarehouse && ['在途','已到港','待入库','未入库'].includes(item.status),'明细状态不允许入库');
  return {id:key(data),expected:original,type:'入库',qty:net,delta:net,source,
    transitId:id,transitData:item,customer:'柜号'+containerNo,
    receipt:remaining?{qty:remaining,receiptSeq:seq+1,receiptTarget:key(data),manifestQty:item.manifestQty??item.qty,receivedNet:round((item.receivedNet||0)+net)}:{...(seq?{qty:item.manifestQty}:{}),inboundWarehouse:data.warehouse,inboundQty:net,receivedNet:round((item.receivedNet||0)+net),damageBoxes:broken,damagePieces:pieces},
    apply:old=>{
      check(!old?.piecesPerBox || !per || Number(old.piecesPerBox)===per,'每箱片数与库存不一致');
      check(!old?.spec || !data.spec || sameSpec(old.spec,data.spec),'规格与现有库存不一致');
      return {next:{...(old||{...data,reservedList:[]}),stock:round(balances(old).free+net)},
        extra:{receiptSeq:seq,remainingQty:remaining,receiptPiecesPerBox:per,containerNo,fromFree:net,originalQty:qty,damageBoxes:broken,damagePieces:pieces}};
    }};
}
export function manifestKeys(lines) {
  const counts=new Set();
  return lines.map(item=>{
    const base=JSON.stringify([containerKey(item.blNo),containerKey(item.containerNo),
      item.code.trim().toUpperCase(),String(item.color||'').trim().toUpperCase()]);
    check(containerKey(item.containerNo),'装箱单必须填写柜号');
    quantity(item.qty);
    check(!counts.has(base),'同一提单、柜号、编号、色号有重复行，请核对后合并：'+item.code+' / '+item.containerNo);
    counts.add(base);
    return base;
  });
}
