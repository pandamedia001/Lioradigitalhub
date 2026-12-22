import { createClient } from '@supabase/supabase-js';
import { getSupabaseAdmin, setCors, sendJson } from '../_lib/clients.js';

const fail = (res, status, error) => sendJson(res, status, { ok: false, error });
const clean = v => String(v ?? '').trim();
const validAmount = n => Number.isFinite(Number(n)) && Number(n) > 0;

export default async function handler(req, res) {
  setCors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return fail(res, 405, 'Method not allowed.');
  try {
    const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (!token || token === req.headers.authorization) return fail(res, 401, 'Sign in is required.');
    const db = getSupabaseAdmin();
    const { data: authData, error: authError } = await db.auth.getUser(token);
    if (authError || !authData?.user) return fail(res, 401, 'Your session is invalid. Please sign in again.');
    const user = authData.user;
    const memberDb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_cuCXMUkcaZPLw-v9OSNYOw_dFBG_NlX', {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${token}` } }
    });
    const { data: profile, error: pErr } = await db.from('profiles').select('*').eq('id', user.id).single();
    if (pErr || !profile) return fail(res, 404, 'Member profile not found.');
    const action = clean(req.body?.action);
    const approved = String(profile.account_status).toLowerCase() === 'approved';

    if (action === 'referral_stats') {
      const { data: referrals, error } = await db.from('referrals')
        .select('status').eq('referrer_id', user.id);
      if (error) throw error;
      const total = (referrals || []).length;
      const active = (referrals || []).filter(x => x.status === 'active').length;
      return sendJson(res, 200, { ok: true, total, active, earnings: 0 });
    }

    if (action === 'update_profile') {
      const update = {};
      for (const k of ['first_name','last_name','phone','country','avatar_url']) if (req.body[k] !== undefined) update[k] = clean(req.body[k]);
      update.updated_at = new Date().toISOString();
      const { error } = await db.from('profiles').update(update).eq('id', user.id);
      if (error) throw error;
      return sendJson(res, 200, { ok: true });
    }

    if (action === 'save_payment_method') {
      const provider = clean(req.body.provider_name), accountName = clean(req.body.account_name), identifier = clean(req.body.account_identifier);
      if (!provider || !accountName || !identifier) return fail(res, 400, 'Complete the payment provider, account name and account details.');
      const { error } = await db.from('payment_methods').insert({
        user_id: user.id, country: clean(req.body.country) || profile.country || '',
        method_type: provider.toLowerCase(), provider_name: provider,
        account_name: accountName, account_identifier: identifier, is_default: true
      });
      if (error) throw error;
      return sendJson(res, 200, { ok: true });
    }

    if (action === 'submit_delivery') {
      const { data: reward, error: rewardError } = await db.from('member_rewards')
        .select('id').eq('user_id', user.id).eq('reward_type', 'signup_power_bank').maybeSingle();
      if (rewardError) throw rewardError;
      if (!reward) return fail(res, 409, 'Your sign-up power-bank reward is not available.');
      const values = ['recipient_name','country','phone','state_region_city','doorstep_address'];
      for (const key of values) if (!clean(req.body[key])) return fail(res, 400, 'Please complete all required delivery details.');
      const { error } = await db.from('reward_deliveries').insert({
        reward_id: reward.id, user_id: user.id,
        recipient_name: clean(req.body.recipient_name), country: clean(req.body.country),
        phone: clean(req.body.phone), state_region_city: clean(req.body.state_region_city),
        doorstep_address: clean(req.body.doorstep_address),
        delivery_instructions: clean(req.body.delivery_instructions) || null,
        status: 'details_submitted'
      });
      if (error?.code === '23505') return fail(res, 409, 'Your delivery details have already been submitted.');
      if (error) throw error;
      await db.from('member_rewards').update({ status: 'delivery_details_submitted', updated_at: new Date().toISOString() }).eq('id', reward.id);
      return sendJson(res, 200, { ok: true });
    }

    if (action === 'claim_dividend') {
      if (approved) return fail(res, 403, 'The weekly dividend is available only while your account is pending activation.');
      // Pending accounts may claim the recurring dividend; it is distinct from the one-time welcome credit.
      const { data, error } = await memberDb.rpc('liora_claim_weekly_dividend', { p_user_id: user.id });
      if (error) throw error;
      if (!data?.ok) return fail(res, 409, data?.error || 'Your dividend is not available yet.');
      return sendJson(res, 200, { ok: true, amount: data.amount });
    }

    if (action === 'trade_start') {
      if (!approved) return fail(res, 403, 'Activate your account before starting earning tasks.');
      const lot = Number(req.body.lot_size);
      const rewardByLot = new Map([[0.01,100],[0.05,100],[0.1,1000],[1,10000],[10,100000]]);
      if (!rewardByLot.has(lot)) return fail(res, 400, 'Choose one of the available lot sizes.');
      const { data: wallet, error: wErr } = await db.from('wallets').select('work_balance').eq('user_id', user.id).single();
      if (wErr) throw wErr;
      const balance = Number(wallet.work_balance || 0);
      if (lot === 10 && balance < 100000) return fail(res, 409, 'A 10-lot session requires at least ₦100,000 Work Balance.');
      if (lot === 1 && balance < 25000) return fail(res, 409, 'A 1-lot session requires at least ₦25,000 Work Balance.');
      await db.from('trade_sessions').update({ status: 'expired' })
        .eq('user_id', user.id).eq('status', 'running').lt('completes_at', new Date().toISOString());
      const { data: activeSession, error: activeError } = await db.from('trade_sessions')
        .select('id').eq('user_id', user.id).eq('status', 'running').limit(1).maybeSingle();
      if (activeError) throw activeError;
      if (activeSession) return fail(res, 409, 'Finish your current 30-second trade session before starting another.');
      const { data: row, error } = await db.from('trade_sessions').insert({
        user_id: user.id, lot_size: lot, reward_amount: rewardByLot.get(lot),
        status: 'running', started_at: new Date().toISOString(),
        completes_at: new Date(Date.now() + 30000).toISOString()
      }).select('id,completes_at').single();
      if (error?.code === '23505') return fail(res, 409, 'A trade session is already running. Finish it before starting another.');
      if (error) throw error;
      return sendJson(res, 200, { ok: true, session_id: row.id, completes_at: row.completes_at });
    }

    if (action === 'trade_complete') {
      if (!approved) return fail(res, 403, 'Activate your account before earning rewards.');
      const id = clean(req.body.session_id);
      const { data, error } = await memberDb.rpc('liora_complete_trade_session', { p_user_id: user.id, p_session_id: id });
      if (error) throw error;
      if (!data?.ok) return fail(res, 409, data?.error || 'Trade session cannot be completed.');
      return sendJson(res, 200, { ok: true, reward: data.reward });
    }

    if (action === 'submit_recommendation') {
      if (!approved) return fail(res, 403, 'Activate your account before submitting earning tasks.');
      const kind = clean(req.body.kind);
      if (!['brand','movie'].includes(kind)) return fail(res, 400, 'Invalid recommendation type.');
      if (!clean(req.body.title) || !clean(req.body.body)) return fail(res, 400, 'A title and recommendation are required.');
      if (kind === 'movie') {
        const { data, error } = await memberDb.rpc('liora_submit_movie_recommendation', {
          p_user_id: user.id, p_title: clean(req.body.title), p_body: clean(req.body.body)
        });
        if (error) throw error;
        if (!data?.ok) return fail(res, 409, data?.error || 'Movie recommendation could not be submitted.');
        return sendJson(res, 200, { ok: true, reward: 5000, message: 'Movie recommendation submitted. ₦5,000 credited to Activity Balance.' });
      }
      const { error } = await db.from('member_submissions').insert({
        user_id: user.id, submission_type: kind, brand: clean(req.body.brand) || null,
        title: clean(req.body.title), body: clean(req.body.body), status: 'pending_review'
      });
      if (error) throw error;
      return sendJson(res, 200, { ok: true, message: 'Brand recommendation submitted for review.' });
    }

    if (action === 'start_content_task') {
      if (!approved) return fail(res, 403, 'Activate your account before completing earning tasks.');
      const taskId = clean(req.body?.task_id);
      const { data: task, error: taskError } = await db.from('content_tasks')
        .select('id,task_type,minimum_watch_seconds,is_published,starts_at,ends_at')
        .eq('id', taskId).eq('is_published', true).maybeSingle();
      if (taskError) throw taskError;
      if (!task || (task.starts_at && new Date(task.starts_at) > new Date()) || (task.ends_at && new Date(task.ends_at) <= new Date()))
        return fail(res, 404, 'This task is no longer available.');
      const { data: view, error } = await db.from('task_view_sessions').insert({
        user_id: user.id, task_id: taskId, started_at: new Date().toISOString(),
        required_seconds: Number(task.minimum_watch_seconds || 15)
      }).select('id,started_at,required_seconds').single();
      if (error) throw error;
      return sendJson(res, 200, { ok: true, view_session_id: view.id, required_seconds: view.required_seconds });
    }

    if (action === 'complete_content_task') {
      if (!approved) return fail(res, 403, 'Activate your account before completing earning tasks.');
      const taskId = clean(req.body.task_id);
      const { data, error } = await memberDb.rpc('liora_submit_content_task', { p_user_id: user.id, p_task_id: taskId, p_view_session_id: clean(req.body.view_session_id) || null });
      if (error) throw error;
      if (!data?.ok) return fail(res, 409, data?.error || 'Task could not be submitted.');
      return sendJson(res, 200, { ok: true, message: data.message || 'Submitted for review.' });
    }

    if (action === 'request_withdrawal') {
      const amount = Number(req.body.amount);
      if (!validAmount(amount)) return fail(res, 400, 'Enter a valid withdrawal amount.');
      const { data: setting } = await db.from('platform_settings').select('setting_value').eq('setting_key','withdrawals_open').maybeSingle();
      if (setting?.setting_value === false) return fail(res, 403, 'Withdrawals are temporarily closed.');
      const { data: minimumSetting } = await db.from('platform_settings').select('setting_value').eq('setting_key','withdrawal_minimum_ngn').maybeSingle();
      let minimumNgn = Number(minimumSetting?.setting_value);
      if (!Number.isFinite(minimumNgn) || minimumNgn <= 0) {
        try {
          const fx = await fetch('https://open.er-api.com/v6/latest/USD', { signal: AbortSignal.timeout(6000) });
          const rates = await fx.json();
          if (!fx.ok || rates.result !== 'success' || !Number(rates.rates?.NGN)) throw new Error('FX rate unavailable');
          minimumNgn = 100 * Number(rates.rates.NGN);
        } catch (_) {
          return fail(res, 503, 'The live USD/NGN rate is temporarily unavailable. Please try again shortly.');
        }
      }
      if (amount < minimumNgn) return fail(res, 400, `The minimum withdrawal is currently about ₦${Math.ceil(minimumNgn).toLocaleString('en-NG')} (USD $100 equivalent).`);
      const { data: row, error } = await db.from('withdrawals').insert({
        user_id: user.id, amount, currency_code: 'NGN',
        payment_method_id: null,
        payment_details_snapshot: {
          method: clean(req.body.payment_method),
          account_name: clean(req.body.account_name),
          account_details: clean(req.body.account_details)
        },
        status: 'pending',
        admin_note: approved ? null : 'Member account is pending activation. Do not approve payout until activation is complete.'
      }).select('id').single();
      if (error) throw error;
      return sendJson(res, 200, { ok: true, withdrawal_id: row.id, status: 'pending' });
    }

    return fail(res, 400, 'Unknown dashboard action.');
  } catch (error) {
    console.error('LIORA dashboard action failed:', error);
    return fail(res, 500, 'The request could not be completed. Please try again.');
  }
}
