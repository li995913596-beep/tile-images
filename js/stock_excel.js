import {sameSpec,check,quantity,balances,wh,key,round} from './stock_engine.js?v=safe29';

export function workbookRows(wb,utils,mode) {
  check(['add','count'].includes(mode),'请选择导入方式');
  const result=new Map();
  const names=wb.SheetNames.filter(name=>name!=='全部排序' || wb.SheetNames.length===1);
  const str=v=>String(v??'').trim();
  const number=v=>str(v)?quantity(v):null;
  for(const name of names){
    const rows=utils.sheet_to_json(wb.Sheets[name],{defval:''});
    for(const [i,r] of rows.entries()) {
      const pos=name+' 第 '+(i+2)+' 行';
      try {
        const data={code:str(r.编号||r.型号||r.code),color:str(r.色号??r.color),
          warehouse:wh(r.所在仓库||r.仓库||r.warehouse),spec:str(r.规格),
          piecesPerBox:number(r.每箱片数),boxWeight:number(r.一箱多重??r.箱重??r.一箱重量),
          packaging:str(r.包装)};
        const id=key(data), qty=quantity(r.数量,mode==='count');
        check(mode==='count' || !Object.hasOwn(r,'留货'),'检测到库存快照，请用盘点模式核对，不能直接累加');
        check(!result.has(id),'重复编号、色号和仓库，请合并或核对汇总表 '+id);
        result.set(id,{id,data,qty,pos});
      } catch(e) {throw new Error(pos+'：'+e.message);}
    }
  }
  check(result.size && result.size<=500,'未找到库存行或超过 500 条，请按仓分批导入');
  return [...result.values()];
}
export function importLine(row,old,mode) {
  const {id,data,qty,pos}=row;
  const previous=balances(old).free;
  const stock=mode==='count'?qty:round(previous+qty);
  check(!old?.spec || !data.spec || sameSpec(old.spec,data.spec),pos+' 规格不同');
  check(!old?.piecesPerBox || !data.piecesPerBox || +old.piecesPerBox===data.piecesPerBox,pos+' 每箱片数不同');
  return {id,expected:old,type:mode==='count'?'盘点':'入库',qty,source:'Excel '+pos,delta:round(stock-previous),
    apply:()=>({next:{...(old||{...data,reservedList:[]}),stock}})};
}
