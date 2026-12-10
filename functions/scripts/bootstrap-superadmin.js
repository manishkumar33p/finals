// Run only from a trusted administrator workstation with Application Default Credentials.
const admin=require('firebase-admin');
admin.initializeApp({projectId:process.env.GCLOUD_PROJECT||'spas-79e41'});
async function main(){
 const uid=process.env.SUPER_ADMIN_UID,email=process.env.SUPER_ADMIN_EMAIL;
 if(!uid||!email)throw new Error('Set SUPER_ADMIN_UID and SUPER_ADMIN_EMAIL');
 await admin.firestore().doc(`users/${uid}`).set({email,role:'super_admin',status:'active',displayName:'NISS Platform Administrator',createdAt:admin.firestore.FieldValue.serverTimestamp()},{merge:true});
 console.log('Super Admin profile provisioned for',email);
}
main().then(()=>process.exit(0)).catch(e=>{console.error(e);process.exit(1)});
