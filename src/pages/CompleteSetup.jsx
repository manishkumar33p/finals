import React,{useState} from 'react';
import {Navigate} from 'react-router-dom';
import {updatePassword} from 'firebase/auth';
import {getFunctions,httpsCallable} from 'firebase/functions';
import {auth,firebaseApp} from '../services/firebase.js';
import {useAuth} from '../context/AuthContext.jsx';
export default function CompleteSetup(){const {user,profile,loading}=useAuth();const [password,setPassword]=useState(''),[confirmPassword,setConfirmPassword]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 if(loading)return <div className="center-screen">Loading…</div>;if(!user)return <Navigate to="/login" replace/>;if(!profile?.mustChangePassword)return <Navigate to="/" replace/>;
 const submit=async e=>{e.preventDefault();setError('');if(password.length<8)return setError('Password कम से कम 8 characters का होना चाहिए।');if(password!==confirmPassword)return setError('दोनों Password match नहीं कर रहे।');setBusy(true);try{await updatePassword(auth.currentUser,password);const fn=httpsCallable(getFunctions(firebaseApp,'asia-south1'),'completeOwnerSetup');await fn();window.location.href='/';}catch(e){setError(e.message)}finally{setBusy(false)}};
 return <main className="login-page"><section className="login-card"><p className="eyebrow">ACCOUNT SECURITY</p><h1>Set a new password</h1><p className="muted">Your administrator created a temporary password. Set your private password to continue.</p><form onSubmit={submit}><label>New Password</label><input required minLength={8} type="password" value={password} onChange={e=>setPassword(e.target.value)}/><label>Confirm Password</label><input required minLength={8} type="password" value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)}/>{error&&<p className="form-message">{error}</p>}<button className="primary-btn full" disabled={busy}>{busy?'Updating…':'Update Password'}</button></form></section></main>;
}
