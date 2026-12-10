import React, { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { login, resetPassword } from '../services/auth.js';
import { Heart, LockKeyhole, Mail, ShieldCheck, Building2, Eye, EyeOff } from 'lucide-react';

function readableAuthError(error) {
  const code = error?.code || '';
  if (code.includes('invalid-credential') || code.includes('wrong-password') || code.includes('user-not-found')) return 'Email या Password सही नहीं है। कृपया दोबारा जाँचें।';
  if (code.includes('too-many-requests')) return 'कई बार गलत प्रयास हुए हैं। कुछ देर बाद फिर कोशिश करें।';
  if (code.includes('network-request-failed')) return 'Internet connection जाँचें और फिर कोशिश करें।';
  if (code.includes('invalid-api-key')) return 'Firebase API configuration सही नहीं है। .env.local जाँचें।';
  return error?.message || 'Login नहीं हो पाया। कृपया दोबारा कोशिश करें।';
}

export default function Login() {
  const { user, profile, loading } = useAuth();
  const navigate = useNavigate();
  const [mode, setMode] = useState('owner');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [message, setMessage] = useState('');
  const [messageType, setMessageType] = useState('error');
  const [busy, setBusy] = useState(false);

  if (loading) return <div className="center-screen">Loading NISS CRM…</div>;
  if (user && profile?.status === 'active') {
    return <Navigate to={profile.role === 'super_admin' ? '/super-admin' : '/'} replace />;
  }

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      const credential = await login(email, password);
      const { getDoc, doc } = await import('firebase/firestore');
      const { db } = await import('../services/firebase.js');
      const snapshot = await getDoc(doc(db, 'users', credential.user.uid));
      const account = snapshot.exists() ? snapshot.data() : null;
      if (!account || account.status !== 'active') throw new Error('यह Account अभी Active/Provisioned नहीं है। NISS Administrator से संपर्क करें।');
      if (mode === 'super' && account.role !== 'super_admin') throw new Error('यह Super Admin account नहीं है। Owner Login चुनें।');
      if (mode === 'owner' && !['owner', 'admin', 'staff'].includes(account.role)) throw new Error('इस Account के लिए Owner / Staff Login उपलब्ध नहीं है।');
      navigate(account.role === 'super_admin' ? '/super-admin' : (account.mustChangePassword ? '/force-password' : '/'), { replace: true });
    } catch (error) {
      setMessage(readableAuthError(error));
      setMessageType('error');
    } finally {
      setBusy(false);
    }
  }

  async function forgotPassword() {
    setMessage('');
    try {
      if (!email.trim()) throw new Error('पहले अपना registered email address भरें।');
      await resetPassword(email);
      setMessage('Password reset link आपके registered email पर भेज दिया गया है।');
      setMessageType('success');
    } catch (error) {
      setMessage(readableAuthError(error));
      setMessageType('error');
    }
  }

  return (
    <main className="login-page">
      <section className="login-card" aria-labelledby="login-title">
        <div className="brand-mark"><Heart size={25} /></div>
        <p className="eyebrow">NISS TECHNOLOGY</p>
        <h1 id="login-title">CRM Workspace</h1>
        <p className="muted">Secure business management platform</p>

        <div className="login-tabs" role="tablist" aria-label="Login type">
          <button type="button" className={mode === 'owner' ? 'selected' : ''} onClick={() => { setMode('owner'); setMessage(''); }}>
            <Building2 size={16} /> Owner Login
          </button>
          <button type="button" className={mode === 'super' ? 'selected' : ''} onClick={() => { setMode('super'); setMessage(''); }}>
            <ShieldCheck size={16} /> Super Admin
          </button>
        </div>

        <form onSubmit={submit}>
          <label htmlFor="login-email">Email address</label>
          <div className="input-wrap"><Mail size={17} /><input id="login-email" type="email" autoComplete="username" required value={email} onChange={event => setEmail(event.target.value)} placeholder="name@company.com" /></div>
          <label htmlFor="login-password">Password</label>
          <div className="input-wrap"><LockKeyhole size={17} /><input id="login-password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" required value={password} onChange={event => setPassword(event.target.value)} placeholder="Enter password" /><button type="button" className="password-toggle" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword(value => !value)}>{showPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button></div>
          {message && <p className={messageType === 'success' ? 'notice-inline' : 'form-message'} role="alert">{message}</p>}
          <button className="primary-btn full" type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in securely'}</button>
        </form>
        <button type="button" className="text-btn" onClick={forgotPassword}>Forgot password?</button>
        <p className="tiny muted">Accounts are provisioned by NISS Technology administration. Public registration is disabled.</p>
      </section>
    </main>
  );
}
