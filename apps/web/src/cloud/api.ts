/**
 * Supabase wiring for the screens. Reads go straight to the tables (RLS scopes them to the
 * user's company). Designs and checks are saved only through the save-design function, which
 * re-runs the engine on the server; the browser writes clients, sites, surfaces and overrides.
 */
import { DEFAULT_ASSUMPTIONS, DEFAULT_FINANCING_PLANS, OPTION_LABELS, type BomLine, type OptionLabel } from '@armino4/solar-engine';
import type { SupabaseClient } from '@supabase/supabase-js';
import { pricingFromRow, pricingToRow, ratesFromRow, ratesToRow, type CompanyRates } from '../quote-terms';
import type { PricingTerms } from '@armino4/solar-engine';
import { displayName, getCompany, logoUrl, type CompanyInfo } from './company';
import { equipment } from '../equipment';
import { referenceProject, type CloudLink, type Override, type ProjectState, type QuoteTermsInput, type SurfaceInput } from '../state';

export type Role = 'owner' | 'engineer' | 'sales' | 'crew' | 'client';

export interface Profile {
  userId: string;
  companyId: string;
  /** The name clients see (brand name, or the registered name). */
  companyName: string;
  company: CompanyInfo;
  /** Public link to the company logo, or null. */
  logoUrl: string | null;
  role: Role;
  fullName: string | null;
  prcLicense: string | null;
}

export interface ClientRow {
  id: string;
  name: string;
  address: string | null;
  supply_phase: 'single' | 'three';
  updated_at: string;
}

/** Data of a query that must return something (a list, or a single row). */
const must = <T>(r: { data: T; error: { message: string } | null }): NonNullable<T> => {
  if (r.error) throw new Error(r.error.message);
  if (r.data == null) throw new Error('Not found');
  return r.data as NonNullable<T>;
};
/** Data of a maybeSingle() query: the row or null. */
const maybe = <T>(r: { data: T; error: { message: string } | null }): T => {
  if (r.error) throw new Error(r.error.message);
  return r.data;
};

export async function getProfile(db: SupabaseClient): Promise<Profile | null> {
  const { data: u } = await db.auth.getUser();
  if (!u.user) return null;
  const p = maybe(await db.from('profiles').select('user_id, company_id, role, full_name, prc_license').eq('user_id', u.user.id).maybeSingle());
  if (!p) return null;
  const company = await getCompany(db, p.company_id);
  return {
    userId: p.user_id,
    companyId: p.company_id,
    companyName: displayName(company),
    company,
    logoUrl: logoUrl(db, company.logoPath),
    role: p.role,
    fullName: p.full_name,
    prcLicense: p.prc_license,
  };
}

/** Creates the company with this user as owner, then saves its region (owners may update their company). */
export async function startCompany(db: SupabaseClient, name: string, fullName: string, region = ''): Promise<void> {
  const id = maybe(await db.rpc('start_company', { p_name: name, p_full_name: fullName })) as string | null;
  // The company exists now; if the region save fails, AuthGate asks the owner for it again.
  if (id && region) await db.from('companies').update({ region }).eq('id', id);
}

export async function listClients(db: SupabaseClient): Promise<ClientRow[]> {
  return must(await db.from('clients').select('id, name, address, supply_phase, updated_at').order('updated_at', { ascending: false }));
}

export async function createClient(db: SupabaseClient, name: string, address: string): Promise<string> {
  const row = must(await db.from('clients').insert({ name, address: address || null }).select('id').single());
  return row.id as string;
}

/** Average of the last 12 bills on file (kWh, or ₱ ÷ the bill's rate). Null when there are none. */
async function billAverageKwh(db: SupabaseClient, clientId: string): Promise<number | null> {
  const bills = must(await db.from('bills').select('kwh, amount_php, rate').eq('client_id', clientId).order('period', { ascending: false }).limit(12));
  const kwh = bills
    .map((b) => (b.kwh != null ? Number(b.kwh) : b.amount_php != null && b.rate ? Number(b.amount_php) / Number(b.rate) : null))
    .filter((x): x is number => x != null && x > 0);
  return kwh.length ? Math.round((kwh.reduce((a, b) => a + b, 0) / kwh.length) * 10) / 10 : null;
}

