import { describe, expect, it } from 'vitest';
import { installWay } from './install';

const ANDROID = 'Mozilla/5.0 (Linux; Android 14; SM-A155F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15';
const way = (ua: string, offered = false, touchPoints = 5) => installWay({ ua, offered, touchPoints });

describe('how this device gets the app icon', () => {
  it('Android: one tap once Chrome offers it, its menu until then', () => {
    expect(way(ANDROID, true)).toBe('tap');
    expect(way(ANDROID)).toBe('android-menu');
  });
  it('iPhone and iPad: the Share menu', () => {
    expect(way(IPHONE)).toBe('iphone-safari');
    expect(way(IPHONE.replace('Version/26.0', 'CriOS/142.0.0.0'))).toBe('iphone-other');
    expect(way(MAC, false, 5)).toBe('iphone-safari');
  });
  it('inside Facebook or Messenger: leave it first', () => {
    expect(way(ANDROID + ' [FB_IAB/FB4A;FBAV/540.0.0.0;]')).toBe('in-app-android');
    expect(way(IPHONE + ' [FBAN/FBIOS;FBAV/540.0.0.0;]')).toBe('in-app-iphone');
  });
  it('computers: only when the browser offers it', () => {
    expect(way(MAC, false, 0)).toBe('none');
    expect(way('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/142.0.0.0', true, 0)).toBe('tap');
  });
});
