import {db,auth} from './firebase.js';
import {collection,getDocsFromServer,query,where} from 'https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js';
import {read} from './stock_store.js';
import {inventoryLookup} from './inventory_lookup.js?v=2612find';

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
