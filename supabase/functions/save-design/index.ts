// Supabase Edge Function: save-design
// POST { client_id, site_id, monthly_kwh, panel_id, battery_id, inverter_id?, assumptions?, bom_edits?, bom_extra? }
// Re-runs the solar engine on the server from the site's surfaces and the catalog, then stores
// Good / Better / Best with their strings, safety checks and purchasing lists in one transaction
// (public.save_design_bundle). The browser cannot write designs or checks itself, so a red check
// can only be cleared by fixing the design or by an engineer override.
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.

import { createClient } from '@supabase/supabase-js';
import { designBundle, parseRequest, type DbRows } from './logic.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405);
  const auth = req.headers.get('Authorization');
  if (!auth) return json({ error: 'Sign in first' }, 401);

  const url = Deno.env.get('SUPABASE_URL')!;
  const db = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } });
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

  const { data: userData, error: userErr } = await db.auth.getUser();
  if (userErr || !userData.user) return json({ error: 'Sign in first' }, 401);
  const userId = userData.user.id;

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return json({ error: 'Body must be JSON' }, 400);
  }
  const r = parseRequest(raw);
  if (typeof r === 'string') return json({ error: r }, 400);

  // Caller's company and role (a user can always read their own profile).
  const { data: profile } = await db.from('profiles').select('company_id, role').eq('user_id', userId).maybeSingle();
  if (!profile) return json({ error: 'No company profile for this user' }, 403);
  if (!['owner', 'engineer', 'sales'].includes(profile.role)) return json({ error: 'Your role cannot save designs' }, 403);

  // Read with the caller's JWT, so RLS limits rows to their company and the shared catalog.
  const [client, company, surfaces, items, prices, compatibility] = await Promise.all([
    db.from('clients').select('supply_phase, region').eq('id', r.clientId).maybeSingle(),
    db.from('companies').select('region').eq('id', profile.company_id).maybeSingle(),
    db.from('surfaces').select('id, name, type, direction, orientation_factor, max_panels, panels_per_row').eq('site_id', r.siteId),
    db.from('catalog_items').select('id, company_id, type, brand, model, engine_key, specs, avoid'),
    loadPrices(db, r.clientId),
    db.from('compatibility').select('inverter_id, battery_id'),
  ]);
  const loadErr = client.error ?? company.error ?? surfaces.error ?? items.error ?? prices.error ?? compatibility.error;
  if (loadErr) return json({ error: loadErr.message }, 500);
  if (!client.data) return json({ error: 'Client not found' }, 404);

  const rows: DbRows = {
    client: client.data,
    // Supplier regions (migration 62): the job's region is the client's, else the installer company's.
    jobRegion: client.data.region ?? company.data?.region ?? null,
    surfaces: surfaces.data ?? [],
    items: items.data ?? [],
    prices: (prices.data ?? []) as DbRows['prices'],
    compatibility: compatibility.data ?? [],
  };
  const bundle = designBundle(r, rows);
  if (typeof bundle === 'string') return json({ error: bundle }, 422);

  // Service role: the only writer of designs and checks. Company comes from the caller's profile, not the request.
  const { data: ids, error: saveErr } = await admin.rpc('save_design_bundle', {
    p_company_id: profile.company_id,
    p_user_id: userId,
    p: bundle,
  });
  if (saveErr) return json({ error: saveErr.message }, 400);

  return json({
    design_ids: ids,
    engine_version: bundle.engine_version,
    options: bundle.designs.map((d) => ({ option_label: d.option_label, checks: d.checks })),
  });
});

const PRICE_COLUMNS =
  'catalog_item_id, price_php, price_date, valid_until, supplier_name, company_id, description, min_qty, supplier_island, supplier_regions, supplier_nationwide';

/**
 * Prices for this client (migration 77, 8 Dec 2026). Without a plan, the shared supplier prices come only
 * through client_prices(), once the client's purchasing list is open (1 quote). Before that the design is
 * saved with the company's own typed-in prices only, so the stored purchasing list carries no shared price.
 * With a plan latest_prices already holds everything. Before migration 77 the RPC is missing: latest_prices.
 */
async function loadPrices(db: ReturnType<typeof createClient>, clientId: string) {
  const viaClient = await db.rpc('client_prices', { p_client: clientId });
  if (!viaClient.error) return viaClient;
  return await db.from('latest_prices').select(PRICE_COLUMNS);
}
