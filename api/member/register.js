import { getFirebaseAdminAuth, getSupabaseAdmin, setCors, sendJson } from '../_lib/clients.js';

export default async function handler(req, res) {
  setCors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'Method not allowed.' });

  try {
    const { email, password, fullName, phone, country, packageName, firebaseIdToken, referralCode } = req.body || {};
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanName = String(fullName || '').trim();

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return sendJson(res, 400, { ok: false, error: 'Enter a valid email address.' });
    }
    if (typeof password !== 'string' || password.length < 8) {
      return sendJson(res, 400, { ok: false, error: 'Password must contain at least 8 characters.' });
    }
    if (!cleanName || !country || typeof firebaseIdToken !== 'string' || !firebaseIdToken) {
      return sendJson(res, 400, { ok: false, error: 'Required registration details are missing.' });
    }

    const firebaseIdentity = await getFirebaseAdminAuth().verifyIdToken(firebaseIdToken);
    if (!firebaseIdentity?.uid) return sendJson(res, 401, { ok: false, error: 'Firebase identity could not be verified.' });

    const supabase = getSupabaseAdmin();
    const nameParts = cleanName.split(/\\s+/);
    const firstName = nameParts.shift() || '';
    const lastName = nameParts.join(' ');

    const { data, error } = await supabase.auth.admin.createUser({
      email: cleanEmail,
      password,
      email_confirm: true,
      user_metadata: {
        first_name: firstName, last_name: lastName, full_name: cleanName,
        phone: String(phone || ''), country: String(country),
        package_name: String(packageName || ''),
        referral_code: String(referralCode || '').trim().toUpperCase() || null
      }
    });

    if (error) {
      const exists = /already|registered|exists/i.test(error.message || '');
      return sendJson(res, exists ? 409 : 400, {
        ok: false, code: exists ? 'email_exists' : 'registration_failed',
        error: exists ? 'This email address is already registered.' : 'Could not create the member account.'
      });
    }

    const userId = data.user.id;
    const { error: profileError } = await supabase.from('profiles').update({
      firebase_uid: firebaseIdentity.uid, email: cleanEmail,
      first_name: firstName, last_name: lastName, phone: String(phone || ''),
      country: String(country), package_name: String(packageName || ''),
        referral_code: String(referralCode || '').trim().toUpperCase() || null,
      updated_at: new Date().toISOString()
    }).eq('id', userId);

    if (profileError) {
      console.error('LIORA profile link failed:', profileError);
      return sendJson(res, 500, {
        ok: false,
        error: 'Account creation started but profile linking failed. Contact support before registering again.'
      });
    }

    return sendJson(res, 201, { ok: true, userId, firebaseLinked: true });
  } catch (error) {
    console.error('LIORA member registration failed:', error);
    return sendJson(res, 500, { ok: false, error: 'Registration could not be completed. Please try again.' });
  }
}
