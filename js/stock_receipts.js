import {check,round,quantity,wh,key,balances} from './stock_engine.js?v=d1r28';

export const containerKey=v=>String(v||'').trim().toUpperCase().replace(/[\s\-_.]/g,'');
export function receipt({id,item},d,warehouse,original) {
  const qty=quantity(d.qty);
  const broken=quantity(d.dmgBox||0,true), pieces=quantity(d.dmgPc||0,true);
  check(Number.isInteger(pieces),'损坏片数应为整数');
  const per=d.ppb?quantity(d.ppb):null;
  check(!pieces || per,'有损坏片数，请填写每箱片数');
  const net=quantity(round(qty-broken-(pieces?pieces/per:0)),true);
  const data={code:d.code,color:d.color,spec:d.spec,warehouse:wh(warehouse),
    piecesPerBox:per,boxWeight:d.weight?quantity(d.weight):null,packaging:d.pack};
  const source='整柜入库', containerNo=item.containerNo;
  check(!item.receiptId && !item.inboundWarehouse && ['在途','已到港','待入库','未入库'].includes(item.status),'明细状态不允许入库');
  return {id:key(data),expected:original,type:'入库',qty:net,delta:net,source,
    transitId:id,transitData:item,customer:'柜号'+containerNo,
    receipt:{inboundWarehouse:data.warehouse,inboundQty:net,damageBoxes:broken,damagePieces:pieces},
    apply:old=>{
      check(!old?.piecesPerBox || !per || Number(old.piecesPerBox)===per,'每箱片数与库存不一致');
      check(!old?.spec || !data.spec || old.spec.toLowerCase().replace(/[×*]/g,'x')===data.spec.toLowerCase(),'规格与现有库存不一致');
      return {next:{...(old||{...data,reservedList:[]}),stock:round(balances(old).free+net)},
        extra:{containerNo,fromFree:net,originalQty:qty,damageBoxes:broken,damagePieces:pieces}};
    }};
}
export function manifestKeys(lines) {
  const counts=new Map();
  return lines.map(item=>{
    const base=JSON.stringify([containerKey(item.blNo),containerKey(item.containerNo),
      item.code.trim().toUpperCase(),String(item.color||'').trim().toUpperCase(),quantity(item.qty)]);
    check(containerKey(item.containerNo),'装箱单必须填写柜号');
    const index=(counts.get(base)||0)+1;
    counts.set(base,index);
    return base+'#'+index;
  });
}
