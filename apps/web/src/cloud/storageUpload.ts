/**
 * File uploads with one plain answer when the file store has a hiccup.
 * Supabase Storage sits behind Cloudflare: now and then an upload comes back 502/503/504 or 520–524 with an
 * HTML page instead of JSON, and storage-js shows that as "HTTP 520 error". Those are passing faults on the
 * server side, so the upload is tried again (up to 3 tries). If a retry finds the file already there, the
 * earlier try did land, which counts as uploaded. Anything else (no permission, bucket missing, too big) is
 * returned as is on the first try.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

type Body = Parameters<ReturnType<SupabaseClient['storage']['from']>['upload']>[1];

/** Status codes that mean the file store or its gateway failed, not the file or the person. */
export const isPassingStorageFault = (status: number | undefined): boolean =>
  status != null && (status === 500 || status === 502 || status === 503 || status === 504 || (status >= 520 && status <= 527));

export const STORE_BUSY_MESSAGE =
  'The file store did not answer (a passing server fault, not your file). Nothing was read or charged. Try again in a minute.';

const statusOf = (e: unknown): number | undefined => {
  const s = (e as { status?: unknown } | null)?.status;
  return typeof s === 'number' ? s : typeof s === 'string' && /^\d+$/.test(s) ? Number(s) : undefined;
};
const alreadyThere = (e: unknown) => statusOf(e) === 409 || /already exists|duplicate/i.test(String((e as { message?: unknown })?.message ?? ''));
/** No answer at all (dropped connection): storage-js gives no status. */
const noAnswer = (e: unknown) => statusOf(e) == null && /fetch|network|load failed/i.test(String((e as { message?: unknown })?.message ?? ''));

export async function uploadFile(
  db: SupabaseClient,
  bucket: string,
  path: string,
  body: Body,
  contentType: string,
  opts: { tries?: number; waitMs?: (attempt: number) => number } = {},
): Promise<{ error: { message: string; status?: number } | null }> {
  const tries = opts.tries ?? 3;
  const waitMs = opts.waitMs ?? ((n: number) => 1000 * 2 ** (n - 1));
  for (let attempt = 1; ; attempt++) {
    const { error } = await db.storage.from(bucket).upload(path, body, { contentType, upsert: false });
    if (!error) return { error: null };
    // A retry that finds the file: the earlier try landed after all.
    if (attempt > 1 && alreadyThere(error)) return { error: null };
    const passing = isPassingStorageFault(statusOf(error)) || noAnswer(error);
    if (!passing) return { error: { message: error.message, status: statusOf(error) } };
    if (attempt >= tries) return { error: { message: STORE_BUSY_MESSAGE, status: statusOf(error) } };
    await new Promise((r) => setTimeout(r, waitMs(attempt)));
  }
}
