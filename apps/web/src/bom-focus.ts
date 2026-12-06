/**
 * "Add your price" from a Sizing card (Billy 2026-12-06): Sizing names the item, the Purchasing list
 * opens on that option and puts the cursor in the item's Unit price box.
 */
let pending: string | null = null;

export const focusBomPrice = (itemId: string) => {
  pending = itemId;
};

/** The item to focus once, then forgotten. */
export const takeBomFocus = (): string | null => {
  const id = pending;
  pending = null;
  return id;
};
