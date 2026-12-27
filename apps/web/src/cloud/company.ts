/**
 * Company setup (migration 32): the company's details and logo as clients see them, the team and
 * invites. Owners change these; everyone on the team reads them. Team changes go through database
 * functions that keep one owner per company and the plan's user limit.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Role } from './api';
import { uploadFile } from './storageUpload';

export const LOGO_BUCKET = 'company-logos';
export const LOGO_MAX_BYTES = 1024 * 1024;

export interface CompanyInfo {
  id: string;
  /** Registered name. */
  name: string;
  /** Name shown to clients; blank uses `name`. */
  brandName: string;
  address: string;
  /** Phone, email or both, one line. */
  contact: string;
  tin: string;
  /** Region code where the company works (supplier regions, migration 62); clients default to it. */
  region: string;
  /** The region was read and is empty: an owner must pick one before going on. False when the read failed. */
  needsRegion: boolean;
  logoPath: string | null;
  /** Users the plan allows; null = no limit. */
  maxUsers: number | null;
}

/** What clients see: the brand name, or the registered name. */
export const displayName = (c: Pick<CompanyInfo, 'name' | 'brandName'>) => c.brandName.trim() || c.name;

/** Public link to a logo (the bucket is public: logos print on pages opened without signing in). */
export const logoUrl = (db: SupabaseClient, path: string | null | undefined): string | null =>
  path ? db.storage.from(LOGO_BUCKET).getPublicUrl(path).data.publicUrl : null;

const s = (x: unknown) => (typeof x === 'string' ? x : '');

/** Before migration 32 the new columns are missing: read the old ones only. */
export async function getCompany(db: SupabaseClient, companyId: string): Promise<CompanyInfo> {
  let r = await db.from('companies').select('id, name, brand_name, address, contact, tin, logo_path, max_users').eq('id', companyId).maybeSingle();
  if (r.error && /tin|max_users/.test(r.error.message)) r = await db.from('companies').select('id, name, brand_name, address, contact, logo_path').eq('id', companyId).maybeSingle();
  if (r.error) throw new Error(r.error.message);
  const d = (r.data ?? {}) as Record<string, unknown>;
  const region = await companyRegion(db, companyId);
  return {
    id: companyId,
    name: s(d.name),
    brandName: s(d.brand_name),
    address: s(d.address),
    contact: s(d.contact),
    tin: s(d.tin),
    region: region ?? '',
    needsRegion: region === '',
    logoPath: (d.logo_path as string | null) ?? null,
    maxUsers: typeof d.max_users === 'number' ? d.max_users : null,
  };
}

/** '' when the company has none yet; null when it could not be read (no signal, or before migration 62). */
async function companyRegion(db: SupabaseClient, companyId: string): Promise<string | null> {
  const r = await db.from('companies').select('region').eq('id', companyId).maybeSingle();
  return r.error || !r.data ? null : s((r.data as Record<string, unknown>).region);
}

export const REGION_REQUIRED = 'Choose the region where you install.';

/** Every company needs a region (Billy, 2026-12-27). Owners only (RLS); throws when nothing was saved. */
export async function saveRegion(db: SupabaseClient, companyId: string, region: string): Promise<void> {
  if (!region) throw new Error(REGION_REQUIRED);
  const { data, error } = await db.from('companies').update({ region }).eq('id', companyId).select('id');
  if (error) throw new Error(/region/.test(error.message) ? 'Run the supplier regions migration (62) first.' : error.message);
  if (!data?.length) throw new Error('Only the owner can change the company details.');
}

/** Owners only (RLS). Throws when nothing was saved. */
export async function saveCompany(db: SupabaseClient, c: CompanyInfo): Promise<void> {
  if (c.name.trim().length < 2) throw new Error('Company name is required');
  if (!c.region) throw new Error(REGION_REQUIRED);
  const { data, error } = await db
    .from('companies')
    .update({
      name: c.name.trim(),
      brand_name: c.brandName.trim() || null,
      address: c.address.trim() || null,
      contact: c.contact.trim() || null,
      tin: c.tin.trim() || null,
    })
    .eq('id', c.id)
    .select('id');
  if (error) throw new Error(/tin/.test(error.message) ? 'Run the company setup migration (32) first.' : error.message);
  if (!data?.length) throw new Error('Only the owner can change the company details.');
  await saveRegion(db, c.id, c.region);
}

/** Checks a logo file before upload; returns the problem, or null. */
export function logoProblem(f: { type: string; size: number }): string | null {
  if (f.type !== 'image/png' && f.type !== 'image/jpeg') return 'Use a PNG or JPG file.';
  if (f.size > LOGO_MAX_BYTES) return 'The logo must be 1 MB or smaller.';
  return null;
}

/** Uploads a new logo under a new name (so cached copies refresh), points the company at it, removes the old one. */
export async function uploadLogo(db: SupabaseClient, c: CompanyInfo, file: File): Promise<string> {
  const bad = logoProblem(file);
  if (bad) throw new Error(bad);
  const path = `${c.id}/logo-${Date.now()}.${file.type === 'image/png' ? 'png' : 'jpg'}`;
  const up = await uploadFile(db, LOGO_BUCKET, path, file, file.type);
  if (up.error) throw new Error(up.error.message);
  const { data, error } = await db.from('companies').update({ logo_path: path }).eq('id', c.id).select('id');
  if (error || !data?.length) {
    await db.storage.from(LOGO_BUCKET).remove([path]);
    throw new Error(error?.message ?? 'Only the owner can change the logo.');
  }
  if (c.logoPath && c.logoPath !== path) await db.storage.from(LOGO_BUCKET).remove([c.logoPath]);
  return path;
}

