import {db,auth} from './firebase.js?v=safe29';
import {collection,getDocsFromServer,query,where} from './d1_store.js?v=safe29';
import {read} from './stock_store.js?v=safe29';
import {inventoryLookup} from './inventory_lookup.js?v=safe29';

const docs=async(...terms)=>(await getDocsFromServer(query(collection(db,'inventory'),...terms)))
 .docs.map(r=>({id:r.id,data:r.data()}));
let lookup,owner;
export async function searchStock(raw){
 const user=auth.currentUser;
 if(!user||!raw.trim())return [];
 if(user!==owner){
  owner=user;
  lookup=inventoryLookup(
   ()=>read('current','salesSnapshot'),
   since=>docs(where('lastUpdate','>=',since)),
   codes=>docs(where('code','in',codes)),
   ()=>docs()
  );
 }
 const rows=await lookup(raw);
 if(user!==auth.currentUser)throw Error('登录已变化，请重新查询');
 return rows;
}
