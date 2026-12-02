/** /signin and /signup open the sign-in form; every other signed-out path shows the landing page. */
export function authPage(pathname: string): 'signin' | 'signup' | null {
  const p = pathname.replace(/\/+$/, '').toLowerCase();
  if (p === '/signin' || p === '/login') return 'signin';
  if (p === '/signup' || p === '/start') return 'signup';
  return null;
}