export async function removeLogo(db: SupabaseClient, c: CompanyInfo): Promise<void> {
  const { data, error } = await db.from('companies').update({ logo_path: null }).eq('id', c.id).select('id');
  if (error) throw new Error(error.message);
  if (!data?.length) throw new Error('Only the owner can change the logo.');
  if (c.logoPath) await db.storage.from(LOGO_BUCKET).remove([c.logoPath]);
}

// ---------------------------------------------------------------- team

export type TeamRole = Exclude<Role, 'client'>;
export const TEAM_ROLES: { id: TeamRole; name: string; can: string }[] = [
  { id: 'owner', name: 'Owner', can: 'Everything, plus company details, logo, standard prices and the team' },
  { id: 'engineer', name: 'Engineer', can: 'Clients, designs, quotes, and overriding red safety checks' },
  { id: 'sales', name: 'Sales', can: 'Clients, designs, quotes and proposals' },
  { id: 'crew', name: 'Crew', can: 'Reads designs; records installation and after-sales work' },
];
export const roleName = (r: Role) => TEAM_ROLES.find((x) => x.id === r)?.name ?? 'Client';

export interface Member {
  userId: string;
  fullName: string | null;
  prcLicense: string | null;
  role: Role;
  email: string | null;
  joinedAt: string;
}

export interface Invite {
  id: string;
  email: string;
  role: Role;
  createdAt: string;
  expiresAt: string;
}

const rpc = async <T>(db: SupabaseClient, fn: string, args?: Record<string, unknown>): Promise<T> => {
  const { data, error } = await db.rpc(fn, args);
  if (error) {
    if (/Could not find the function|does not exist/i.test(error.message)) throw new Error('Run the company setup migration (32) first.');
    throw new Error(error.message);
  }
  return data as T;
};

export async function listMembers(db: SupabaseClient): Promise<Member[]> {
  const rows = await rpc<{ user_id: string; full_name: string | null; prc_license: string | null; role: Role; email: string | null; joined_at: string }[]>(db, 'company_members');
  return (rows ?? []).map((r) => ({ userId: r.user_id, fullName: r.full_name, prcLicense: r.prc_license, role: r.role, email: r.email, joinedAt: r.joined_at }));
}

/** Open invites (not used, cancelled or expired). */
export async function listInvites(db: SupabaseClient): Promise<Invite[]> {
  const { data, error } = await db
    .from('company_invites')
    .select('id, email, role, created_at, expires_at')
    .is('accepted_at', null)
    .is('revoked_at', null)
    .gt('expires_at', new Date().toISOString())
    .order('created_at', { ascending: false });
  if (error) {
    if (/company_invites/.test(error.message)) return [];
    throw new Error(error.message);
  }
  return (data ?? []).map((r) => ({ id: r.id, email: r.email, role: r.role, createdAt: r.created_at, expiresAt: r.expires_at }));
}

export const inviteMember = (db: SupabaseClient, email: string, role: TeamRole) => rpc<string>(db, 'invite_member', { p_email: email, p_role: role });
export const revokeInvite = (db: SupabaseClient, id: string) => rpc<void>(db, 'revoke_invite', { p_id: id });
export const setMemberRole = (db: SupabaseClient, userId: string, role: TeamRole) => rpc<void>(db, 'set_member_role', { p_user: userId, p_role: role });
export const removeMember = (db: SupabaseClient, userId: string) => rpc<void>(db, 'remove_member', { p_user: userId });
export const updateMyProfile = (db: SupabaseClient, fullName: string, prcLicense: string) =>
  rpc<void>(db, 'update_my_profile', { p_full_name: fullName, p_prc_license: prcLicense });

export interface MyInvite {
  id: string;
  companyName: string;
  role: Role;
  invitedBy: string | null;
  expiresAt: string;
}

/** Invites for the signed-in, confirmed email. Empty before migration 32. */
export async function myInvites(db: SupabaseClient): Promise<MyInvite[]> {
  const { data, error } = await db.rpc('my_invites');
  if (error) return [];
  return ((data ?? []) as { id: string; company_name: string; role: Role; invited_by_name: string | null; expires_at: string }[]).map((r) => ({
    id: r.id,
    companyName: r.company_name,
    role: r.role,
    invitedBy: r.invited_by_name,
    expiresAt: r.expires_at,
  }));
}

export const acceptInvite = (db: SupabaseClient, id: string, fullName: string) => rpc<string>(db, 'accept_invite', { p_id: id, p_full_name: fullName });

/** The message an owner sends a new colleague (Messenger, Viber, SMS or email). */
export function inviteMessage(i: { email: string; role: Role }, company: string, appUrl: string): string {
  return (
    `You're invited to join ${company} on ARMINO4 Solar Edition as ${roleName(i.role).toLowerCase()}.\n` +
    `1. Open ${appUrl}\n` +
    `2. Choose "Create an account" and sign up with ${i.email} (the invite only works with this email).\n` +
    `3. Tap Join ${company}.\n` +
    `The invite is good for 14 days.`
  );
}
