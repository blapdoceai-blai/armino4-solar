/**
 * Net-metering pack data per client (migration 37): what Meralco's form asks for that the design does
 * not know. First open: prefilled from the client (name, contact, email, address) and the
 * installation job (start and end dates). Equipment always comes from the design at print time.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { defaultNetMeteringForm, type NetMeteringForm } from '@armino4/solar-engine';

export const NM_NOT_SET_UP = 'The net-metering pack is not set up yet: run migration 37 (net_metering_pack) in the Supabase SQL Editor.';
const missing = (msg: string) => /net_metering_forms/.test(msg) && /does not exist|schema cache/.test(msg);

const s = (x: unknown) => (typeof x === 'string' ? x : '');

export interface LoadedForm {
  form: NetMeteringForm;
  /** False until the first save: the values come from the client file. */
  saved: boolean;
}

export async function loadNetMeteringForm(db: SupabaseClient, clientId: string, fallbackName: string): Promise<LoadedForm> {
  const [f, c, j] = await Promise.all([
    db.from('net_metering_forms').select('can, service_id, form').eq('client_id', clientId).maybeSingle(),
    db.from('clients').select('name, contact, email, address').eq('id', clientId).maybeSingle(),
    db.from('install_jobs').select('start_on, end_on').eq('client_id', clientId).maybeSingle(),
  ]);
  if (f.error) throw new Error(missing(f.error.message) ? NM_NOT_SET_UP : f.error.message);
  const client = (c.data ?? {}) as Record<string, unknown>;
  const job = (j.error ? {} : (j.data ?? {})) as Record<string, unknown>;
  const seed = defaultNetMeteringForm({
    customerName: s(client.name) || fallbackName,
    contact: s(client.contact),
    email: s(client.email),
    serviceAddress: s(client.address),
    installStart: s(job.start_on),
    installEnd: s(job.end_on),
  });
  if (!f.data) return { form: seed, saved: false };
  const stored = (f.data.form ?? {}) as Partial<NetMeteringForm>;
  return { form: { ...seed, ...stored, can: s(f.data.can), serviceId: s(f.data.service_id) }, saved: true };
}

export async function saveNetMeteringForm(db: SupabaseClient, clientId: string, form: NetMeteringForm): Promise<void> {
  const { can, serviceId, ...rest } = form;
  const { error } = await db
    .from('net_metering_forms')
    .upsert({ client_id: clientId, can: can.trim() || null, service_id: serviceId.trim() || null, form: rest }, { onConflict: 'client_id' });
  if (error) throw new Error(missing(error.message) ? NM_NOT_SET_UP : error.message);
}
