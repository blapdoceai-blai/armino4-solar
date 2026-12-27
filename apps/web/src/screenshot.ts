/** Screenshots attached to a question in Ask ARMINO4: what can be pasted or picked (Billy, 2026-12-27). */

/** Sent as the question when a screenshot is attached with no text. */
export const DEFAULT_SHOT_QUESTION = 'Please look at my screenshot.';

/**
 * The picture on the clipboard, or null. When the clipboard also has text (a copied Excel or Word selection carries
 * both), the text is pasted as usual.
 */
export function pastedImage(data: Pick<DataTransfer, 'files' | 'getData'> | null): File | null {
  if (!data || data.getData('text/plain')) return null;
  return Array.from(data.files).find((f) => f.type.startsWith('image/')) ?? null;
}

/** Why a picked file cannot be attached, in plain words; null when it can. */
export function pictureProblem(file: Pick<File, 'name' | 'type'>): string | null {
  if (file.type.startsWith('image/') || /\.(heic|heif)$/i.test(file.name)) return null;
  return 'Only pictures can be attached (JPG or PNG). For a PDF, take a screenshot of the page.';
}
