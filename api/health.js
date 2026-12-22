import { getSupabaseAdmin, getFirebaseAdminAuth, setCors, sendJson } from './_lib/clients.js';

export default async function handler(req, res) {
  setCors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'Method not allowed.' });

  try {
    const supabase = getSupabaseAdmin();
    const { error } = await supabase.from('profiles').select('id').limit(1);
    if (error) throw new Error(`Supabase connection failed: ${error.message}`);
    // Initializing Firebase Admin confirms the private service-account setting parses.
    getFirebaseAdminAuth();
    return sendJson(res, 200, { ok: true, supabase: 'connected', firebaseAdmin: 'initialized' });
  } catch (error) {
    console.error('LIORA health check failed:', error);
    return sendJson(res, 500, { ok: false, error: error.message || 'Backend connection failed.' });
  }
}
