/**
 * Links opened from Messenger, Facebook, Instagram, TikTok and similar apps open in the app's own browser.
 * Those browsers can let the camera take a photo and then never send the upload (2026-12-10: a bill photo
 * on a new trial account never reached the file store, so Read bill seemed to do nothing).
 * This names the app so the installer can be told to open the page in Chrome or Safari instead.
 */
const APPS: [RegExp, string][] = [
  [/\bMessenger\b|\bOrca-Android\b|FB_IAB\/MESSENGER|\bFBAN\/Messenger/i, 'Messenger'],
  [/\bInstagram\b/i, 'Instagram'],
  [/\bFBAN\/|\bFBAV\/|\bFB_IAB\b|\bFBIOS\b/i, 'Facebook'],
  [/\bmusical_ly\b|\bBytedanceWebview\b|\bTikTok\b/i, 'TikTok'],
  [/\bLine\//i, 'LINE'],
  [/\bMicroMessenger\b/i, 'WeChat'],
  [/\bViber\b/i, 'Viber'],
];

/** The app whose built-in browser this page is running in, or null for a normal browser. */
export function inAppBrowser(userAgent: string): string | null {
  for (const [re, name] of APPS) if (re.test(userAgent)) return name;
  return null;
}

/** Android: a link that asks Android to open this page in Chrome. Null elsewhere (iPhone has no such link). */
export function openInChromeHref(userAgent: string, href: string): string | null {
  if (!/Android/i.test(userAgent)) return null;
  const m = /^https:\/\/(.+)$/.exec(href);
  return m ? `intent://${m[1]}#Intent;scheme=https;package=com.android.chrome;end` : null;
}
