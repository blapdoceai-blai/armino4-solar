/**
 * Whether the visitor can be shown the landing page before the workspace code loads: a signed-out visitor
 * at /. Anything else (a saved sign-in, a sign-in or email link coming back, /signin, /signup, a supplier
 * link, or a build without Supabase settings, which opens the local preview) goes to the workspace.
 */
export function showLandingFirst(o: { pathname: string; search: string; hash: string; supabaseUrl: string | undefined; storageKeys: string[] }): boolean {
  if (!o.supabaseUrl || !o.supabaseUrl.trim()) return false;
  if (o.pathname.replace(/\/+$/, '') !== '') return false;
  // Supabase keeps the session under sb-<project>-auth-token.
  if (o.storageKeys.some((k) => /^sb-.+-auth-token$/.test(k))) return false;
  // Email confirmation, magic link or password reset coming back.
  if (/access_token=|error_description=|type=recovery/.test(o.hash) || /[?&](code|token_hash|error)=/.test(o.search)) return false;
  return true;
}
