import { getFirebaseAdminAuth, requireSupabaseUser, setCors, sendJson } from '../_lib/clients.js';

export default async function handler(req, res) {
  setCors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'Method not allowed.' });

  try {
    const auth = await requireSupabaseUser(req);
    if (auth.error) return sendJson(res, auth.status, { ok: false, error: auth.error });

    const firebaseIdToken = req.body?.firebaseIdToken;
    if (typeof firebaseIdToken !== 'string' || !firebaseIdToken) {
      return sendJson(res, 400, { ok: false, error: 'Firebase ID token is required.' });
    }

    const firebaseUser = await getFirebaseAdminAuth().verifyIdToken(firebaseIdToken);
    const firebaseUid = firebaseUser.uid;
    if (!firebaseUid) return sendJson(res, 401, { ok: false, error: 'Invalid Firebase identity.' });

    // The Firebase token proves possession of the Firebase account; the Supabase
    // bearer token proves possession of the matching LIORA member account.
    const { data: existing, error: lookupError } = await auth.supabase
      .from('profiles')
      .select('id, firebase_uid')
      .eq('id', auth.user.id)
      .maybeSingle();
    if (lookupError) throw lookupError;
    if (!existing) return sendJson(res, 404, { ok: false, error: 'Member profile not found.' });
    if (existing.firebase_uid && existing.firebase_uid !== firebaseUid) {
      return sendJson(res, 409, { ok: false, error: 'This member profile is already linked to another Firebase account.' });
    }

    const { error: updateError } = await auth.supabase
      .from('profiles')
      .update({ firebase_uid: firebaseUid, updated_at: new Date().toISOString() })
      .eq('id', auth.user.id);
    if (updateError) throw updateError;

    return sendJson(res, 200, { ok: true, linked: true });
  } catch (error) {
    console.error('LIORA Firebase link failed:', error);
    return sendJson(res, 500, { ok: false, error: 'Could not link Firebase registration.' });
  }
}