/** Error text from a failed functions.invoke (the function's own { error } when it sent one). */
async function invokeError(error: { message: string }): Promise<string> {
  try {
    const body = await (error as { context?: Response }).context?.json();
    if (body?.error) return body.error as string;
  } catch {
    /* keep the generic message */
  }
  return error.message;
}

type SavedDesignRow = { id: string; option_label: string; assumptions: unknown; results: unknown; created_at: string };

/**
 * The client's saved designs, newest first, without archived ones. Read through client_designs (migration 66): crew
 * get results with every peso amount taken out; owner/engineer/sales get them as saved. Before migration 66 is on
 * the database the function is missing, and the old direct read is used.
 */
export async function savedDesigns(db: SupabaseClient, clientId: string, siteId: string): Promise<SavedDesignRow[]> {
  const viaRpc = await db
    .rpc('client_designs', { p_client_id: clientId })
    .select('id, option_label, assumptions, results, created_at')
    .eq('site_id', siteId)
    .neq('status', 'archived')
    .order('created_at', { ascending: false });
  if (!viaRpc.error) return (viaRpc.data ?? []) as SavedDesignRow[];
  if (!isMissingFunction(viaRpc.error)) throw new Error(viaRpc.error.message);
  return must(
    await db
      .from('designs')
      .select('id, option_label, assumptions, results, created_at')
      .eq('client_id', clientId)
      .eq('site_id', siteId)
      .neq('status', 'archived')
      .order('created_at', { ascending: false }),
  ) as SavedDesignRow[];
}

/** PostgREST "function not found" (PGRST202) or Postgres undefined_function (42883). */
export function isMissingFunction(e: { code?: string; message?: string } | null | undefined): boolean {
  return !!e && (e.code === 'PGRST202' || e.code === '42883' || /could not find the function/i.test(e.message ?? ''));
}

