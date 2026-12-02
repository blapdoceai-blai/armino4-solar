/**
 * Phone-camera bill photos: turn upright, shrink, and check for blur/darkness before upload.
 * The pure checks (sharpness, brightness, issues) are unit-tested; preparePhoto needs a browser canvas.
 */

/** Long side of the JPEG that is uploaded. Big enough for the chart labels ("1.1k"), small enough to upload on mobile data. */
export const UPLOAD_MAX_SIDE = 2400;
export const UPLOAD_QUALITY = 0.85;
/** Long side used for the blur/brightness check, so the score does not depend on the camera's resolution. */
export const CHECK_SIDE = 1000;
/**
 * Variance of the Laplacian at CHECK_SIDE. Calibrated on the Nov 2026 Meralco photos (page 1: 621, page 2: 341;
 * a 1 px blur gives 34–62 and is still readable, a 2 px blur gives 5–7 and is not).
 */
export const BLUR_MIN = 15;
/** Mean grey level (0–255) below which the photo is too dark to read reliably. */
export const DARK_MAX = 60;
/** Shorter side (px) below which the text is too small to read. */
export const MIN_SHORT_SIDE = 600;

export function fitWithin(w: number, h: number, max: number): { w: number; h: number } {
  const s = Math.min(1, max / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) };
}

/** RGBA pixels to luma (Rec. 601). */
export function toGray(rgba: ArrayLike<number>, w: number, h: number): Float32Array {
  const g = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) g[i] = 0.299 * rgba[i * 4]! + 0.587 * rgba[i * 4 + 1]! + 0.114 * rgba[i * 4 + 2]!;
  return g;
}

/** Variance of the 4-neighbour Laplacian: high for sharp text edges, near zero when blurred. */
export function sharpness(gray: ArrayLike<number>, w: number, h: number): number {
  if (w < 3 || h < 3) return 0;
  let sum = 0;
  let sq = 0;
  let n = 0;
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const v = gray[i - 1]! + gray[i + 1]! + gray[i - w]! + gray[i + w]! - 4 * gray[i]!;
      sum += v;
      sq += v * v;
      n++;
    }
  const mean = sum / n;
  return sq / n - mean * mean;
}

export function brightness(gray: ArrayLike<number>): number {
  let s = 0;
  for (let i = 0; i < gray.length; i++) s += gray[i]!;
  return gray.length ? s / gray.length : 0;
}

export interface PhotoCheck {
  sharpness: number;
  brightness: number;
  width: number;
  height: number;
}

/** Plain-language reasons to retake; empty when the photo looks fine. */
export function photoIssues(c: PhotoCheck): string[] {
  const out: string[] = [];
  if (c.sharpness < BLUR_MIN) out.push('Looks blurry. Hold the phone steady, tap the bill on the screen to focus, then retake.');
  if (c.brightness < DARK_MAX) out.push('Too dark. Retake in better light or turn on the flash.');
  if (Math.min(c.width, c.height) < MIN_SHORT_SIDE) out.push('Too small to read. Retake closer, with the page filling the screen.');
  return out;
}

export interface PreparedPhoto {
  file: File;
  issues: string[];
  /** Object URL for the thumbnail (images only); revoke when the photo is removed. */
  previewUrl: string | null;
}

const READABLE = /^image\/(jpeg|png|webp|gif|heic|heif)$/i;

/**
 * Turns a phone photo upright (EXIF orientation), shrinks it to UPLOAD_MAX_SIDE as JPEG, and checks it.
 * PDFs and anything the browser cannot draw are passed through unchanged (the server still checks type and size).
 */
export async function preparePhoto(file: File): Promise<PreparedPhoto> {
  const isImage = READABLE.test(file.type) || /\.(heic|heif)$/i.test(file.name);
  if (!isImage || typeof createImageBitmap !== 'function' || typeof document === 'undefined') return { file, issues: [], previewUrl: null };

  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    if (/heic|heif/i.test(file.type) || /\.(heic|heif)$/i.test(file.name))
      throw new Error(`${file.name}: this browser cannot open HEIC photos. Use "Take photo", or set the camera to "Most Compatible" (JPG).`);
    return { file, issues: [], previewUrl: URL.createObjectURL(file) };
  }

  try {
    // Check at a fixed size.
    const c = fitWithin(bmp.width, bmp.height, CHECK_SIDE);
    const check = document.createElement('canvas');
    check.width = c.w;
    check.height = c.h;
    const cx = check.getContext('2d', { willReadFrequently: true });
    let issues: string[] = [];
    if (cx) {
      cx.drawImage(bmp, 0, 0, c.w, c.h);
      const gray = toGray(cx.getImageData(0, 0, c.w, c.h).data, c.w, c.h);
      issues = photoIssues({ sharpness: sharpness(gray, c.w, c.h), brightness: brightness(gray), width: bmp.width, height: bmp.height });
    }

    // Upload copy: upright, at most UPLOAD_MAX_SIDE, JPEG.
    const u = fitWithin(bmp.width, bmp.height, UPLOAD_MAX_SIDE);
    const out = document.createElement('canvas');
    out.width = u.w;
    out.height = u.h;
    const ox = out.getContext('2d');
    if (!ox) return { file, issues, previewUrl: URL.createObjectURL(file) };
    ox.fillStyle = '#fff'; // transparent PNGs become white, not black
    ox.fillRect(0, 0, u.w, u.h);
    ox.drawImage(bmp, 0, 0, u.w, u.h);
    const blob = await new Promise<Blob | null>((res) => out.toBlob(res, 'image/jpeg', UPLOAD_QUALITY));
    if (!blob) return { file, issues, previewUrl: URL.createObjectURL(file) };
    // Always the re-encoded copy: it is upright even where the reader would ignore the EXIF rotation tag.
    const name = (file.name.replace(/\.[^.]+$/, '') || 'bill') + '.jpg';
    const f = new File([blob], name, { type: 'image/jpeg', lastModified: Date.now() });
    return { file: f, issues, previewUrl: URL.createObjectURL(f) };
  } finally {
    bmp.close();
  }
}
