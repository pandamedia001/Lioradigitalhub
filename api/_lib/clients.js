import { createClient } from '@supabase/supabase-js';
import admin from 'firebase-admin';

let supabaseAdmin;
let firebaseApp;

export function getSupabaseAdmin() {
  if (supabaseAdmin) return supabaseAdmin;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Supabase server credentials are not configured.');
  supabaseAdmin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return supabaseAdmin;
}
export function getFirebaseAdminAuth() {
  if (!firebaseApp) {
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
    if (!raw) throw new Error('Firebase Admin credentials are not configured.');
    const credential = JSON.parse(raw);
    firebaseApp = admin.apps.length ? admin.app() : admin.initializeApp({ credential: admin.credential.cert(credential) });
  }
  return firebaseApp.auth();
}
export function setCors(res) {
  res.setHeader('Access-Control-Allow-Origin', process.env.ALLOWED_ORIGIN || '*');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
}
export function sendJson(res, status, body) {
  return res.status(status).setHeader('Content-Type', 'application/json').json(body);
}
