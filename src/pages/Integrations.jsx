import React,{useEffect,useState} from 'react';
import {useAuth} from '../context/AuthContext.jsx';
import {collection,getDocs} from 'firebase/firestore';
import {db} from '../services/firebase.js';

const items=[
 ['Facebook','Facebook Lead Ads','Meta Page webhook, Page ID, Page access token and approved lead permissions','facebook'],
 ['Instagram','Instagram Lead Ads','Eligible professional Instagram account linked to the Facebook Page; map its Lead Form ID','instagram'],
 ['Google Ads','Google Ads Lead Form Assets','Google Lead Form webhook URL and unique Google key for this company','google_ads'],
 ['WhatsApp','WhatsApp Business Cloud API','Phone Number ID, WhatsApp webhook subscription and company mapping','whatsapp'],
 ['Messenger','Facebook Messenger conversations','Separate Messenger webhook, permissions and reply workflow are still required','messenger'],
 ['Instagram Messaging','Instagram Direct messages','Separate Instagram Messaging webhook, permissions and reply workflow are still required','instagram_messaging'],
 ['Website Forms','Website enquiry tracking','Connect the website form to a secure company-scoped lead endpoint','website']
];
export default function Integrations(){
 const {profile}=useAuth();const [config,setConfig]=useState({});
 useEffect(()=>{if(!profile?.companyId)return;let alive=true;(async()=>{try{const s=await getDocs(collection(db,'companies',profile.companyId,'integrations'));if(alive)setConfig(Object.fromEntries(s.docs.map(d=>[d.id,d.data()]))) }catch(e){console.error(e)}})();return()=>{alive=false}},[profile?.companyId]);
 const state=id=>{const c=config[id]||{};return c.connected?'Connected':c.configured||c.status==='configured'?'Configured · test pending':'Not connected'};
 return <><div className="page-heading"><div><p className="eyebrow">CHANNEL CONNECTIONS</p><h1>Integrations</h1><p className="muted">A channel is only considered live after its webhook and a real test lead are verified.</p></div></div><div className="integration-grid">{items.map(([name,desc,need,id])=><article className="panel" key={id}><div className="integration-top"><h2>{name}</h2><span className={'status '+(config[id]?.connected?'converted':'')}>{state(id)}</span></div><p>{desc}</p><p className="tiny muted">Setup requirements: {need}</p><p className="notice-inline tiny">Credentials and tokens must stay in Firebase Functions / server-side private storage. Do not paste them into this browser page.</p></article>)}</div><section className="panel" style={{marginTop:18}}><h2>Firebase status</h2><p className="muted">Firebase Authentication, Firestore and Storage use the existing project configuration. Inbound webhook leads are saved into this company's central Leads collection and appear here in real time.</p></section></>;
}
