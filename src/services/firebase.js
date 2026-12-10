import { initializeApp, getApps } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
const config={
 apiKey:import.meta.env.VITE_FIREBASE_API_KEY,
 authDomain:import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
 projectId:import.meta.env.VITE_FIREBASE_PROJECT_ID || 'spas-79e41',
 storageBucket:import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
 messagingSenderId:import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
 appId:import.meta.env.VITE_FIREBASE_APP_ID,
 measurementId:import.meta.env.VITE_FIREBASE_MEASUREMENT_ID
};
const required=['apiKey','authDomain','projectId','storageBucket','messagingSenderId','appId'];
const missing=required.filter(k=>!config[k]);
if(missing.length) console.warn('Firebase configuration missing:',missing.join(', '));
export const firebaseApp=getApps().length?getApps()[0]:initializeApp(config);
export const auth=getAuth(firebaseApp);
export const db=getFirestore(firebaseApp);
export const storage=getStorage(firebaseApp);
