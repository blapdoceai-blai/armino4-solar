/** /signin and /signup open the sign-in form; every other signed-out path shows the landing page. */
export function authPage(pathname: string): 'signin' | 'signup' | null {
  const p = pathname.replace(/\/+$/, '').toLowerCase();
  if (p === '/signin' || p === '/login') return 'signin';
  if (p === '/signup' || p === '/start') return 'signup';
  return null;
}

/**
 * Open /signin, /signup or / inside the page, without loading it again from the server.
 * Sign in on the landing page did nothing on an Android phone (installed app, no address bar), while it
 * worked in a desktop browser. Switching in place needs no second page load, so it doesn't depend on
 * the server rewrite for /signin or on how the phone handles a full reload, and it is instant.
 */
export function goTo(path: string): void {
  if (window.location.pathname === path) return;
  window.history.pushState(null, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
  window.scrollTo(0, 0);
}

/** onClick for an <a href> to a signed-out page: a plain tap switches in place; Ctrl/middle-click open normally. */
export function inPageLink(e: { button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean; defaultPrevented: boolean; preventDefault: () => void; currentTarget: { getAttribute: (n: string) => string | null } }): void {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const href = e.currentTarget.getAttribute('href');
  if (!href || !href.startsWith('/')) return;
  e.preventDefault();
  goTo(href);
}
