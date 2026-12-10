import {collection,addDoc,getDocs,doc,updateDoc,deleteDoc,serverTimestamp,query,orderBy,where,limit} from 'firebase/firestore';
import {db} from './firebase.js';
export const MODULES=['appointments','customers','services','staff','inventory','bills','campaigns'];
const ref=(companyId,module)=>{if(!companyId||!MODULES.includes(module))throw new Error('Invalid company or module');return collection(db,'companies',companyId,module)};
export async function listRecords(companyId,module){
 const snap=await getDocs(query(ref(companyId,module),orderBy('createdAt','desc')));
 return snap.docs.map(d=>({id:d.id,...d.data()}));
}
export async function createRecord(companyId,module,data,uid){
 return addDoc(ref(companyId,module),{...data,companyId,createdBy:uid,createdAt:serverTimestamp(),updatedAt:serverTimestamp()});
}
export async function updateRecord(companyId,module,id,data){
 return updateDoc(doc(db,'companies',companyId,module,id),{...data,updatedAt:serverTimestamp()});
}
export async function deleteRecord(companyId,module,id){
 return deleteDoc(doc(db,'companies',companyId,module,id));
}
