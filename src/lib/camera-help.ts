/**
 * Hướng dẫn mở lại quyền camera theo trình duyệt. Trang web không được tự mở màn hình cài đặt
 * (chrome://… bị chặn, iOS không cho web mở app Cài đặt) → nhận diện trình duyệt và hiện đúng các bước.
 */

export type CameraBrowser =
  | 'android-chrome'
  | 'android-samsung'
  | 'android-google'
  | 'ios-safari'
  | 'ios-chrome'
  | 'ios-google'
  | 'desktop-chrome'
  | 'desktop-edge'
  | 'mac-safari'
  | 'firefox'
  | 'other';

/** `touchMac`: iPad đời mới báo UA là "Macintosh" nhưng có màn cảm ứng (navigator.maxTouchPoints > 1). */
export function detectCameraBrowser(userAgent: string, touchMac = false): CameraBrowser {
  const ua = userAgent;
  const ios = /iPhone|iPad|iPod/i.test(ua) || (touchMac && /Macintosh/i.test(ua));
  if (ios) {
    if (/CriOS/i.test(ua)) return 'ios-chrome';
    if (/GSA\//i.test(ua)) return 'ios-google';
    if (/FxiOS|EdgiOS|OPiOS/i.test(ua)) return 'other';
    return 'ios-safari';
  }
  if (/Android/i.test(ua)) {
    if (/GSA\//i.test(ua)) return 'android-google';
    if (/SamsungBrowser/i.test(ua)) return 'android-samsung';
    if (/Firefox/i.test(ua)) return 'firefox';
    if (/Chrome/i.test(ua)) return 'android-chrome';
    return 'other';
  }
  if (/Firefox/i.test(ua)) return 'firefox';
  if (/Edg\//i.test(ua)) return 'desktop-edge';
  if (/Chrome|Chromium/i.test(ua)) return 'desktop-chrome';
  if (/Macintosh/i.test(ua) && /Safari/i.test(ua)) return 'mac-safari';
  return 'other';
}

export interface CameraHelp {
  browser: string;
  steps: string[];
  /** Đường dẫn cài đặt để sao chép rồi dán vào thanh địa chỉ (web không tự mở được). */
  settingsUrl?: string;
  /** Sau khi cho phép phải tải lại trang (trình duyệt không báo đổi quyền cho trang đang mở). */
  reload?: boolean;
}

export function cameraHelp(browser: CameraBrowser): CameraHelp {
  switch (browser) {
    case 'android-chrome':
      return {
        browser: 'Chrome trên Android',
        steps: [
          'Bấm biểu tượng ⓘ hoặc 🔒 (bên trái địa chỉ web, trên cùng màn hình).',
          'Chọn "Quyền" (hoặc "Cài đặt trang web").',
          'Bấm "Máy ảnh" → chọn "Cho phép".',
          'Quay lại trang này, bấm "Thử lại camera".',
        ],
      };
    case 'android-samsung':
      return {
        browser: 'Samsung Internet',
        steps: [
          'Bấm biểu tượng 🔒 bên trái địa chỉ web.',
          'Chọn "Quyền" → "Máy ảnh" → "Cho phép".',
          'Nếu vẫn không được: Cài đặt điện thoại → Ứng dụng → Samsung Internet → Quyền → Máy ảnh → Cho phép.',
          'Quay lại trang này, bấm "Thử lại camera".',
        ],
      };
    case 'android-google':
      return {
        browser: 'Ứng dụng Google trên Android',
        steps: [
          'Mở Cài đặt điện thoại → Ứng dụng → Google → Quyền → Máy ảnh → "Cho phép khi dùng ứng dụng".',
          'Quay lại trang này, bấm "Thử lại camera".',
          'Vẫn không được: bấm ⋮ → "Mở bằng Chrome" rồi làm theo hướng dẫn cho Chrome.',
        ],
      };
    case 'ios-safari':
      return {
        browser: 'Safari trên iPhone / iPad',
        steps: [
          'Bấm "aA" (hoặc biểu tượng ☰) bên trái thanh địa chỉ.',
          'Chọn "Cài đặt trang web" → "Máy ảnh" → "Cho phép".',
          'Không thấy mục đó: mở ứng dụng Cài đặt → Safari → Máy ảnh → chọn "Hỏi" hoặc "Cho phép".',
          'Quay lại Safari, tải lại trang rồi bấm "Bật camera".',
        ],
        reload: true,
      };
    case 'ios-chrome':
      return {
        browser: 'Chrome trên iPhone / iPad',
        steps: [
          'Mở ứng dụng Cài đặt của iPhone → kéo xuống chọn "Chrome".',
          'Bật công tắc "Máy ảnh".',
          'Quay lại Chrome, tải lại trang rồi bấm "Bật camera" → chọn "Cho phép".',
        ],
        reload: true,
      };
    case 'ios-google':
      return {
        browser: 'Ứng dụng Google trên iPhone / iPad',
        steps: [
          'Mở ứng dụng Cài đặt của iPhone → kéo xuống chọn "Google".',
          'Bật công tắc "Máy ảnh".',
          'Quay lại ứng dụng Google, tải lại trang rồi bấm "Bật camera" → chọn "Cho phép".',
          'Vẫn không được: mở trang này bằng Safari.',
        ],
        reload: true,
      };
    case 'desktop-chrome':
      return {
        browser: 'Chrome trên máy tính',
        steps: [
          'Bấm biểu tượng 🔒 / ⚙ bên trái địa chỉ web.',
          'Bật "Máy ảnh" (hoặc chọn "Cho phép").',
          'Tải lại trang rồi bấm "Bật camera".',
          'Cách khác: sao chép đường dẫn bên dưới, dán vào thanh địa chỉ, xóa trang này khỏi danh sách "Không được phép dùng máy ảnh".',
        ],
        settingsUrl: 'chrome://settings/content/camera',
        reload: true,
      };
    case 'desktop-edge':
      return {
        browser: 'Microsoft Edge',
        steps: [
          'Bấm biểu tượng 🔒 bên trái địa chỉ web → "Quyền cho trang web này".',
          'Máy ảnh → "Cho phép".',
          'Tải lại trang rồi bấm "Bật camera".',
          'Cách khác: sao chép đường dẫn bên dưới, dán vào thanh địa chỉ.',
        ],
        settingsUrl: 'edge://settings/content/camera',
        reload: true,
      };
    case 'mac-safari':
      return {
        browser: 'Safari trên Mac',
        steps: [
          'Menu Safari → "Cài đặt cho trang web này…" (hoặc Safari → Cài đặt → Trang web → Máy ảnh).',
          'Máy ảnh → "Cho phép".',
          'Tải lại trang rồi bấm "Bật camera".',
        ],
        reload: true,
      };
    case 'firefox':
      return {
        browser: 'Firefox',
        steps: [
          'Bấm biểu tượng máy ảnh gạch chéo / 🔒 bên trái địa chỉ web.',
          'Bỏ chặn "Dùng máy ảnh" (bấm ✕ cạnh "Đã chặn tạm thời").',
          'Tải lại trang rồi bấm "Bật camera".',
        ],
        reload: true,
      };
    default:
      return {
        browser: 'Trình duyệt này',
        steps: [
          'Tìm biểu tượng 🔒 / ⓘ cạnh địa chỉ web, mở phần quyền của trang và cho phép Máy ảnh.',
          'Không có: vào Cài đặt điện thoại → Ứng dụng → trình duyệt đang dùng → Quyền → Máy ảnh → Cho phép.',
          'Tải lại trang rồi bấm "Bật camera". Vẫn không được: mở trang bằng Chrome (Android) hoặc Safari (iPhone).',
        ],
        reload: true,
      };
  }
}