/** Opens a client: site, surfaces, the latest saved inputs and any engineer overrides. */
export async function openClient(db: SupabaseClient, clientId: string, opts: { crew?: boolean } = {}): Promise<ProjectState> {
  const client = must(await db.from('clients').select('id, company_id, name, supply_phase').eq('id', clientId).single());
  // Supplier regions (migration 62): the job's region, else the company's. Blank before the migration.
  const regionRow = await db.from('clients').select('region').eq('id', clientId).maybeSingle();
  const companyRow = await db.from('companies').select('region').eq('id', client.company_id).maybeSingle();
  const region = (regionRow.data?.region as string | null) ?? '';
  const companyRegion = (companyRow.data?.region as string | null) ?? '';
  let site = maybe(await db.from('sites').select('id').eq('client_id', clientId).order('created_at').limit(1).maybeSingle());
  if (!site) site = must(await db.from('sites').insert({ client_id: clientId, name: 'Main site' }).select('id').single());
  const surfaces = must(
    await db
      .from('surfaces')
      .select('id, name, type, direction, orientation_factor, max_panels, panels_per_row')
      .eq('site_id', site.id)
      .gt('max_panels', 0)
      .order('created_at')
      .order('name'),
  );
  const designs = await savedDesigns(db, clientId, site.id);
  const latest = new Map<string, (typeof designs)[number]>();
  // Saves from 6 to 27 Dec 2026 may still hold the removed Near-zero option: skip it.
  for (const d of designs) if (OPTION_LABELS.includes(d.option_label as OptionLabel) && !latest.has(d.option_label)) latest.set(d.option_label, d);
  const designIds = Object.fromEntries([...latest].map(([label, d]) => [label, d.id as string]));

  const overrides: Record<string, Override> = {};
  if (latest.size) {
    const rows = must(
      await db
        .from('design_checks')
        .select('design_id, check_code, overridden_by, override_reason, overridden_at')
        .in('design_id', Object.values(designIds))
        .not('overridden_by', 'is', null),
    );
    const people = must(await db.from('profiles').select('user_id, full_name, prc_license'));
    const nameOf = (id: string) => {
      const p = people.find((x) => x.user_id === id);
      return p ? [p.full_name, p.prc_license && `PRC ${p.prc_license}`].filter(Boolean).join(', ') || 'Engineer' : 'Engineer';
    };
    for (const r of rows) {
      const label = [...latest].find(([, d]) => d.id === r.design_id)?.[0];
      if (label) overrides[`${label}:${r.check_code}`] = { by: nameOf(r.overridden_by), reason: r.override_reason, at: r.overridden_at };
    }
  }

  const any = latest.get('Better') ?? latest.values().next().value;
  const inputs = (any?.results as { inputs?: Record<string, unknown> } | null)?.inputs;
  const ref = referenceProject();
  const str = (x: unknown) => (typeof x === 'string' && x ? x : undefined);
  const stored = { panel: str(inputs?.panel_id), battery: str(inputs?.battery_id) };
  const state: ProjectState = {
    ...ref,
    clientName: client.name,
    supplyPhase: client.supply_phase,
    region,
    companyRegion,
    monthlyKwh: typeof inputs?.monthly_kwh === 'number' ? inputs.monthly_kwh : (await billAverageKwh(db, clientId)) ?? 0,
    assumptions: { ...DEFAULT_ASSUMPTIONS, ...((any?.assumptions as object) ?? {}) },
    surfaces: surfaces.map(
      (s): SurfaceInput => ({
        id: s.id,
        name: s.name,
        type: s.type,
        direction: s.direction,
        orientationFactor: Number(s.orientation_factor),
        maxPanels: s.max_panels ?? 0,
        panelsPerRow: s.panels_per_row,
      }),
    ),
    // Only an explicit override (auto === false) pins a model. Designs saved before the pickers had a
    // "Recommended" choice (no auto flag) follow the recommendation.
    panelId: inputs?.panel_auto === false && stored.panel ? stored.panel : ref.panelId,
    batteryId: inputs?.battery_auto === false && stored.battery ? stored.battery : ref.batteryId,
    inverterId: typeof inputs?.inverter_id === 'string' ? inputs.inverter_id : undefined,
    optionPicks: storedPicks(inputs?.option_equipment),
    overrides,
    bomEdits: (inputs?.bom_edits as ProjectState['bomEdits']) ?? {},
    bomExtra: (inputs?.bom_extra as Record<string, BomLine[]>) ?? {},
    cloud: { clientId, siteId: site.id, designIds, savedInputs: '' },
  };
  if (opts.crew) {
    // Crew get no prices (Billy 2026-12-02), and the recommendation ranks by price among equals, so
    // show them exactly the equipment that was saved for each option instead of recomputing it.
    const saved = savedEquipment(inputs?.option_equipment);
    if (saved) state.optionPicks = saved;
    state.cloud!.savedInputs = inputsKey(state);
    return state;
  }
  if (latest.size) {
    // The recommendation can change after a save (new prices, new rules). Then the saved design uses
    // another model than the one shown: mark it unsaved so the quote waits for a save.
    const eq = equipment(state, await loadCompatibility(db).catch(() => []));
    const tiers = storedTiers(inputs?.option_equipment);
    const changes = tiers
      ? // Each option has its own equipment (2026-12-02): compare option by option.
        OPTION_LABELS.flatMap((label) => {
          const was = tiers[label];
          const now = eq.tiers[label];
          if (!was) return [];
          return [
            was.panel !== now.panel.id ? `${label} panel ${now.panel.model}` : '',
            was.battery !== now.battery.id ? `${label} battery ${now.battery.model}` : '',
          ].filter(Boolean);
        })
      : [
          stored.panel && eq.panel.id !== stored.panel ? `panel ${eq.panel.model}` : '',
          stored.battery && eq.battery.id !== stored.battery ? `battery ${eq.battery.model}` : '',
          // Saved before the tiers: Good and Better now get their own equipment.
          eq.tiers.Good.panel.id !== eq.panel.id || eq.tiers.Good.battery.id !== eq.battery.id ? 'Good (cheapest compatible) equipment' : '',
          eq.tiers.Better.panel.id !== eq.panel.id || eq.tiers.Better.battery.id !== eq.battery.id ? 'Better (2nd pick) equipment' : '',
        ].filter(Boolean);
    // Marks the client unsaved (the stored design uses other models than the ones shown).
    state.cloud!.savedInputs = inputsKey(state) + (changes.length ? ' | recommendation changed' : '');
    if (changes.length)
      state.cloud!.notice = `The app now recommends the ${changes.join(' and the ')} for this client, instead of what was saved. Check the design, then press Save to update it.`;
  }
  return state;
}

