/**
 * Development only (npm run dev without Supabase): the built-in supplier lists for the local preview.
 * App.tsx imports this behind import.meta.env.DEV, so the published site never contains it.
 */
import { catalog, offers } from '@armino4/solar-engine';
import { setOffers } from './state';

export function loadDevPrices(): void {
  setOffers([...catalog.PRICES, ...offers.OFFERS]);
}
