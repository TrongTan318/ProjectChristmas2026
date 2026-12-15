import { describe, expect, it } from 'vitest';
import { cameraHelp, detectCameraBrowser } from '@/lib/camera-help';

const UA = {
  androidChrome: 'Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  samsung: 'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36',
  androidGoogle: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 GSA/15.48.38.29.arm64',
  iosSafari: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  iosChrome: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
  iosGoogle: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) GSA/345.0.698346236 Mobile/15E148 Safari/604.1',
  ipadDesktopUa: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  winChrome: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  winEdge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
  firefox: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0',
};

describe('detectCameraBrowser', () => {
  it('Android: Chrome, Samsung Internet, ứng dụng Google', () => {
    expect(detectCameraBrowser(UA.androidChrome)).toBe('android-chrome');
    expect(detectCameraBrowser(UA.samsung)).toBe('android-samsung');
    expect(detectCameraBrowser(UA.androidGoogle)).toBe('android-google');
  });
  it('iPhone: Safari, Chrome, ứng dụng Google', () => {
    expect(detectCameraBrowser(UA.iosSafari)).toBe('ios-safari');
    expect(detectCameraBrowser(UA.iosChrome)).toBe('ios-chrome');
    expect(detectCameraBrowser(UA.iosGoogle)).toBe('ios-google');
  });
  it('iPad báo UA máy Mac: nhận ra nhờ màn cảm ứng', () => {
    expect(detectCameraBrowser(UA.ipadDesktopUa, true)).toBe('ios-safari');
    expect(detectCameraBrowser(UA.ipadDesktopUa, false)).toBe('mac-safari');
  });
  it('máy tính: Chrome, Edge, Firefox', () => {
    expect(detectCameraBrowser(UA.winChrome)).toBe('desktop-chrome');
    expect(detectCameraBrowser(UA.winEdge)).toBe('desktop-edge');
    expect(detectCameraBrowser(UA.firefox)).toBe('firefox');
    expect(detectCameraBrowser('')).toBe('other');
  });
});

describe('cameraHelp', () => {
  it('Chrome/Edge máy tính có đường dẫn cài đặt để sao chép; điện thoại thì không', () => {
    expect(cameraHelp('desktop-chrome').settingsUrl).toBe('chrome://settings/content/camera');
    expect(cameraHelp('desktop-edge').settingsUrl).toBe('edge://settings/content/camera');
    expect(cameraHelp('android-chrome').settingsUrl).toBeUndefined();
    expect(cameraHelp('ios-safari').settingsUrl).toBeUndefined();
  });
  it('mọi trình duyệt đều có ít nhất 2 bước', () => {
    for (const b of ['android-chrome', 'android-samsung', 'android-google', 'ios-safari', 'ios-chrome', 'ios-google', 'desktop-chrome', 'desktop-edge', 'mac-safari', 'firefox', 'other'] as const) {
      expect(cameraHelp(b).steps.length).toBeGreaterThanOrEqual(2);
    }
  });
});