/** Everything the server design depends on; when this changes, the saved design is out of date. */
export function inputsKey(p: ProjectState): string {
  const surfaces = [...p.surfaces].sort((a, b) => a.id.localeCompare(b.id));
  const extra = Object.fromEntries(Object.entries(p.bomExtra).filter(([, lines]) => lines.length > 0).sort(([a], [b]) => a.localeCompare(b)));
  const edits = Object.fromEntries(Object.entries(p.bomEdits).sort(([a], [b]) => a.localeCompare(b)));
  const picks = Object.fromEntries(
    Object.entries(p.optionPicks ?? {})
      .filter(([, x]) => x && (x.panelId || x.batteryId || x.inverterId))
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([label, x]) => [label, [x!.panelId ?? null, x!.batteryId ?? null, x!.inverterId ?? null]]),
  );
  // The job region changes the prices (supplier regions, 2026-12-04); left out when blank so older saves stay saved.
  return JSON.stringify([p.clientName, p.supplyPhase, p.monthlyKwh, p.assumptions, surfaces, p.panelId, p.batteryId, edits, extra, p.inverterId ?? null, ...(Object.keys(picks).length ? [picks] : []), ...(p.region ? [{ region: p.region }] : [])]);
}

export interface SaveResult {
  designIds: Record<string, string>;
}

/** Saves client, surfaces and inputs, then has the server size and store Good/Better/Best. */
export async function saveProject(db: SupabaseClient, p: ProjectState): Promise<CloudLink> {
  const link = p.cloud;
  if (!link) throw new Error('Open or create a client first');
  maybe(await db.from('clients').update({ name: p.clientName, supply_phase: p.supplyPhase }).eq('id', link.clientId));
  if (p.region !== undefined) {
    const r = await db.from('clients').update({ region: p.region || null }).eq('id', link.clientId);
    if (r.error && !/region/.test(r.error.message)) throw new Error(r.error.message);
  }

  const existing = must(await db.from('surfaces').select('id').eq('site_id', link.siteId));
  const keep = new Set(p.surfaces.map((s) => s.id));
  const removed = existing.map((s) => s.id as string).filter((id) => !keep.has(id));
  if (p.surfaces.length) {
    maybe(
      await db.from('surfaces').upsert(
        p.surfaces.map((s) => ({
          id: s.id,
          site_id: link.siteId,
          name: s.name,
          type: s.type,
          direction: s.direction,
          orientation_factor: s.orientationFactor,
          max_panels: s.maxPanels,
          panels_per_row: s.panelsPerRow,
        })),
      ),
    );
  }
  // A removed surface may still be referenced by an archived (quoted) design: retire it first so
  // the engine ignores it, then delete it if nothing points at it any more.
  if (removed.length) maybe(await db.from('surfaces').update({ max_panels: 0 }).in('id', removed));

  // Send the resolved models; the auto flags let a reopened client keep following the recommendation.
  const eq = equipment(p, await loadCompatibility(db));
  const { data, error } = await db.functions.invoke('save-design', {
    body: {
      client_id: link.clientId,
      site_id: link.siteId,
      monthly_kwh: p.monthlyKwh,
      panel_id: eq.panel.id,
      battery_id: eq.battery.id,
      panel_auto: eq.panelAuto,
      battery_auto: eq.batteryAuto,
      inverter_id: p.inverterId ?? null,
      // Good / Better / Best each with their own equipment tier (2026-12-02); the server sizes with these.
      option_equipment: Object.fromEntries(
        OPTION_LABELS.map((label) => {
          const t = eq.tiers[label];
          const own = p.optionPicks?.[label];
          return [
            label,
            {
              panel_id: t.panel.id,
              battery_id: t.battery.id,
              inverter_rule: t.inverterRule,
              inverter_id: t.inverterId ?? null,
              picked: { panel: !!own?.panelId, battery: !!own?.batteryId, inverter: !!own?.inverterId },
            },
          ];
        }),
      ),
      assumptions: p.assumptions,
      bom_edits: p.bomEdits,
      bom_extra: p.bomExtra,
    },
  });
  if (error) throw new Error(await invokeError(error));
  for (const id of removed) await db.from('surfaces').delete().eq('id', id); // ignore "still referenced"
  return { ...link, designIds: (data as { design_ids: Record<string, string> }).design_ids, savedInputs: inputsKey(p) };
}

