const {onCall,onRequest,HttpsError}=require('firebase-functions/v2/https');
const {setGlobalOptions}=require('firebase-functions/v2');
const {defineSecret}=require('firebase-functions/params');
const admin=require('firebase-admin');
const crypto=require('crypto');

admin.initializeApp();
const db=admin.firestore();
setGlobalOptions({region:process.env.FUNCTIONS_REGION||'asia-south1',maxInstances:10});

const META_VERIFY_TOKEN=defineSecret('META_VERIFY_TOKEN');
const META_APP_SECRET=defineSecret('META_APP_SECRET');
const WHATSAPP_VERIFY_TOKEN=defineSecret('WHATSAPP_VERIFY_TOKEN');
const META_GRAPH_API_VERSION='v27.0';

function requireSuperAdmin(req){if(!req.auth)throw new HttpsError('unauthenticated','Sign in required');}
function safeEqual(a,b){
 const aa=Buffer.from(String(a||'')),bb=Buffer.from(String(b||''));
 return aa.length===bb.length&&aa.length>0&&crypto.timingSafeEqual(aa,bb);
}
function verifyMetaSignature(req,secret){
 const signature=req.get('x-hub-signature-256');
 if(!signature||!req.rawBody||!secret)return false;
 const expected='sha256='+crypto.createHmac('sha256',secret).update(req.rawBody).digest('hex');
 return safeEqual(signature,expected);
}
async function mappedCompany(externalId){
 const s=await db.doc(`webhookMappings/${externalId}`).get();
 if(!s.exists||!s.data().companyId)throw new Error('External account is not mapped to a NISS company');
 return s.data();
}
async function saveWebhookLead(companyId,platform,externalId,lead){
 if(!companyId||!externalId)throw new Error('Missing company or external lead ID');
 const id=crypto.createHash('sha256').update(`${platform}:${externalId}`).digest('hex');
 const ref=db.doc(`companies/${companyId}/leads/social_${id}`);
 await db.runTransaction(async tx=>{
  const old=await tx.get(ref);
  if(old.exists)return;
  tx.create(ref,{...lead,companyId,source:platform,status:'New',externalLeadId:String(externalId),createdVia:'webhook',createdBy:'system',createdAt:admin.firestore.FieldValue.serverTimestamp(),updatedAt:admin.firestore.FieldValue.serverTimestamp()});
 });
}
function metaFieldMap(payload){
 return Object.fromEntries((payload.field_data||[]).map(x=>[String(x.name||'').toLowerCase(),(x.values||[]).join(', ')]));
}
exports.createOwnerAccount=onCall(async(req)=>{
 requireSuperAdmin(req);
 const caller=await db.doc(`users/${req.auth.uid}`).get();
 if(!caller.exists||caller.data().role!=='super_admin'||caller.data().status!=='active')throw new HttpsError('permission-denied','Super Admin permission required');
 const {companyName,ownerName,email,password}=req.data||{};
 if(!companyName||!ownerName||!email||!password||String(password).length<8)throw new HttpsError('invalid-argument','Company, owner, valid email and 8+ character temporary password are required');
 let created;
 try{
  created=await admin.auth().createUser({email:String(email).trim().toLowerCase(),password,displayName:ownerName});
  const companyRef=db.collection('companies').doc(),batch=db.batch();
  batch.set(companyRef,{name:String(companyName).trim(),status:'active',createdAt:admin.firestore.FieldValue.serverTimestamp(),createdBy:req.auth.uid});
  batch.set(db.doc(`users/${created.uid}`),{email:String(email).trim().toLowerCase(),displayName:String(ownerName).trim(),role:'owner',companyId:companyRef.id,companyName:String(companyName).trim(),status:'active',createdAt:admin.firestore.FieldValue.serverTimestamp(),createdBy:req.auth.uid,mustChangePassword:true});
  await batch.commit();return {uid:created.uid,companyId:companyRef.id};
 }catch(e){if(created)await admin.auth().deleteUser(created.uid).catch(()=>{});console.error(e);throw new HttpsError('internal','Owner account could not be provisioned');}
});

