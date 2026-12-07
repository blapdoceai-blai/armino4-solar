/**
 * The address put in links people share (proposal /p/, portal /c/, supplier and team invites).
 * The live app answers on armino4solar.com, www.armino4solar.com and armino4-solar.pages.dev;
 * shared links always use the brand address so a QR code or Messenger link shows armino4solar.com.
 * Branch previews and localhost keep their own address so links can be tested there.
 */
export const PUBLIC_ORIGIN = 'https://armino4solar.com';
const LIVE_HOSTS = new Set(['armino4solar.com', 'www.armino4solar.com', 'armino4-solar.pages.dev']);

export function publicOrigin(origin: string = window.location.origin): string {
  try {
    return LIVE_HOSTS.has(new URL(origin).hostname) ? PUBLIC_ORIGIN : origin.replace(/\/+$/, '');
  } catch {
    return PUBLIC_ORIGIN;
  }
}
