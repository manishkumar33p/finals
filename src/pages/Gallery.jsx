import React,{useEffect,useState} from 'react';
import {ref,uploadBytes,getDownloadURL,listAll,deleteObject} from 'firebase/storage';
import {storage} from '../services/firebase.js';import {useAuth} from '../context/AuthContext.jsx';
export default function Gallery(){const {profile}=useAuth();const [files,setFiles]=useState([]),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const path=`companies/${profile.companyId}/gallery`;
 const load=async()=>{try{const r=await listAll(ref(storage,path));setFiles(await Promise.all(r.items.map(async item=>({ref:item,url:await getDownloadURL(item)}))))}catch(e){setError(e.message)}};
 useEffect(()=>{if(profile?.companyId)load()},[profile?.companyId]);
 const upload=async e=>{setBusy(true);try{for(const f of Array.from(e.target.files||[])){if(!f.type.startsWith('image/')||f.size>10*1024*1024)throw Error('Only images up to 10 MB allowed');await uploadBytes(ref(storage,`${path}/${Date.now()}-${f.name.replace(/[^a-z0-9._-]/gi,'_')}`),f,{contentType:f.type})}await load()}catch(e){setError(e.message)}finally{setBusy(false);e.target.value=''}};
 const del=async item=>{if(confirm('Delete this image?')){await deleteObject(item.ref);await load()}};
 return <><div className="page-heading"><div><p className="eyebrow">MEDIA LIBRARY</p><h1>Gallery</h1><p className="muted">Images are stored in your company Firebase Storage path.</p></div><label className="primary-btn">{busy?'Uploading…':'Upload Images'}<input hidden type="file" accept="image/*" multiple onChange={upload}/></label></div>{error&&<p className="form-message">{error}</p>}<div className="gallery-grid">{files.map(f=><article className="panel" key={f.ref.fullPath}><img src={f.url} alt={f.ref.name}/><button className="secondary-btn" onClick={()=>del(f)}>Delete</button></article>)}</div>{!files.length&&<p className="empty">No images uploaded.</p>}</>;
}
