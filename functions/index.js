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

// ================= META OAUTH: CUSTOMER SELF-SERVICE CONNECTION =================

const META_APP_ID_SECRET = defineSecret('META_APP_ID');
const META_REDIRECT_SECRET = defineSecret('META_APP_REDIRECT_URI');

function createMetaState(payload, secret) {
 const data = Buffer.from(JSON.stringify(payload)).toString('base64url');
 const signature = crypto.createHmac('sha256', secret).update(data).digest('hex');
 return `${data}.${signature}`;
}

function readMetaState(state, secret) {
 const parts = String(state || '').split('.');
 if (parts.length !== 2) throw new Error('Invalid OAuth state');
 const expected = crypto.createHmac('sha256', secret).update(parts[0]).digest('hex');
 if (!safeEqual(parts[1], expected)) throw new Error('OAuth state verification failed');
 const payload = JSON.parse(Buffer.from(parts[0], 'base64url').toString());
 if (!payload.exp || payload.exp < Date.now()) throw new Error('OAuth session expired');
 return payload;
}

function metaHtml(title, message) {
 return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head><body style="font-family:Arial,sans-serif;padding:35px;max-width:650px;margin:auto"><h2>${title}</h2><p>${message}</p></body></html>`;
}

exports.startMetaOAuth = onCall({
 secrets: [META_APP_ID_SECRET, META_REDIRECT_SECRET, META_APP_SECRET]
}, async (req) => {
 if (!req.auth) throw new HttpsError('unauthenticated', 'Please sign in first');

 const userSnap = await db.doc(`users/${req.auth.uid}`).get();
 if (!userSnap.exists) throw new HttpsError('permission-denied', 'User profile not found');

 const profile = userSnap.data();
 if (profile.status !== 'active' || !['owner', 'admin'].includes(profile.role) || !profile.companyId) {
  throw new HttpsError('permission-denied', 'Only an active company owner or admin can connect Meta');
 }

 const payload = {
  uid: req.auth.uid,
  companyId: profile.companyId,
  nonce: crypto.randomBytes(24).toString('hex'),
  exp: Date.now() + 10 * 60 * 1000
 };

 const state = createMetaState(payload, META_APP_SECRET.value());
 const redirectUri = META_REDIRECT_SECRET.value();

 const params = new URLSearchParams({
  client_id: META_APP_ID_SECRET.value(),
  redirect_uri: redirectUri,
  state,
  response_type: 'code',
  scope: 'pages_show_list,pages_read_engagement,pages_manage_metadata,leads_retrieval'
 });

 return { url: `https://www.facebook.com/${META_GRAPH_API_VERSION}/dialog/oauth?${params.toString()}` };
});

