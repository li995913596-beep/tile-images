import {at,val,read,guard,submit,review} from './stock_store.js?v=safe29';
import {check} from './stock_engine.js?v=safe29';
import {workbookRows,importLine} from './stock_excel.js?v=safe29';

window.handleImport=()=>guard(async()=>{
  const input=at('excelFile'), file=input.files[0], mode=val('importMode');
  check(file && window.XLSX,'请先选择 Excel，并确认 Excel 组件已加载');
  const wb=XLSX.read(await file.arrayBuffer(),{type:'array'});
  const rows=workbookRows(wb,XLSX.utils,mode);
  const lines=[];
  for(let i=0;i<rows.length;i+=20){
    lines.push(...await Promise.all(rows.slice(i,i+20).map(async r=>importLine(r,await read(r.id),mode))));
  }
  const title=mode==='count'?'盘点覆盖可售数，原留货保留':'累加入库，原留货保留';
  const names=wb.SheetNames.filter(name=>name!=='全部排序'||wb.SheetNames.length===1);
  if(await submit(lines,{approve:batch=>review(title,
      '工作表 '+names.join('、')+' · 共 '+rows.length+' 条\n'+
      (mode==='add'?'将数量加到现有库存。请勿用导出库存表重复入库。':'数量列应为可售数，不能包含留货。')+
      '\n\n'+batch.summary,'确认'+title.split('，')[0])})){
    input.value='';
    alert('已导入 '+lines.length+' 条。留货明细已保留。');
  }
});
