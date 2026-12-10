import {collection,addDoc,getDocs,doc,updateDoc,deleteDoc,query,orderBy,serverTimestamp,onSnapshot} from 'firebase/firestore';
import {ref,uploadBytes,getDownloadURL,deleteObject} from 'firebase/storage';
import {db,storage} from './firebase.js';
const leadsRef=companyId=>{if(!companyId)throw new Error('Company profile missing');return collection(db,'companies',companyId,'leads')};
export function subscribeLeads(companyId,onData,onError){
 return onSnapshot(query(leadsRef(companyId),orderBy('createdAt','desc')),s=>onData(s.docs.map(d=>({id:d.id,...d.data()}))),onError);
}
export async function listLeads(companyId){const s=await getDocs(query(leadsRef(companyId),orderBy('createdAt','desc')));return s.docs.map(d=>({id:d.id,...d.data()}));}
export async function createLead(companyId,data,uid){return addDoc(leadsRef(companyId),{...data,companyId,createdBy:uid,createdAt:serverTimestamp(),updatedAt:serverTimestamp()});}
export async function updateLead(companyId,id,data){return updateDoc(doc(db,'companies',companyId,'leads',id),{...data,updatedAt:serverTimestamp()});}
export async function removeLead(companyId,id){return deleteDoc(doc(db,'companies',companyId,'leads',id));}
export async function uploadLeadPhotos(companyId,leadId,files){
 if(files.length>5)throw new Error('Maximum 5 images per upload');
 const out=[];for(const f of files){if(!f.type.startsWith('image/')||f.size>5*1024*1024)throw new Error('Only images up to 5 MB are allowed');
 const path=`companies/${companyId}/leads/${leadId}/${Date.now()}-${f.name.replace(/[^a-zA-Z0-9._-]/g,'_')}`;
 const r=await uploadBytes(ref(storage,path),f,{contentType:f.type});out.push({path,url:await getDownloadURL(r.ref),name:f.name});}return out;
}
