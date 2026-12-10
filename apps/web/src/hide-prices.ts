import { useState } from 'react';

/** Per-device "Hide prices" switch on Sizing (Billy 2026-12-10: he shows or sends the screen to clients). */
export const HIDE_PRICES_KEY = 'armino4-hide-sizing-prices';

export function readHiddenPrices(store: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): boolean {
  try {
    return store?.getItem(HIDE_PRICES_KEY) === '1';
  } catch {
    return false;
  }
}

export function writeHiddenPrices(hidden: boolean, store: Pick<Storage, 'setItem' | 'removeItem'> | undefined = globalThis.localStorage) {
  try {
    if (hidden) store?.setItem(HIDE_PRICES_KEY, '1');
    else store?.removeItem(HIDE_PRICES_KEY);
  } catch {
    // private mode / storage off: the switch still works for this visit
  }
}

export function useHiddenPrices(): [boolean, (hidden: boolean) => void] {
  const [hidden, setHidden] = useState(() => readHiddenPrices());
  return [
    hidden,
    (h: boolean) => {
      writeHiddenPrices(h);
      setHidden(h);
    },
  ];
}
