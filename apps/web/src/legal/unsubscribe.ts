export const isUnsubscribePage = (pathname: string): boolean => /^\/unsubscribe\/?$/.test(pathname);

/** The token in /unsubscribe?t=<uuid>, or null when the link was cut off. */
export function unsubscribeToken(search: string): string | null {
  const t = new URLSearchParams(search).get('t')?.trim() ?? '';
  return /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(t) ? t : null;
}
