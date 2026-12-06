/** After-sales storage: warranties, maintenance tasks and visits, service tickets (RLS: own company); ticket photos in the private install-photos bucket. */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { TaskRecord, TicketPriority, TicketRecord, TicketStatus, VisitRecord, WarrantyRecord } from '../aftersales';
import { safeFileName } from '../permits';
import { MAX_PHOTO_BYTES, shrinkPhoto, type InstallPhoto } from './installation';
import { uploadFile } from './storageUpload';

export interface ServicePhoto extends InstallPhoto {
  ticketId: string;
  /** Sent by the client from the portal (migration 30). */
  fromClient?: boolean;
}

const missing = (msg: string) => /(aftersales_(warranties|tasks|visits)|service_(tickets|photos))/.test(msg) && /does not exist|schema cache/.test(msg);
export const NOT_SET_UP = 'After-sales is not set up yet: run migration 29 (after-sales) in the Supabase SQL Editor.';
const fail = (msg: string) => new Error(missing(msg) ? NOT_SET_UP : msg);
const num = (x: unknown) => (x == null ? null : Number(x));
const clean = (s: string | null | undefined, max: number) => s?.trim().slice(0, max) || null;

const TICKET_COLS =
  'id, title, category, priority, status, description, reported_on, reported_by, visit_on, assigned_to, warranty_code, resolution, resolved_on, cost_php, chargeable, created_at, updated_at';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const toTicket = (x: any): TicketRecord => ({
  id: x.id,
  title: x.title,
  category: x.category,
  priority: x.priority as TicketPriority,
  status: x.status as TicketStatus,
  description: x.description,
  reportedOn: x.reported_on,
  reportedBy: x.reported_by,
  visitOn: x.visit_on,
  assignedTo: x.assigned_to,
  warrantyCode: x.warranty_code,
  resolution: x.resolution,
  resolvedOn: x.resolved_on,
  costPhp: num(x.cost_php),
  chargeable: !!x.chargeable,
  createdAt: x.created_at,
  updatedAt: x.updated_at,
  source: x.source === 'portal' ? 'portal' : 'staff',
  reporterContact: x.reporter_contact ?? null,
});

export async function loadAfterSales(
  db: SupabaseClient,
  clientId: string,
): Promise<{ warranties: WarrantyRecord[]; tasks: TaskRecord[]; visits: VisitRecord[]; tickets: TicketRecord[]; photos: ServicePhoto[]; commissionedOn: string | null; installedOption: string | null }> {
  const [w, t, v, k, p, j] = await Promise.all([
    db
      .from('aftersales_warranties')
      .select('code, label, product, serials, start_on, product_years, performance_years, registered_on, notes, updated_at')
      .eq('client_id', clientId),
    db.from('aftersales_tasks').select('code, every_months, enabled, notes').eq('client_id', clientId),
    db.from('aftersales_visits').select('id, task_code, done_on, done_by, notes, created_by').eq('client_id', clientId).order('done_on', { ascending: false }),
    db.from('service_tickets').select('*').eq('client_id', clientId).order('reported_on', { ascending: false }),
    db.from('service_photos').select('*').eq('client_id', clientId).order('created_at'),
    db.from('install_jobs').select('option_label, end_on, commissioned_on').eq('client_id', clientId).maybeSingle(),
  ]);
  const err = w.error ?? t.error ?? v.error ?? k.error ?? p.error;
  if (err) throw fail(err.message);
  return {
    warranties: (w.data ?? []).map((x) => ({
      code: x.code,
      label: x.label,
      product: x.product,
      serials: x.serials,
      startOn: x.start_on,
      productYears: num(x.product_years),
      performanceYears: num(x.performance_years),
      registeredOn: x.registered_on,
      notes: x.notes,
      updatedAt: x.updated_at,
    })),
    tasks: (t.data ?? []).map((x) => ({ code: x.code, everyMonths: x.every_months, enabled: x.enabled, notes: x.notes })),
    visits: (v.data ?? []).map((x) => ({ id: x.id, taskCode: x.task_code, doneOn: x.done_on, doneBy: x.done_by, notes: x.notes, createdBy: x.created_by })),
    tickets: (k.data ?? []).map(toTicket),
    photos: (p.data ?? []).map((x) => ({
      id: x.id,
      ticketId: x.ticket_id,
      stageCode: 'service',
      path: x.path,
      name: x.name,
      caption: x.caption,
      createdAt: x.created_at,
      uploadedBy: x.uploaded_by,
      fromClient: !!x.from_client,
    })),
    // The installation tracker may not be set up; after-sales then waits for a start date.
    commissionedOn: j.error ? null : (j.data?.commissioned_on ?? null),
    installedOption: j.error ? null : (j.data?.option_label ?? null),
  };
}

