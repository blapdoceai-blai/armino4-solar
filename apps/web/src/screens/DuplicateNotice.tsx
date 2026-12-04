/**
 * Duplicate alert (migration 56) for the "add a product" forms: the same model already in the list, or the
 * same datasheet file already uploaded for another product.
 */
import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { duplicateText, findDuplicates, type DuplicateProduct } from '../cloud/suppliers';

/** The product with the same brand and model code, looked up while typing (null = none or not checked yet). */
export function useSameModel(db: SupabaseClient, brand: string, model: string): DuplicateProduct | null {
  const [same, setSame] = useState<DuplicateProduct | null>(null);
  useEffect(() => {
    setSame(null);
    if (brand.trim().length < 2 || model.trim().length < 3) return;
    let live = true;
    const t = setTimeout(() => {
      findDuplicates(db, brand, model)
        .then((rows) => live && setSame(rows.find((r) => r.match === 'model' || r.match === 'series') ?? null))
        .catch(() => live && setSame(null));
    }, 400);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [db, brand, model]);
  return same;
}

/** "Already in the list" banner with the way forward (add a price, or open it). */
export function SameModelNotice({ same, action, onAction }: { same: DuplicateProduct; action?: string; onAction?: () => void }) {
  return (
    <div className="banner warn small">
      Already in the list: <strong>{duplicateText(same)}</strong>. Please don't add it again.
      {action && onAction && same.match === 'model' && (
        <>
          {' '}
          <button className="link" onClick={onAction}>
            {action}
          </button>
        </>
      )}
    </div>
  );
}

/** "Same datasheet already uploaded" warning, with the choice to add anyway (another model on the same sheet). */
export function SameFileNotice({
  products,
  onAddAnyway,
  busy,
  label = 'Add anyway',
}: {
  products: DuplicateProduct[];
  onAddAnyway: () => void;
  busy?: boolean;
  label?: string;
}) {
  return (
    <div className="banner warn small">
      This datasheet is already uploaded for: <strong>{products.map(duplicateText).join(', ')}</strong>. If your product is one of these, use that one instead.
      If the sheet covers several models and yours is a different one, go ahead.{' '}
      <button className="ghost small" disabled={busy} onClick={onAddAnyway}>
        {label}
      </button>
    </div>
  );
}
