import { signInWithEmailAndPassword, sendPasswordResetEmail, signOut } from 'firebase/auth';
import { auth } from './firebase.js';

export const login = (email, password) =>
  signInWithEmailAndPassword(auth, String(email || '').trim().toLowerCase(), password);

export const resetPassword = email =>
  sendPasswordResetEmail(auth, String(email || '').trim().toLowerCase());

export const logout = () => signOut(auth);