/**
 * Meta Page webhook. Page IDs are mapped to a company. Form IDs can override
 * the platform label so Instagram Lead Ads are stored as Instagram.
 */
exports.metaWebhook=onRequest({secrets:[META_VERIFY_TOKEN,META_APP_SECRET]},async(req,res)=>{
 if(req.method==='GET'){
  const ok=req.query['hub.mode']==='subscribe'&&safeEqual(req.query['hub.verify_token'],META_VERIFY_TOKEN.value());
  return res.status(ok?200:403).send(ok?req.query['hub.challenge']:'Verification failed');
 }
 if(req.method!=='POST')return res.sendStatus(405);
 if(!verifyMetaSignature(req,META_APP_SECRET.value()))return res.sendStatus(401);
 try{
  for(const entry of req.body.entry||[])for(const change of entry.changes||[]){
   if(change.field!=='leadgen')continue;
   const pageId=String(entry.id||change.value?.page_id||''),formId=String(change.value?.form_id||''),leadId=String(change.value?.leadgen_id||'');
   if(!pageId||!leadId)continue;
   let mapping;
   if(formId){const formSnap=await db.doc(`webhookMappings/meta_form_${formId}`).get();if(formSnap.exists)mapping=formSnap.data();}
   if(!mapping)mapping=await mappedCompany(pageId);
   const companyId=mapping.companyId;
   const integration=await db.doc(`companies/${companyId}/private/integrations/meta`).get();
   const pageToken=integration.exists?integration.data().pageAccessToken:'';
   if(!pageToken)throw new Error('Meta Page access token is not configured for this company');
   const url=`https://graph.facebook.com/${META_GRAPH_API_VERSION}/${encodeURIComponent(leadId)}?access_token=${encodeURIComponent(pageToken)}`;
   const response=await fetch(url);
   if(!response.ok){const body=await response.text();console.error('Meta lead fetch failed',response.status,body.slice(0,500));throw new Error('Meta Graph API lead lookup failed');}
   const fields=metaFieldMap(await response.json());
   const platform=mapping.platform==='Instagram'?'Instagram':'Facebook';
   await saveWebhookLead(companyId,platform,leadId,{name:fields.full_name||fields.name||[fields.first_name,fields.last_name].filter(Boolean).join(' ')||`${platform} Lead`,phone:fields.phone_number||'',email:fields.email||'',message:fields.message||'',platformPageId:pageId,platformFormId:formId,rawFieldNames:Object.keys(fields)});
  }
  return res.sendStatus(200);
 }catch(e){console.error('Meta webhook error',e);return res.sendStatus(500);}
});

/** WhatsApp Cloud API inbound messages become leads in the mapped company. */
exports.whatsappWebhook=onRequest({secrets:[WHATSAPP_VERIFY_TOKEN,META_APP_SECRET]},async(req,res)=>{
 if(req.method==='GET'){
  const ok=req.query['hub.mode']==='subscribe'&&safeEqual(req.query['hub.verify_token'],WHATSAPP_VERIFY_TOKEN.value());
  return res.status(ok?200:403).send(ok?req.query['hub.challenge']:'Verification failed');
 }
 if(req.method!=='POST')return res.sendStatus(405);
 if(!verifyMetaSignature(req,META_APP_SECRET.value()))return res.sendStatus(401);
 try{
  for(const entry of req.body.entry||[])for(const change of entry.changes||[]){
   const value=change.value||{},phoneId=String(value.metadata?.phone_number_id||'');
   if(!phoneId)continue;
   const mapping=await mappedCompany(phoneId),companyId=mapping.companyId;
   for(const m of value.messages||[]){
    const contact=(value.contacts||[]).find(c=>c.wa_id===m.from)||{};
    await saveWebhookLead(companyId,'WhatsApp',m.id,{name:contact.profile?.name||m.from,phone:m.from||'',email:'',message:m.text?.body||`Incoming WhatsApp message (${m.type})`,whatsappMessageId:m.id,whatsappPhoneNumberId:phoneId});
   }
  }
  return res.sendStatus(200);
 }catch(e){console.error('WhatsApp webhook error',e);return res.sendStatus(500);}
});

