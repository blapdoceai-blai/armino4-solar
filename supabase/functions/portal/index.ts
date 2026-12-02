// Supabase Edge Function: portal
// The client portal link (migration 30). One function, POST { action, token, ... }. No sign-in: the
// token in the link is the key, and the link must be switched on by the installer.
//
//   view   { token }                                         → system, warranties, maintenance, tickets, proposals
//   report { token, category, title, description?, name, contact?, urgent? } → opens a service ticket
//   photo  { token, ticket_id, image (data URL), caption? }  → adds a photo to one of this client's open tickets
//
// Staff make, pause and replace the link on the After-sales tab (RLS, no function needed).
// Deploy with Verify JWT OFF.

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { isOpenStatus, LIMITS, manilaDate, parsePhoto, parseReport, photoPath, publicSummary, publicTicket, publicWarranty, TOKEN } from './logic.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const BUCKET = 'install-photos';
const NOT_FOUND = 'This link is not valid. Please ask your installer for a new one.';

interface Portal {
  id: string;
  company_id: string;
  client_id: string;
  enabled: boolean;
  allow_tickets: boolean;
  summary: unknown;
  monitoring_app: string | null;
  monitoring_url: string | null;
  support_contact: string | null;
  welcome_note: string | null;
  first_viewed_at: string | null;
  view_count: number;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405);
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Body must be JSON' }, 400);
  }
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const action = String(body.action ?? '');
  try {
    const token = String(body.token ?? '');
    if (!TOKEN.test(token)) return json({ error: NOT_FOUND }, 404);
    const { data, error } = await admin
      .from('client_portals')
      .select('id, company_id, client_id, enabled, allow_tickets, summary, monitoring_app, monitoring_url, support_contact, welcome_note, first_viewed_at, view_count')
      .eq('token', token)
      .maybeSingle();
    if (error) {
      if (/client_portals/.test(error.message) && /does not exist|schema cache/.test(error.message)) return json({ error: 'The client portal is not set up yet (migration 30).' }, 503);
      return json({ error: error.message }, 500);
    }
    if (!data) return json({ error: NOT_FOUND }, 404);
    const p = data as Portal;
    if (!p.enabled) return json({ error: 'Your installer has paused this link. Please contact them.' }, 403);
    if (action === 'view') return json(await view(admin, p));
    if (action === 'report') return await report(admin, p, body);
    if (action === 'photo') return await photo(admin, p, body);
    return json({ error: `Unknown action ${action}` }, 400);
  } catch (e) {
    console.error('portal', action, e);
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});

async function view(admin: SupabaseClient, p: Portal) {
  const now = new Date().toISOString();
  await admin
    .from('client_portals')
    .update({ first_viewed_at: p.first_viewed_at ?? now, last_viewed_at: now, view_count: p.view_count + 1 })
    .eq('id', p.id);

  const [co, cl, w, t, v, k, ph, job, pr] = await Promise.all([
    admin.from('companies').select('name, brand_name, address, contact, tin, logo_path').eq('id', p.company_id).single(),
    admin.from('clients').select('name, address').eq('id', p.client_id).single(),
    admin.from('aftersales_warranties').select('code, label, product, serials, start_on, product_years, performance_years, registered_on').eq('client_id', p.client_id),
    admin.from('aftersales_tasks').select('code, every_months, enabled').eq('client_id', p.client_id),
    admin.from('aftersales_visits').select('task_code, done_on').eq('client_id', p.client_id).order('done_on', { ascending: false }).limit(200),
    admin
      .from('service_tickets')
      .select('id, title, category, priority, status, description, reported_on, visit_on, resolution, resolved_on, source')
      .eq('client_id', p.client_id)
      .order('reported_on', { ascending: false })
      .limit(100),
    admin.from('service_photos').select('ticket_id, path, caption, from_client, created_at').eq('client_id', p.client_id).order('created_at').limit(300),
    admin.from('install_jobs').select('option_label, commissioned_on').eq('client_id', p.client_id).maybeSingle(),
    admin.from('proposals').select('token, status, content, accepted_option, created_at').eq('client_id', p.client_id).neq('status', 'withdrawn').order('created_at', { ascending: false }).limit(10),
  ]);
  const err = co.error ?? cl.error ?? w.error ?? t.error ?? v.error ?? k.error ?? ph.error;
  if (err) throw new Error(err.message);

  const photos = ph.data ?? [];
  const signed = photos.length ? await admin.storage.from(BUCKET).createSignedUrls(photos.map((x) => x.path), 3600) : { data: [] };
  const urlOf = new Map((signed.data ?? []).map((s) => [s.path, s.signedUrl]));

  return {
    today: manilaDate(),
    company: { name: co.data!.brand_name || co.data!.name, address: co.data!.address ?? null, contact: co.data!.contact ?? null, logoPath: co.data!.logo_path ?? null },
    client: { name: cl.data!.name, address: cl.data!.address ?? null },
    supportContact: p.support_contact,
    welcomeNote: p.welcome_note,
    monitoring: p.monitoring_url ? { app: p.monitoring_app, url: p.monitoring_url } : null,
    allowTickets: p.allow_tickets,
    summary: publicSummary(p.summary),
    // The installation tracker may not be set up; then nothing is commissioned yet.
    commissionedOn: job.error ? null : (job.data?.commissioned_on ?? null),
    installedOption: job.error ? null : (job.data?.option_label ?? null),
    warranties: (w.data ?? []).map(publicWarranty),
    tasks: (t.data ?? []).map((x) => ({ code: x.code, everyMonths: x.every_months, enabled: x.enabled, notes: null })),
    visits: (v.data ?? []).map((x, i) => ({ id: String(i), taskCode: x.task_code, doneOn: x.done_on, doneBy: null, notes: null })),
    tickets: (k.data ?? []).map(publicTicket),
    photos: photos
      .map((x) => ({ ticketId: x.ticket_id, url: urlOf.get(x.path) ?? null, caption: x.caption, fromClient: x.from_client }))
      .filter((x) => x.url),
    proposals: pr.error
      ? []
      : (pr.data ?? []).map((x) => ({
          path: `/p/${x.token}`,
          status: x.status,
          quoteNo: (x.content as { quoteNo?: string } | null)?.quoteNo ?? null,
          acceptedOption: x.accepted_option,
          createdAt: x.created_at,
        })),
  };
}