exports.metaOAuthCallback = onRequest({
 secrets: [META_APP_ID_SECRET, META_REDIRECT_SECRET, META_APP_SECRET]
}, async (req, res) => {
 try {
  if (req.method !== 'GET') return res.sendStatus(405);

  const state = String(req.query.state || '');
  const payload = readMetaState(state, META_APP_SECRET.value());
  const redirectUri = META_REDIRECT_SECRET.value();

  // Facebook returns here after the customer approves access.
  if (req.query.error) {
   return res.status(400).send(metaHtml('Meta connection cancelled', 'Facebook authorization was cancelled. Please return to your CRM and try again.'));
  }

  // Customer has selected a Page from the list.
  if (req.query.page_id) {
   const sessionRef = db.doc(`metaOAuthSessions/${payload.nonce}`);
   const sessionSnap = await sessionRef.get();

   if (!sessionSnap.exists) throw new Error('OAuth session not found. Please reconnect Meta.');
   const session = sessionSnap.data();

   if (session.uid !== payload.uid || session.companyId !== payload.companyId || session.expiresAt < Date.now()) {
    throw new Error('OAuth session expired or does not match this account.');
   }

   const page = (session.pages || []).find(p => p.id === String(req.query.page_id));
   if (!page) throw new Error('Selected Facebook Page was not found in this session.');

   const mappingRef = db.doc(`webhookMappings/${page.id}`);
   const existingMapping = await mappingRef.get();

   if (existingMapping.exists && existingMapping.data().companyId !== payload.companyId) {
    throw new Error('This Facebook Page is already connected to another CRM company. Contact NISS support.');
   }

   const subscribeResponse = await fetch(
    `https://graph.facebook.com/${META_GRAPH_API_VERSION}/${encodeURIComponent(page.id)}/subscribed_apps`,
    {
     method: 'POST',
     headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
     body: new URLSearchParams({
      subscribed_fields: 'leadgen',
      access_token: page.access_token
     })
    }
   );

   const subscribeData = await subscribeResponse.json();
   if (!subscribeResponse.ok || subscribeData.success !== true) {
    console.error('Meta Page subscription failed', subscribeData);
    throw new Error('Facebook Page subscription failed. Check Meta permissions and try reconnecting.');
   }

   const batch = db.batch();

   batch.set(db.doc(`companies/${payload.companyId}/private/integrations/meta`), {
    pageAccessToken: page.access_token,
    pageId: page.id,
    pageName: page.name,
    connectedAt: admin.firestore.FieldValue.serverTimestamp(),
    connectedBy: payload.uid
   }, { merge: true });

   batch.set(mappingRef, {
    companyId: payload.companyId,
    platform: 'Facebook',
    pageId: page.id,
    pageName: page.name,
    connectedAt: admin.firestore.FieldValue.serverTimestamp(),
    connectedBy: payload.uid
   }, { merge: true });

   batch.set(db.doc(`companies/${payload.companyId}/integrations/facebook`), {
    connected: true,
    pageId: page.id,
    pageName: page.name,
    status: 'connected',
    connectedAt: admin.firestore.FieldValue.serverTimestamp()
   }, { merge: true });

   batch.delete(sessionRef);
   await batch.commit();

   return res.status(200).send(metaHtml(
    'Meta connected successfully',
    'Your Facebook Page is connected to your CRM. You can close this tab and return to NISS CRM.'
   ));
  }

  // First callback: exchange the authorization code for a user token.
  const code = String(req.query.code || '');
  if (!code) throw new Error('Facebook authorization code is missing.');

  const tokenParams = new URLSearchParams({
   client_id: META_APP_ID_SECRET.value(),
   client_secret: META_APP_SECRET.value(),
   redirect_uri: redirectUri,
   code
  });

  const shortResponse = await fetch(
   `https://graph.facebook.com/${META_GRAPH_API_VERSION}/oauth/access_token?${tokenParams}`
  );
  const shortData = await shortResponse.json();
  if (!shortResponse.ok || !shortData.access_token) throw new Error('Could not exchange Facebook authorization code.');

  const longParams = new URLSearchParams({
   grant_type: 'fb_exchange_token',
   client_id: META_APP_ID_SECRET.value(),
   client_secret: META_APP_SECRET.value(),
   fb_exchange_token: shortData.access_token
  });

  const longResponse = await fetch(
   `https://graph.facebook.com/${META_GRAPH_API_VERSION}/oauth/access_token?${longParams}`
  );
  const longData = await longResponse.json();
  if (!longResponse.ok || !longData.access_token) throw new Error('Could not obtain a long-lived Facebook access token.');

  const pagesResponse = await fetch(
   `https://graph.facebook.com/${META_GRAPH_API_VERSION}/me/accounts?fields=id,name,access_token,tasks&limit=100&access_token=${encodeURIComponent(longData.access_token)}`
  );
  const pagesData = await pagesResponse.json();

  if (!pagesResponse.ok || !Array.isArray(pagesData.data)) {
   console.error('Meta Page list failed', pagesData);
   throw new Error('Could not retrieve Facebook Pages. Check the granted permissions.');
  }

  if (!pagesData.data.length) {
   return res.status(200).send(metaHtml('No Facebook Pages found', 'This Facebook account did not return any Pages. Check that you have access to a Page, then reconnect.'));
  }

  await db.doc(`metaOAuthSessions/${payload.nonce}`).set({
   uid: payload.uid,
   companyId: payload.companyId,
   pages: pagesData.data.map(p => ({
    id: String(p.id),
    name: String(p.name || 'Facebook Page'),
    access_token: String(p.access_token || '')
   })).filter(p => p.access_token),
   expiresAt: Date.now() + 10 * 60 * 1000,
   createdAt: admin.firestore.FieldValue.serverTimestamp()
  });

  const options = pagesData.data.filter(p => p.access_token).map(p =>
   `<li style="margin:15px 0"><a style="font-size:18px" href="${redirectUri}?state=${encodeURIComponent(state)}&page_id=${encodeURIComponent(p.id)}">${String(p.name || 'Facebook Page').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}</a></li>`
  ).join('');

  return res.status(200).send(
   `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Select Facebook Page</title></head><body style="font-family:Arial,sans-serif;padding:35px;max-width:650px;margin:auto"><h2>Select your Facebook Page</h2><p>Choose the Page you want to connect to your NISS CRM company.</p><ul>${options}</ul></body></html>`
  );

 } catch (e) {
  console.error('Meta OAuth callback error', e);
  return res.status(400).send(metaHtml('Meta connection failed', 'Please return to your CRM, check your Meta permissions and try connecting again.'));
 }
});

// ================= END META OAUTH =================
