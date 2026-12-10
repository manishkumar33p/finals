import React from 'react';
import {Navigate} from 'react-router-dom';
import {useAuth} from '../context/AuthContext.jsx';
export default function ProtectedRoute({children,allow}){
 const {user,profile,loading}=useAuth();
 if(loading)return <div className="center-screen">Loading NISS CRM…</div>;
 if(!user)return <Navigate to="/login" replace/>;
 if(!profile||profile.status!=='active'||!profile.role)return <div className="center-screen"><div className="notice"><h2>Account setup pending</h2><p>Administrator must provision an active role in users/{'{uid}'}.</p></div></div>;
 if(allow&&!allow.includes(profile.role))return <Navigate to="/" replace/>;
 if(profile.role!=='super_admin'&&!profile.companyId)return <div className="center-screen"><div className="notice"><h2>Company setup pending</h2><p>Your account does not have a company assignment.</p></div></div>;
 return children;
}