async function report(admin: SupabaseClient, p: Portal, body: Record<string, unknown>) {
  if (!p.allow_tickets) return json({ error: 'Please call or message your installer to report a problem.' }, 403);
  const r = parseReport(body);
  if (typeof r === 'string') return json({ error: r }, 400);
  const since = new Date(Date.now() - 24 * 3600_000).toISOString();
  const [recent, open] = await Promise.all([
    admin.from('service_tickets').select('id', { count: 'exact', head: true }).eq('client_id', p.client_id).eq('source', 'portal').gte('created_at', since),
    admin.from('service_tickets').select('id', { count: 'exact', head: true }).eq('client_id', p.client_id).eq('source', 'portal').not('status', 'in', '(resolved,closed)'),
  ]);
  if ((recent.count ?? 0) >= LIMITS.ticketsPerDay) return json({ error: 'You have sent several reports today. Your installer will contact you; for an emergency please call them.' }, 429);
  if ((open.count ?? 0) >= LIMITS.openPortalTickets) return json({ error: 'You already have many open reports. Please add to an open one or call your installer.' }, 429);
  const { data, error } = await admin
    .from('service_tickets')
    .insert({
      company_id: p.company_id,
      client_id: p.client_id,
      title: r.title,
      category: r.category,
      priority: r.urgent ? 'urgent' : 'normal',
      status: 'open',
      description: r.description,
      reported_on: manilaDate(),
      reported_by: r.name,
      reporter_contact: r.contact,
      source: 'portal',
      created_by: null,
      updated_by: null,
    })
    .select('id, title, category, priority, status, description, reported_on, visit_on, resolution, resolved_on, source')
    .single();
  if (error) return json({ error: error.message }, 400);
  return json({ ticket: publicTicket(data) });
}

async function photo(admin: SupabaseClient, p: Portal, body: Record<string, unknown>) {
  if (!p.allow_tickets) return json({ error: 'Please send photos to your installer directly.' }, 403);
  const r = parsePhoto(body);
  if (typeof r === 'string') return json({ error: r }, 400);
  const { data: t } = await admin.from('service_tickets').select('id, status').eq('id', r.ticketId).eq('client_id', p.client_id).maybeSingle();
  if (!t) return json({ error: 'That report was not found' }, 404);
  if (!isOpenStatus(t.status)) return json({ error: 'That report is already resolved. Report a new problem instead.' }, 409);
  const { count } = await admin.from('service_photos').select('id', { count: 'exact', head: true }).eq('ticket_id', t.id).eq('from_client', true);
  if ((count ?? 0) >= LIMITS.photosPerTicket) return json({ error: `You can add up to ${LIMITS.photosPerTicket} photos to one report.` }, 429);
  const path = photoPath(p.company_id, p.client_id, t.id, crypto.randomUUID(), r.ext);
  const up = await admin.storage.from(BUCKET).upload(path, r.bytes, { contentType: r.mime, upsert: false });
  if (up.error) return json({ error: `Could not store the photo: ${up.error.message}` }, 500);
  const ins = await admin.from('service_photos').insert({
    company_id: p.company_id,
    client_id: p.client_id,
    ticket_id: t.id,
    path,
    name: `client-photo.${r.ext}`,
    caption: r.caption,
    mime: r.mime,
    size_bytes: r.bytes.length,
    from_client: true,
    uploaded_by: null,
  });
  if (ins.error) {
    await admin.storage.from(BUCKET).remove([path]);
    return json({ error: ins.error.message }, 400);
  }
  return json({ ok: true });
}