export async function saveWarranty(db: SupabaseClient, clientId: string, w: WarrantyRecord): Promise<void> {
  const { error } = await db.from('aftersales_warranties').upsert(
    {
      client_id: clientId,
      code: w.code,
      label: w.label.trim().slice(0, 120) || 'Warranty',
      product: clean(w.product, 300),
      serials: clean(w.serials, 4000),
      start_on: w.startOn || null,
      product_years: w.productYears,
      performance_years: w.performanceYears,
      registered_on: w.registeredOn || null,
      notes: clean(w.notes, 2000),
    },
    { onConflict: 'client_id,code' },
  );
  if (error) throw fail(error.message);
}

export async function removeWarranty(db: SupabaseClient, clientId: string, code: string): Promise<void> {
  const { error, count } = await db.from('aftersales_warranties').delete({ count: 'exact' }).eq('client_id', clientId).eq('code', code);
  if (error) throw fail(error.message);
  if (!count) throw new Error('Only an engineer, sales or the owner can remove a warranty.');
}

export async function saveTask(db: SupabaseClient, clientId: string, t: TaskRecord): Promise<void> {
  const { error } = await db
    .from('aftersales_tasks')
    .upsert({ client_id: clientId, code: t.code, every_months: Math.max(1, Math.min(60, Math.round(t.everyMonths))), enabled: t.enabled, notes: clean(t.notes, 1000) }, { onConflict: 'client_id,code' });
  if (error) throw fail(error.message);
}

export async function logVisit(db: SupabaseClient, clientId: string, v: Omit<VisitRecord, 'id'>): Promise<void> {
  const { error } = await db
    .from('aftersales_visits')
    .insert({ client_id: clientId, task_code: v.taskCode, done_on: v.doneOn, done_by: clean(v.doneBy, 120), notes: clean(v.notes, 2000) });
  if (error) throw fail(error.message);
}

export async function removeVisit(db: SupabaseClient, id: string): Promise<void> {
  const { error, count } = await db.from('aftersales_visits').delete({ count: 'exact' }).eq('id', id);
  if (error) throw fail(error.message);
  if (!count) throw new Error('Only the person who logged the visit, or an engineer / the owner, can remove it.');
}

const ticketRow = (t: Omit<TicketRecord, 'id'>) => ({
  title: t.title.trim().slice(0, 200),
  category: t.category,
  priority: t.priority,
  status: t.status,
  description: clean(t.description, 4000),
  reported_on: t.reportedOn,
  reported_by: clean(t.reportedBy, 120),
  visit_on: t.visitOn || null,
  assigned_to: clean(t.assignedTo, 120),
  warranty_code: t.warrantyCode || null,
  resolution: clean(t.resolution, 4000),
  resolved_on: t.resolvedOn || null,
  cost_php: t.costPhp,
  chargeable: t.chargeable,
});

export async function createTicket(db: SupabaseClient, clientId: string, t: Omit<TicketRecord, 'id'>): Promise<TicketRecord> {
  const { data, error } = await db.from('service_tickets').insert({ client_id: clientId, ...ticketRow(t) }).select(TICKET_COLS).single();
  if (error) throw fail(error.message);
  return toTicket(data);
}

export async function saveTicket(db: SupabaseClient, t: TicketRecord): Promise<void> {
  const { error } = await db.from('service_tickets').update(ticketRow(t)).eq('id', t.id);
  if (error) throw fail(error.message);
}

export async function removeTicket(db: SupabaseClient, t: TicketRecord, photos: ServicePhoto[]): Promise<void> {
  const { error, count } = await db.from('service_tickets').delete({ count: 'exact' }).eq('id', t.id);
  if (error) throw fail(error.message);
  if (!count) throw new Error('Only an engineer, sales or the owner can delete a ticket.');
  const paths = photos.filter((p) => p.ticketId === t.id).map((p) => p.path);
  if (paths.length) await db.storage.from('install-photos').remove(paths);
}

