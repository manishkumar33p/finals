// Run only on a trusted admin workstation. Never commit .env values or print secrets.
const admin=require('firebase-admin');
const crypto=require('crypto');
admin.initializeApp({projectId:process.env.GCLOUD_PROJECT||'spas-79e41'});
async function main(){
 const companyId=process.env.COMPANY_ID;
 if(!companyId)throw new Error('Set COMPANY_ID');
 const db=admin.firestore(),batch=db.batch(),now=admin.firestore.FieldValue.serverTimestamp();
 const pageId=process.env.META_PAGE_ID,pageToken=process.env.META_PAGE_ACCESS_TOKEN,formId=process.env.META_FORM_ID;
 const metaPlatform=process.env.META_PLATFORM==='Instagram'?'Instagram':'Facebook';
 if(pageId)batch.set(db.doc(`webhookMappings/${pageId}`),{companyId,platform:'Facebook',updatedAt:now},{merge:true});
 if(formId)batch.set(db.doc(`webhookMappings/meta_form_${formId}`),{companyId,platform:metaPlatform,pageId:pageId||null,updatedAt:now},{merge:true});
 if(pageToken)batch.set(db.doc(`companies/${companyId}/private/integrations/meta`),{pageAccessToken:pageToken,updatedAt:now},{merge:true});
 if(pageId||formId||pageToken){
  if(pageId&&pageToken)batch.set(db.doc(`companies/${companyId}/integrations/facebook`),{configured:true,connected:false,status:'configured',updatedAt:now},{merge:true});
  if(formId&&metaPlatform==='Instagram')batch.set(db.doc(`companies/${companyId}/integrations/instagram`),{configured:true,connected:false,status:'configured',updatedAt:now},{merge:true});
 }
 const phoneId=process.env.WHATSAPP_PHONE_NUMBER_ID;
 if(phoneId){
  batch.set(db.doc(`webhookMappings/${phoneId}`),{companyId,platform:'WhatsApp',updatedAt:now},{merge:true});
  batch.set(db.doc(`companies/${companyId}/integrations/whatsapp`),{configured:true,connected:false,status:'configured',updatedAt:now},{merge:true});
 }
 const googleKey=process.env.GOOGLE_ADS_WEBHOOK_KEY;
 if(googleKey){
  const hash=crypto.createHash('sha256').update(googleKey).digest('hex');
  batch.set(db.doc(`webhookMappings/google_${hash}`),{companyId,platform:'Google Ads',updatedAt:now},{merge:true});
  batch.set(db.doc(`companies/${companyId}/integrations/google_ads`),{configured:true,connected:false,status:'configured',updatedAt:now},{merge:true});
 }
 await batch.commit();
 console.log('Company webhook mappings saved. Secret values were not printed.');
}
main().then(()=>process.exit(0)).catch(e=>{console.error(e.message);process.exit(1)});
