import { createClient } from '@supabase/supabase-js';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

function requiredEnv(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing server environment variable: ${name}`);
  return value;
}

export function getSupabaseAdmin() {
  return createClient(
    requiredEnv('SUPABASE_URL'),
    requiredEnv('SUPABASE_SERVICE_ROLE_KEY'),
    { auth: { autoRefreshToken: false, persistSession: false } }
  );
}

export function getFirebaseAdminAuth() {
  if (!getApps().length) {
    const raw = requiredEnv('FIREBASE_SERVICE_ACCOUNT');
    let serviceAccount;
    try {
      serviceAccount = JSON.parse(raw);
    } catch {
      throw new Error('FIREBASE_SERVICE_ACCOUNT must contain valid service-account JSON.');
    }
    initializeApp({ credential: cert(serviceAccount) });
  }
  return getAuth();
}

export async function requireSupabaseUser(req) {
  const header = req.headers.authorization || '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) return { error: 'Missing Supabase access token.', status: 401 };
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.auth.getUser(match[1]);
  if (error || !data?.user) return { error: 'Invalid or expired Supabase session.', status: 401 };
  return { user: data.user, accessToken: match[1], supabase };
}

export function setCors(res) {
  res.setHeader('Access-Control-Allow-Origin', process.env.ALLOWED_ORIGIN || '*');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, OPTIONS');
}

export function sendJson(res, status, body) {
  res.status(status).setHeader('Content-Type', 'application/json').json(body);
}
