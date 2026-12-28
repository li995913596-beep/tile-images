// Always verify this revision on the server before showing any saved stock.
const endpoint = location.hostname === 'kysonlovee.site' ? '/api/inventory' : 'https://kysonlovee.site/api/inventory';
const key='noble:public-inventory:v2';
let memory=null;
function saved(){
  if(memory)return memory;
  try{
    const s=JSON.parse(sessionStorage.getItem(key));
    if(s && Number.isSafeInteger(s.rev) && Array.isArray(s.items))return s;
  }catch{}
  return null;
}
export function clearInventoryCache(){
  memory=null;
  try{sessionStorage.removeItem(key)}catch{}
}
function valid(item){
  return typeof item?.code==='string' && typeof item.key==='string' &&
    item.stock!=null && Number.isFinite(Number(item.stock)) && (Array.isArray(item.reservedList)||Number.isFinite(Number(item.reserved)));
}
async function readState(force=false){
  const previous=force?null:saved();
  const url=endpoint+(previous?'?rev='+previous.rev:'');
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),20000);
  try{
    const response=await fetch(url,{method:'POST',credentials:'omit',cache:'no-store',redirect:'error',signal:controller.signal});
    if(!response.ok)throw Error('库存查询暂不可用');
    const data=await response.json();
    if(!Number.isSafeInteger(data.rev)||data.rev<0)throw Error('库存版本异常');
    if(data.unchanged===true){
      if(!previous||data.rev!==previous.rev||!previous.items.every(valid)){
        clearInventoryCache();
        throw Error('请重新查询库存');
      }
      memory=previous;
    }else{
      if(!Array.isArray(data.items)||!data.items.every(valid))throw Error('库存读取不完整');
      memory={rev:data.rev,items:data.items};
      try{sessionStorage.setItem(key,JSON.stringify(memory))}catch{}
    }
    return memory;
  }finally{clearTimeout(timer)}
}

export async function readInventory(force=false){return (await readState(force)).items;}
export async function readInventoryState(force=false){const s=await readState(force);return {rev:s.rev,items:s.items};}
