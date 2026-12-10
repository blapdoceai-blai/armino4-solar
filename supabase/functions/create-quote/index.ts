// Supabase Edge Function: create-quote
// POST { design_id, markup_pct, labor_php, labor_rates?: { per_kwp_php, fixed_php, pct_of_equipment? }, permit_rates?: { fixed_php, pct_of_equipment? }, permits_php, contingency_pct, validity_days, warranties?, notes?, financing?, pricing? }  (pricing: engine PricingTerms, doc 07 turnkey build-up; when set it prices the quote)
// Prices the saved design from its stored purchasing list (never from numbers sent by the browser),
// renders the detailed PDF (quote-pdfs/<company_id>/<quote_id>.pdf, for the office and permits) and the
// client copy with the total only (<quote_id>-client.pdf, 6 Dec 2026), and records the quote
// with a snapshot of the prices used. Each issued quote is counted against the company's plan,
// free trial or prepaid quotes (claim_quote, migration 31); DRAFT PDFs and re-issues to the same client are free.
// Since migration 77 a quote is counted when the client's purchasing list is opened, so a quote needs that first.
// A design with an un-overridden red check gets a DRAFT PDF;
// the database refuses to mark such a quote as sent.
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.

import { createClient } from '@supabase/supabase-js';
import { clientPdfPath, engine, imageKind, manilaToday, parseRequest, quoteInput, quoteNumber, pricingColumns, type QuoteRows } from './logic.ts';
import { renderQuotePdf } from './render.ts';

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
  const r = parseRequest(raw, manilaToday());
  if (typeof r === 'string') return json({ error: r }, 400);

  const { data: profile } = await db.from('profiles').select('company_id, role').eq('user_id', userId).maybeSingle();
  if (!profile) return json({ error: 'No company profile for this user' }, 403);
  if (!['owner', 'engineer', 'sales'].includes(profile.role)) return json({ error: 'Your role cannot make quotes' }, 403);

  // Everything is read with the caller's JWT, so RLS keeps it inside their company.
  const { data: sel, error: selErr } = await db.from('designs').select('id, client_id, site_id').eq('id', r.designId).maybeSingle();
  if (selErr) return json({ error: selErr.message }, 500);
  if (!sel) return json({ error: 'Design not found. Save the design again.' }, 404);

  // Migration 77 (8 Dec 2026): any quote, DRAFT included, needs this client's purchasing list opened first
  // (opening counts the quote; issuing it afterwards is a free re-issue). Before migration 77 the check is skipped.
  const listOpen = await admin.rpc('price_list_live', { p_company: profile.company_id, p_client: sel.client_id });
  if (!listOpen.error && listOpen.data !== true) {
    return json({ error: 'Open the purchasing list for this client first. It uses 1 quote, and the quote for this client is then free.', locked: true }, 402);
  }

  const designCols = 'id, option_label, assumptions, results, inverter_id, battery_id, battery_count';
  let siblings = db.from('designs').select(designCols).eq('client_id', sel.client_id).neq('status', 'archived');
  siblings = sel.site_id ? siblings.eq('site_id', sel.site_id) : siblings.is('site_id', null);
  const [selected, others, company, client] = await Promise.all([
    db.from('designs').select(designCols).eq('id', sel.id).single(),
    siblings.order('created_at', { ascending: false }),
    db.from('companies').select('name, brand_name, address, contact, tin, logo_path').eq('id', profile.company_id).single(),
    db.from('clients').select('name, address, contact').eq('id', sel.client_id).single(),
  ]);
  const err1 = selected.error ?? others.error ?? company.error ?? client.error;
  if (err1) return json({ error: err1.message }, 500);
  const designs = [selected.data, ...(others.data ?? []).filter((d) => d.id !== sel.id)];
  const ids = designs.map((d) => d.id);

  const [arrays, lines, checks, people] = await Promise.all([
    db.from('design_arrays').select('design_id, panel_id, count').in('design_id', ids),
    db.from('bom_lines').select('description, section, qty, unit_price, price_date, sort_order, boms!inner(design_id), suppliers(name)').in('boms.design_id', ids),
    db.from('design_checks').select('design_id, check_code, status, message, overridden_by, override_reason, overridden_at').in('design_id', ids),
    db.from('profiles').select('user_id, full_name, prc_license'),
  ]);
  const err2 = arrays.error ?? lines.error ?? checks.error ?? people.error;
  if (err2) return json({ error: err2.message }, 500);
  const itemIds = [...new Set([...designs.flatMap((d) => [d.inverter_id, d.battery_id]), ...(arrays.data ?? []).map((a) => a.panel_id)].filter(Boolean))];
  const items = await db.from('catalog_items').select('id, brand, model, specs').in('id', itemIds);
  if (items.error) return json({ error: items.error.message }, 500);

  const { logo_path: logoPath, ...companyRow } = company.data;
  const rows: QuoteRows = {
    company: companyRow,
    client: client.data,
    designs,
    arrays: arrays.data ?? [],
    items: items.data ?? [],
    lines: (lines.data ?? []).map((l) => {
      const bom = l.boms as unknown as { design_id: string };
      const sup = l.suppliers as unknown as { name: string } | null;
      return { ...l, design_id: bom.design_id, supplier_name: sup?.name ?? null };
    }),
    checks: checks.data ?? [],
    people: people.data ?? [],
  };

  // The quote charges net metering only when the design exports (Setup / Quote tab: net metering on),
  // so the price and the savings always tell the same story.
  if (r.terms.pricing && typeof r.terms.pricing === 'object')
    r.terms.pricing = { ...(r.terms.pricing as Record<string, unknown>), netMetering: selected.data?.assumptions?.exportMode === 'net-metering' };

  // Revision: this client's quotes so far + 1 (Rev 2 replaces the latest one). The columns come with
  // migration 49; before it, the PDF still says Rev N and the row is stored without them.
  const prevRes = await db
    .from('quotes')
    .select('id, quote_no, designs!inner(client_id)', { count: 'exact' })
    .eq('designs.client_id', sel.client_id)
    .order('created_at', { ascending: false })
    .limit(1);
  const prev = prevRes.data?.[0] as { id: string; quote_no: string | null } | undefined;
  const revision = { no: (prevRes.count ?? 0) + 1, replaces: prev?.quote_no ?? null };
  const hasRevisions = !(await db.from('quotes').select('revision').limit(1)).error;

  const quoteId = crypto.randomUUID();
  const quoteNo = quoteNumber(r.terms.issuedOn, quoteId);
  const input = quoteInput(sel.id, rows, r.terms, quoteNo);
  if (typeof input === 'string') return json({ error: input }, 422);
  let doc;
  try {
    doc = engine.buildQuoteDocument(input);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 422);
  }
  // Billing: refuse before the PDF is made when the company has no quotes left (re-issues are free; drafts are free, 1 a day on the free trial, migration 88).
  const claim = (dryRun: boolean) =>
    admin.rpc('claim_quote', { p_company: profile.company_id, p_client: sel.client_id, p_quote: quoteId, p_draft: doc.draft, p_dry_run: dryRun });
  const pre = await claim(true);
  if (pre.error) return json({ error: `Could not check your plan: ${pre.error.message}` }, 500);
  if (!pre.data?.allowed) return json({ error: pre.data?.reason ?? 'No quotes left', billing: pre.data }, 402);

  const logo = await loadLogo(admin, logoPath);
  const pdf = await renderQuotePdf({ ...doc, revision }, logo);
  // Client copy (6 Dec 2026): same quote, total only, every part of the work described without amounts.
  const clientPdf = await renderQuotePdf({ ...doc, revision }, logo, { totalOnly: true });

  const path = `${profile.company_id}/${quoteId}.pdf`;
  const clientPath = clientPdfPath(path);
  const up = await admin.storage.from('quote-pdfs').upload(path, pdf, { contentType: 'application/pdf', upsert: false });
  if (up.error) return json({ error: `Could not store the PDF: ${up.error.message}` }, 500);
  const upClient = await admin.storage.from('quote-pdfs').upload(clientPath, clientPdf, { contentType: 'application/pdf', upsert: false });
  if (upClient.error) {
    await admin.storage.from('quote-pdfs').remove([path]);
    return json({ error: `Could not store the client copy: ${upClient.error.message}` }, 500);
  }

  const ins = await admin.from('quotes').insert({
    id: quoteId,
    company_id: profile.company_id,
    design_id: sel.id,
    quote_no: quoteNo,
    markup_pct: r.terms.markupPct,
    labor_php: doc.totals.laborPhp, // the selected option's labour (standard rates follow its kWp)
    permits_php: doc.totals.permitsPhp, // the selected option's permits (standard rates follow its equipment cost)
    contingency_pct: r.terms.contingencyPct,
    total_php: doc.totals.totalPhp,
    price_snapshot: { ...doc.snapshot, quoteNo, draft: doc.draft },
    ...pricingColumns(doc), // doc 07 turnkey pricing (migration 47): client breakdown, milestones, maintenance plan
    issued_on: r.terms.issuedOn,
    valid_until: doc.validUntil,
    pdf_path: path,
    status: 'draft',
    created_by: userId,
    ...(hasRevisions ? { revision: revision.no, replaces_quote_id: prev?.id ?? null } : {}),
  });
  if (ins.error) {
    await admin.storage.from('quote-pdfs').remove([path, clientPath]);
    return json({ error: ins.error.message }, 400);
  }

  // Count it now that the quote exists. If another quote took the last one meanwhile, undo this one.
  const used = await claim(false);
  if (used.error || !used.data?.allowed) {
    await admin.from('quotes').delete().eq('id', quoteId);
    await admin.storage.from('quote-pdfs').remove([path, clientPath]);
    if (used.error) return json({ error: `Could not check your plan: ${used.error.message}` }, 500);
    return json({ error: used.data?.reason ?? 'No quotes left', billing: used.data }, 402);
  }

  // The browser opens the PDF with its own signed link (storage RLS lets staff read their company's folder).
  return json({
    quote_id: quoteId,
    quote_no: quoteNo,
    total_php: doc.totals.totalPhp,
    valid_until: doc.validUntil,
    draft: doc.draft,
    draft_reasons: doc.draftReasons,
    pdf_path: path,
    client_pdf_path: clientPath, // total only, for the client
    revision: revision.no,
    replaces: revision.replaces,
    billing: used.data, // { counted_as: draft | reissue | plan | trial | credit, trial_left, credits, plan, plan_until }
  });
});

/** The company logo (company-logos bucket, migration 32), or undefined: a missing logo never stops a quote. */
async function loadLogo(admin: ReturnType<typeof createClient>, path: string | null | undefined): Promise<Uint8Array | undefined> {
  if (!path) return undefined;
  try {
    const { data } = await admin.storage.from('company-logos').download(path);
    if (!data) return undefined;
    const bytes = new Uint8Array(await data.arrayBuffer());
    return imageKind(bytes) ? bytes : undefined;
  } catch {
    return undefined;
  }
}