/** Engineer override on a saved check. The database trigger records who and when, and refuses non-engineers. */
export async function setOverride(db: SupabaseClient, designId: string, checkCode: string, reason: string | null): Promise<void> {
  const { data: u } = await db.auth.getUser();
  const patch = reason ? { overridden_by: u.user?.id, override_reason: reason } : { overridden_by: null, override_reason: null, overridden_at: null };
  const rows = must(await db.from('design_checks').update(patch).eq('design_id', designId).eq('check_code', checkCode).select('id'));
  if (!rows.length) throw new Error('Check not found. Save the design again and retry.');
}

/** Written inverter–battery confirmations, as engine ids, so the live preview matches the server. */
export async function loadCompatibility(db: SupabaseClient): Promise<{ inverterId: string; batteryId: string }[]> {
  const rows = must(await db.from('compatibility').select('inverter_id, battery_id'));
  if (!rows.length) return [];
  const items = must(await db.from('catalog_items').select('id, engine_key').in('id', rows.flatMap((r) => [r.inverter_id, r.battery_id])));
  const key = (id: string) => items.find((i) => i.id === id)?.engine_key as string | undefined;
  return rows.flatMap((r) => {
    const inverterId = key(r.inverter_id);
    const batteryId = key(r.battery_id);
    return inverterId && batteryId ? [{ inverterId, batteryId }] : [];
  });
}

export interface QuoteRow {
  id: string;
  quoteNo: string | null;
  option: string;
  status: 'draft' | 'sent' | 'approved' | 'rejected' | 'expired';
  totalPhp: number;
  issuedOn: string | null;
  validUntil: string | null;
  pdfPath: string | null;
  draft: boolean;
  /** Rev 1 = the client's first quote, then 2, 3 … (oldest first; create-quote numbers them the same way). */
  revision: number;
}

export interface CreatedQuote {
  quote_id: string;
  quote_no: string;
  total_php: number;
  valid_until: string;
  draft: boolean;
  draft_reasons: string[];
  pdf_path: string;
  /** Client copy, total only (since 6 Dec 2026). */
  client_pdf_path?: string;
  /** Since 3 Dec 2026 (revised quotes). */
  revision?: number;
  replaces?: string | null;
}

/** The company's standard labour and permit prices. */
export async function getQuoteRates(db: SupabaseClient, companyId: string): Promise<CompanyRates> {
  const row = maybe(await db.from('companies').select('quote_rates').eq('id', companyId).maybeSingle());
  return ratesFromRow(row?.quote_rates);
}

