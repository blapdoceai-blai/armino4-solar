/**
 * The app icon on the phone (Billy, 27 Dec 2026: installers signed up, then could not find the app again).
 * No website can put its icon there by itself. Chrome on Android lets the page ask with one tap; an iPhone
 * only does it from the Share menu; the browser inside Facebook or Messenger cannot do it at all.
 * main.tsx imports this file first, so Chrome's one-time offer is caught before the workspace loads.
 */
import { inAppBrowser } from './in-app-browser';

/** What this device can do: ask with one tap, follow the phone's own menu, or leave Facebook's browser first. */
export type InstallWay = 'tap' | 'android-menu' | 'iphone-safari' | 'iphone-other' | 'in-app-android' | 'in-app-iphone' | 'none';

export interface Device {
  ua: string;
  /** iPads say they are a Mac; the touch points tell them apart. */
  touchPoints: number;
  /** Chrome offered to install (beforeinstallprompt). */
  offered: boolean;
}

export function installWay({ ua, touchPoints, offered }: Device): InstallWay {
  const iphone = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && touchPoints > 1);
  const android = /Android/i.test(ua);
  if (inAppBrowser(ua)) return iphone ? 'in-app-iphone' : android ? 'in-app-android' : 'none';
  if (offered) return 'tap';
  if (iphone) return /CriOS|FxiOS|EdgiOS|OPiOS|OPT\//i.test(ua) ? 'iphone-other' : 'iphone-safari';
  return android ? 'android-menu' : 'none';
}

interface InstallOffer extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let offer: InstallOffer | null = null;
let installed = false;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((f) => f());

/** For useSyncExternalStore. */
export const onInstallChange = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};
/** A plain string, so React only redraws when it changes. */
export const installState = (): 'installed' | 'offered' | 'waiting' => (installed ? 'installed' : offer ? 'offered' : 'waiting');

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    offer = e as InstallOffer;
    installed = false;
    changed();
  });
  window.addEventListener('appinstalled', () => {
    offer = null;
    installed = true;
    changed();
  });
}

/** Opened from its icon, not in a browser tab. */
export const openedFromIcon = (): boolean =>
  typeof window !== 'undefined' &&
  (!!window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);

/** Shows Chrome's own Install question. Chrome allows one question per offer, so the offer is used up. */
export async function askInstall(): Promise<boolean> {
  const o = offer;
  if (!o) return false;
  offer = null;
  await o.prompt();
  const { outcome } = await o.userChoice;
  if (outcome === 'accepted') installed = true;
  changed();
  return outcome === 'accepted';
}

const KEY = 'armino4-icon-asked';
/** The step opens by itself once per device. Storage blocked: count it as asked, so it can't open every time. */
export function iconAsked(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return true;
  }
}
export function markIconAsked(): void {
  try {
    localStorage.setItem(KEY, '1');
  } catch {
    /* private mode */
  }
}
