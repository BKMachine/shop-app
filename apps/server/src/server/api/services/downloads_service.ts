import bwipjs from 'bwip-js';

export const ANDROID_APK_PATH = '/downloads/android_app/shop-app.apk';

/**
 * Links Settings > Extras shows as QR codes, so a phone's camera can open them
 * directly. Only these paths, so the route can't be used to encode arbitrary text.
 */
export const QR_LINKS = {
  android_app: ANDROID_APK_PATH,
  photo: '/photo',
} as const;

export function isQrLinkName(value: string): value is keyof typeof QR_LINKS {
  return Object.hasOwn(QR_LINKS, value);
}

/** QR code (SVG, white background so it scans in dark mode too) for the given text. */
export function buildQrSvg(text: string): string {
  return bwipjs.toSVG({
    bcid: 'qrcode',
    text,
    scale: 4,
    paddingwidth: 4,
    paddingheight: 4,
    backgroundcolor: 'FFFFFF',
  });
}

/** The QR code for a named link, in full from `origin`; null for a name that isn't one. */
function qrSvgFor(name: string, origin: string): string | null {
  if (!isQrLinkName(name)) return null;
  return buildQrSvg(new URL(QR_LINKS[name], origin).toString());
}

export default {
  qrSvgFor,
};