/** Owners only (RLS); returns false when the row was not updated. */
export async function saveQuoteRates(db: SupabaseClient, companyId: string, r: CompanyRates): Promise<boolean> {
  const rows = maybe(await db.from('companies').update({ quote_rates: ratesToRow(r) }).eq('id', companyId).select('id'));
  return (rows ?? []).length > 0;
}

/** The server prices the saved design, renders the PDF and records the quote. */
export async function createQuote(db: SupabaseClient, designId: string, t: QuoteTermsInput): Promise<CreatedQuote> {
  const { data, error } = await db.functions.invoke('create-quote', {
    body: {
      design_id: designId,
      markup_pct: t.markupPct,
      labor_php: t.laborPhp,
      ...(t.laborRates
        ? { labor_rates: { per_kwp_php: t.laborRates.perKwpPhp, fixed_php: t.laborRates.fixedPhp, pct_of_equipment: t.laborRates.pctOfEquipment ?? 0 } }
        : {}),
      permits_php: t.permitsPhp,
      ...(t.permitRates ? { permit_rates: { fixed_php: t.permitRates.fixedPhp, pct_of_equipment: t.permitRates.pctOfEquipment ?? 0 } } : {}),
      contingency_pct: t.contingencyPct,
      validity_days: t.validityDays,
      warranties: t.warranties,
      notes: t.notes ?? '',
      financing: t.financing ?? DEFAULT_FINANCING_PLANS,
      ...(t.pricing && !t.markupMethod ? { pricing: t.pricing } : {}),
    },
  });
  if (error) throw new Error(await invokeError(error));
  return data as CreatedQuote;
}

export async function listQuotes(db: SupabaseClient, clientId: string): Promise<QuoteRow[]> {
  const rows = must(
    await db
      .from('quotes')
      .select('id, quote_no, status, total_php, issued_on, valid_until, pdf_path, price_snapshot, created_at, designs!inner(option_label, client_id)')
      .eq('designs.client_id', clientId)
      .order('created_at', { ascending: false }),
  );
  return rows.map((r, i) => ({
    id: r.id,
    revision: rows.length - i,
    quoteNo: r.quote_no,
    option: (r.designs as unknown as { option_label: string }).option_label,
    status: r.status,
    totalPhp: Number(r.total_php ?? 0),
    issuedOn: r.issued_on,
    validUntil: r.valid_until,
    pdfPath: r.pdf_path,
    draft: (r.price_snapshot as { draft?: boolean } | null)?.draft === true,
  }));
}

/** The client copy (total only, 6 Dec 2026) stored next to the detailed PDF: <quote_id>-client.pdf. */
export const clientPdfPath = (pdfPath: string) => pdfPath.replace(/\.pdf$/i, '') + '-client.pdf';

/** A one-hour download link for a stored quote PDF. */
export async function quotePdfUrl(db: SupabaseClient, path: string, fileName: string): Promise<string> {
  const { data, error } = await db.storage.from('quote-pdfs').createSignedUrl(path, 3600, { download: fileName });
  if (error || !data) throw new Error(error?.message ?? 'Could not open the PDF');
  return data.signedUrl;
}

/** Moves a quote along. The database refuses "sent" or "approved" while the design has a red check. */
export async function setQuoteStatus(db: SupabaseClient, id: string, status: QuoteRow['status']): Promise<void> {
  const rows = must(await db.from('quotes').update({ status }).eq('id', id).select('id'));
  if (!rows.length) throw new Error('Quote not found');
}

/**
 * Whether this device's unsaved draft of a client should be used when opening it. Unsaved edits
 * win only if nobody saved the client since they started (same saved version underneath); a newer
 * save from another device wins and the stale draft is dropped.
 */
export function draftChoice(draft: ProjectState | null, dbSavedInputs: string): { useDraft: boolean; dropped: boolean } {
  const hasEdits = !!draft && inputsKey(draft) !== draft.cloud?.savedInputs;
  const sameBase = !!draft && draft.cloud?.savedInputs === dbSavedInputs;
  return { useDraft: hasEdits && sameBase, dropped: hasEdits && !sameBase };
}

