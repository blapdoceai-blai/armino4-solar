/**
 * The short menu (Billy, 27 Dec 2026: the app is too crowded for a new installer). The pages of the main job,
 * bill to quote, always show; every other page sits under More, in its old section.
 */
export const MAIN_PAGES: readonly string[] = ['clients', 'setup', 'sizing', 'checks', 'bom', 'quote'];

export interface MenuSplit<T> {
  main: T[];
  more: T[];
}

/**
 * `clientOpen`: before a client is open the main pages are only Get started and Clients. With one open, Get started
 * moves under More. Crew keep their own short list with nothing folded.
 */
export function splitMenu<T extends { id: string }>(tabs: T[], opts: { clientOpen: boolean; crew: boolean }): MenuSplit<T> {
  if (opts.crew) return { main: tabs, more: [] };
  const isMain = (t: T) => MAIN_PAGES.includes(t.id) || (t.id === 'start' && !opts.clientOpen);
  return { main: tabs.filter(isMain), more: tabs.filter((t) => !isMain(t)) };
}

const KEY = 'armino4-menu-more';

/** More stays the way this person left it on this device; closed at first. */
export function readMoreOpen(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export function writeMoreOpen(open: boolean): void {
  try {
    localStorage.setItem(KEY, open ? '1' : '0');
  } catch {
    /* private mode */
  }
}
