import { requireSupabaseUser, setCors, sendJson } from '../_lib/clients.js';

export default async function handler(req, res) {
  setCors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'Method not allowed.' });

  try {
    const auth = await requireSupabaseUser(req);
    if (auth.error) return sendJson(res, auth.status, { ok: false, error: auth.error });

    const { data: profile, error: profileError } = await auth.supabase
      .from('profiles')
      .select('id, firebase_uid, email, first_name, last_name, phone, country, package_name, account_status, role, avatar_url, created_at, updated_at')
      .eq('id', auth.user.id)
      .maybeSingle();
    if (profileError) throw profileError;
    if (!profile) return sendJson(res, 404, { ok: false, error: 'Member profile not found.' });

    const { data: wallet, error: walletError } = await auth.supabase
      .from('wallets')
      .select('activity_balance, work_balance, currency_code')
      .eq('user_id', auth.user.id)
      .maybeSingle();
    if (walletError) throw walletError;

    return sendJson(res, 200, { ok: true, profile, wallet: wallet || null });
  } catch (error) {
    console.error('LIORA profile read failed:', error);
    return sendJson(res, 500, { ok: false, error: 'Could not load member profile.' });
  }
}
