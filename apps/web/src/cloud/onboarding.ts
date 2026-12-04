/**
 * Reads what the setup guide needs from tables the company already has. Each part is allowed to
 * fail on its own (a migration not run yet, a role that cannot read it): that step then just
 * shows as not done.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Profile } from './api';
import { getPricingDefaults } from './api';
import { listInvites, listMembers } from './company';
import { installerSuppliers, listSupplierInvites } from './suppliers';
import type { SetupFacts } from '../onboarding';

const orElse = <T>(p: Promise<T>, fallback: T): Promise<T> => p.catch(() => fallback);

export async function loadSetupFacts(db: SupabaseClient, profile: Profile): Promise<SetupFacts> {
  const [pricing, suppliers, supInvites, members, invites, clients] = await Promise.all([
    orElse(getPricingDefaults(db, profile.companyId), null),
    orElse(installerSuppliers(db), []),
    orElse(listSupplierInvites(db), []),
    orElse(listMembers(db), []),
    orElse(listInvites(db), []),
    orElse(
      Promise.resolve(db.from('clients').select('id', { count: 'exact', head: true })).then((r) => (r.error ? 0 : (r.count ?? 0))),
      0,
    ),
  ]);
  return {
    address: profile.company.address,
    contact: profile.company.contact,
    region: profile.company.region ?? '',
    logoPath: profile.company.logoPath,
    pricingSet: !!pricing?.set,
    ownSuppliers: suppliers.filter((s) => s.linked || s.own).length,
    supplierInvites: supInvites.length,
    sharedSuppliers: suppliers.filter((s) => s.listed || (!s.registered && !s.own)).length,
    members: Math.max(1, members.length),
    teamInvites: invites.length,
    clients,
  };
}