const randomId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

export async function uploadServicePhoto(db: SupabaseClient, ids: { companyId: string; clientId: string }, ticketId: string, file: File, caption: string | null): Promise<void> {
  const blob = await shrinkPhoto(file);
  if (blob.size > MAX_PHOTO_BYTES) throw new Error(`${file.name} is larger than 15 MB.`);
  const name = blob !== file ? file.name.replace(/\.[^.]+$/, '') + '.jpg' : file.name;
  const path = `${ids.companyId}/${ids.clientId}/service/${ticketId}/${randomId()}-${safeFileName(name)}`;
  const mime = blob.type || 'application/octet-stream';
  const up = await uploadFile(db, 'install-photos', path, blob, mime);
  if (up.error) throw new Error(/bucket/i.test(up.error.message) ? 'The photo store is not set up yet: run migration 28 (installation) first.' : up.error.message);
  const { error } = await db.from('service_photos').insert({
    client_id: ids.clientId,
    ticket_id: ticketId,
    path,
    name: name.slice(0, 200),
    caption: clean(caption, 300),
    mime,
    size_bytes: blob.size,
  });
  if (error) {
    await db.storage.from('install-photos').remove([path]);
    throw fail(error.message);
  }
}

export async function removeServicePhoto(db: SupabaseClient, photo: ServicePhoto): Promise<void> {
  const { error, count } = await db.from('service_photos').delete({ count: 'exact' }).eq('id', photo.id);
  if (error) throw new Error(error.message);
  if (!count) throw new Error('Only the person who took the photo, or an engineer / the owner, can remove it.');
  await db.storage.from('install-photos').remove([photo.path]);
}

/** Company-wide after-sales alerts for the Clients list: open tickets and the rows needed for due dates. */
export interface CompanyAfterSales {
  clients: Record<
    string,
    { commissionedOn: string | null; warranties: WarrantyRecord[]; tasks: TaskRecord[]; visits: VisitRecord[]; tickets: TicketRecord[]; hasBattery: boolean }
  >;
}

export async function loadCompanyAfterSales(db: SupabaseClient): Promise<CompanyAfterSales | null> {
  const [j, w, t, v, k] = await Promise.all([
    db.from('install_jobs').select('client_id, commissioned_on'),
    db.from('aftersales_warranties').select('client_id, code, label, product, serials, start_on, product_years, performance_years, registered_on, notes'),
    db.from('aftersales_tasks').select('client_id, code, every_months, enabled, notes'),
    db.from('aftersales_visits').select('id, client_id, task_code, done_on, done_by, notes'),
    db.from('service_tickets').select(`client_id, ${TICKET_COLS}`).not('status', 'in', '(resolved,closed)'),
  ]);
  if (j.error || w.error || t.error || v.error || k.error) return null;
  const out: CompanyAfterSales = { clients: {} };
  const of = (id: string) =>
    (out.clients[id] ??= { commissionedOn: null, warranties: [], tasks: [], visits: [], tickets: [], hasBattery: false });
  for (const x of j.data ?? []) if (x.commissioned_on) of(x.client_id).commissionedOn = x.commissioned_on;
  for (const x of w.data ?? []) {
    const c = of(x.client_id);
    if (x.code === 'battery') c.hasBattery = true;
    c.warranties.push({
      code: x.code,
      label: x.label,
      product: x.product,
      serials: x.serials,
      startOn: x.start_on,
      productYears: num(x.product_years),
      performanceYears: num(x.performance_years),
      registeredOn: x.registered_on,
      notes: x.notes,
    });
  }
  for (const x of t.data ?? []) of(x.client_id).tasks.push({ code: x.code, everyMonths: x.every_months, enabled: x.enabled, notes: x.notes });
  for (const x of v.data ?? []) of(x.client_id).visits.push({ id: x.id, taskCode: x.task_code, doneOn: x.done_on, doneBy: x.done_by, notes: x.notes });
  for (const x of k.data ?? []) of(x.client_id).tickets.push(toTicket(x));
  return out;
}
