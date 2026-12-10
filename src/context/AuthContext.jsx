import React,{createContext,useContext,useEffect,useState} from 'react';
import {onAuthStateChanged} from 'firebase/auth';
import {doc,getDoc} from 'firebase/firestore';
import {auth,db} from '../services/firebase.js';
const AuthContext=createContext(null);
export function AuthProvider({children}){
 const [user,setUser]=useState(null),[profile,setProfile]=useState(null),[loading,setLoading]=useState(true);
 useEffect(()=>onAuthStateChanged(auth,async current=>{
  setLoading(true);setUser(current);setProfile(null);
  if(current){try{const s=await getDoc(doc(db,'users',current.uid));if(s.exists())setProfile(s.data());}catch(e){console.error(e);}}
  setLoading(false);
 }),[]);
 return <AuthContext.Provider value={{user,profile,loading}}>{children}</AuthContext.Provider>;
}
export const useAuth=()=>useContext(AuthContext);