/**
 * Google Ads Lead Form webhook. Each company gets a unique google_key.
 * Only its SHA-256 hash is stored in Firestore as a routing key.
 */
exports.googleAdsLeadWebhook=onRequest({cors:false},async(req,res)=>{
 if(req.method!=='POST')return res.status(405).json({message:'POST required'});
 try{
  const body=req.body||{},googleKey=body.google_key||body.Google_key||'';
  if(!googleKey)return res.status(400).json({message:'google_key is required'});
  const keyHash=crypto.createHash('sha256').update(String(googleKey)).digest('hex');
  const snap=await db.doc(`webhookMappings/google_${keyHash}`).get();
  if(!snap.exists||!snap.data().companyId)return res.status(403).json({message:'Invalid Google Ads webhook key'});
  const mapping=snap.data(),companyId=mapping.companyId;
  const cols=Array.isArray(body.user_column_data)?body.user_column_data:[];
  const values={};
  for(const c of cols){const k=String(c.column_id||c.column_name||'').toUpperCase();values[k]=c.string_value||c.column_value?.string_value||'';}
  const name=values.FULL_NAME||[values.FIRST_NAME,values.LAST_NAME].filter(Boolean).join(' ')||'Google Ads Lead';
  const leadId=String(body.lead_id||'');
  if(!leadId)return res.status(400).json({message:'lead_id is required'});
  await saveWebhookLead(companyId,'Google Ads',leadId,{name,phone:values.PHONE_NUMBER||values.WORK_PHONE||'',email:values.EMAIL||values.WORK_EMAIL||'',message:'Google Ads Lead Form enquiry',googleFormId:String(body.form_id||''),googleCampaignId:String(body.campaign_id||''),googleAdGroupId:String(body.adgroup_id||''),googleClickId:String(body.gcl_id||''),isTest:body.is_test===true,leadSubmitTime:body.lead_submit_time||null});
  return res.status(200).json({});
 }catch(e){console.error('Google Ads lead webhook error',e);return res.status(500).json({message:'Temporary lead processing error'});}
});

exports.completeOwnerSetup=onCall(async(req)=>{
 if(!req.auth)throw new HttpsError('unauthenticated','Sign in required');
 const ref=db.doc(`users/${req.auth.uid}`),snap=await ref.get();
 if(!snap.exists||snap.data().role!=='owner'||snap.data().status!=='active'||snap.data().mustChangePassword!==true)throw new HttpsError('failed-precondition','No owner setup action is pending');
 await ref.update({mustChangePassword:false,updatedAt:admin.firestore.FieldValue.serverTimestamp()});return {ok:true};
});
exports.setOwnerStatus=onCall(async(req)=>{
 requireSuperAdmin(req);
 const caller=await db.doc(`users/${req.auth.uid}`).get();
 if(!caller.exists||caller.data().role!=='super_admin'||caller.data().status!=='active')throw new HttpsError('permission-denied','Super Admin permission required');
 const {uid,status}=req.data||{};
 if(!uid||!['active','inactive'].includes(status))throw new HttpsError('invalid-argument','Valid owner UID and status required');
 const target=db.doc(`users/${uid}`),snap=await target.get();
 if(!snap.exists||snap.data().role!=='owner')throw new HttpsError('not-found','Owner account not found');
 await target.update({status,updatedAt:admin.firestore.FieldValue.serverTimestamp()});
 await db.doc(`companies/${snap.data().companyId}`).update({status,updatedAt:admin.firestore.FieldValue.serverTimestamp()});
 return {uid,status};
});
exports.health=onRequest((req,res)=>res.status(200).json({ok:true,service:'niss-crm-functions'}));
