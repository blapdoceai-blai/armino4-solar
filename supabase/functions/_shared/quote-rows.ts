// Loads everything the engine needs to price a saved design and its Good/Better/Best siblings,
// the same reads create-quote makes. `db` decides what is visible: the caller's JWT client keeps
// it inside their company (RLS).
import type { SupabaseClient } from '@supabase/supabase-js';
import type { QuoteRows } from '../create-quote/logic.ts';

export async function loadQuoteRows(db: SupabaseClient, designId: string, companyId: string): Promise<{ rows: QuoteRows; clientId: string } | string> {
  const { data: sel, error: selErr } = await db.from('designs').select('id, client_id, site_id').eq('id', designId).maybeSingle();
  if (selErr) return selErr.message;
  if (!sel) return 'Design not found. Save the design again.';

  const designCols = 'id, option_label, assumptions, results, inverter_id, battery_id, battery_count';
  let siblings = db.from('designs').select(designCols).eq('client_id', sel.client_id).neq('status', 'archived');
  siblings = sel.site_id ? siblings.eq('site_id', sel.site_id) : siblings.is('site_id', null);
  const [selected, others, company, client] = await Promise.all([
    db.from('designs').select(designCols).eq('id', sel.id).single(),
    siblings.order('created_at', { ascending: false }),
    db.from('companies').select('name, brand_name, address, contact, tin').eq('id', companyId).single(),
    db.from('clients').select('name, address, contact').eq('id', sel.client_id).single(),
  ]);
  const err1 = selected.error ?? others.error ?? company.error ?? client.error;
  if (err1) return err1.message;
  const designs = [selected.data!, ...(others.data ?? []).filter((d) => d && d.id !== sel.id)];
  const ids = designs.map((d) => d.id);

  const [arrays, lines, checks, people] = await Promise.all([
    db.from('design_arrays').select('design_id, panel_id, count, surfaces(type, direction, orientation_factor)').in('design_id', ids),
    db.from('bom_lines').select('description, section, qty, unit_price, price_date, sort_order, boms!inner(design_id), suppliers(name)').in('boms.design_id', ids),
    db.from('design_checks').select('design_id, check_code, status, message, overridden_by, override_reason, overridden_at').in('design_id', ids),
    db.from('profiles').select('user_id, full_name, prc_license'),
  ]);
  const err2 = arrays.error ?? lines.error ?? checks.error ?? people.error;
  if (err2) return err2.message;
  const itemIds = [...new Set([...designs.flatMap((d) => [d.inverter_id, d.battery_id]), ...(arrays.data ?? []).map((a) => a.panel_id)].filter(Boolean))];
  const items = await db.from('catalog_items').select('id, brand, model, specs').in('id', itemIds);
  if (items.error) return items.error.message;

  return {
    clientId: sel.client_id,
    rows: {
      company: company.data!,
      client: client.data!,
      designs,
      arrays: (arrays.data ?? []) as unknown as QuoteRows['arrays'],
      items: items.data ?? [],
      lines: (lines.data ?? []).map((l) => {
        const bom = l.boms as unknown as { design_id: string };
        const sup = l.suppliers as unknown as { name: string } | null;
        return { ...l, design_id: bom.design_id, supplier_name: sup?.name ?? null };
      }),
      checks: checks.data ?? [],
      people: people.data ?? [],
    },
  };
}