/** The per-option equipment a design was saved with (inputs.option_equipment), by option. */
function storedTiers(raw: unknown): Partial<Record<OptionLabel, { panel: string; battery: string }>> | null {
  if (!raw || typeof raw !== 'object') return null;
  const out: Partial<Record<OptionLabel, { panel: string; battery: string }>> = {};
  for (const label of OPTION_LABELS) {
    const e = (raw as Record<string, unknown>)[label] as Record<string, unknown> | undefined;
    if (e && typeof e.panel_id === 'string' && typeof e.battery_id === 'string') out[label] = { panel: e.panel_id, battery: e.battery_id };
  }
  return Object.keys(out).length ? out : null;
}

/** Every option's saved panel, battery and (if fixed) inverter, as picks: what crew are shown. */
function savedEquipment(raw: unknown): ProjectState['optionPicks'] {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: NonNullable<ProjectState['optionPicks']> = {};
  for (const label of OPTION_LABELS) {
    const e = (raw as Record<string, unknown>)[label] as Record<string, unknown> | undefined;
    if (!e || typeof e.panel_id !== 'string' || typeof e.battery_id !== 'string') continue;
    out[label] = { panelId: e.panel_id, batteryId: e.battery_id, ...(typeof e.inverter_id === 'string' ? { inverterId: e.inverter_id } : {}) };
  }
  return Object.keys(out).length ? out : undefined;
}

/** The installer's own per-option picks (Use buttons on the Sizing cards), restored from a save. */
function storedPicks(raw: unknown): ProjectState['optionPicks'] {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: NonNullable<ProjectState['optionPicks']> = {};
  for (const label of OPTION_LABELS) {
    const e = (raw as Record<string, unknown>)[label] as Record<string, unknown> | undefined;
    const picked = (e?.picked ?? {}) as Record<string, unknown>;
    if (!e) continue;
    const pick = {
      ...(picked.panel === true && typeof e.panel_id === 'string' ? { panelId: e.panel_id } : {}),
      ...(picked.battery === true && typeof e.battery_id === 'string' ? { batteryId: e.battery_id } : {}),
      ...(picked.inverter === true && typeof e.inverter_id === 'string' ? { inverterId: e.inverter_id } : {}),
    };
    if (Object.keys(pick).length) out[label] = pick;
  }
  return Object.keys(out).length ? out : undefined;
}

/** The company's turnkey pricing defaults (doc 07; migration 47). */
export async function getPricingDefaults(db: SupabaseClient, companyId: string): Promise<ReturnType<typeof pricingFromRow>> {
  const row = maybe(await db.from('companies').select('pricing_defaults').eq('id', companyId).maybeSingle());
  return pricingFromRow(row?.pricing_defaults);
}

/** Owners only (RLS); returns false when the row was not updated. */
export async function savePricingDefaults(db: SupabaseClient, companyId: string, p: PricingTerms, updatedOn: string): Promise<boolean> {
  const rows = maybe(await db.from('companies').update({ pricing_defaults: pricingToRow(p, updatedOn) }).eq('id', companyId).select('id'));
  return (rows ?? []).length > 0;
}

/** Price per kWp of the company's last 10 issued (non-draft) turnkey quotes, newest first, for the profit panel. */
export async function recentPricePerKwp(db: SupabaseClient, companyId: string): Promise<number[]> {
  const rows = must(
    await db
      .from('quotes')
      .select('price_snapshot, created_at')
      .eq('company_id', companyId)
      .not('client_breakdown', 'is', null)
      .order('created_at', { ascending: false })
      .limit(30),
  );
  const out: number[] = [];
  for (const r of rows) {
    const s = r.price_snapshot as { draft?: boolean; totals?: { turnkey?: { profit?: { pricePerKwpPhp?: number } } } } | null;
    const v = s?.totals?.turnkey?.profit?.pricePerKwpPhp;
    if (!s?.draft && typeof v === 'number' && v > 0) out.push(v);
    if (out.length === 10) break;
  }
  return out;
}
