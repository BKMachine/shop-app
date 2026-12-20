import { HttpError } from '@repo/utilities/errors';
import bwipjs from 'bwip-js';
import { createRouter, getRequestOrigin } from '../../context.js';

const router = createRouter();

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

// /api/downloads/android_app/qr.svg, /api/downloads/photo/qr.svg: the full link
// built from the host the PC is browsing on.
router.get('/downloads/:name/qr.svg', (c) => {
  const { name } = c.req.param();
  if (!isQrLinkName(name)) throw new HttpError(404, 'Unknown QR link.');

  const url = new URL(QR_LINKS[name], getRequestOrigin(c)).toString();
  return c.body(buildQrSvg(url), 200, {
    'Content-Type': 'image/svg+xml',
    'Cache-Control': 'no-cache',
  });
});

export default router;
