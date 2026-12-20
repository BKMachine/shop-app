import { HttpError } from '@repo/utilities/errors';
import { createRouter, getRequestOrigin } from '../../context.js';
import Downloads from '../services/downloads_service.js';

const router = createRouter();

// /api/downloads/android_app/qr.svg, /api/downloads/photo/qr.svg: the full link
// built from the host the PC is browsing on.
router.get('/downloads/:name/qr.svg', (c) => {
  const svg = Downloads.qrSvgFor(c.req.param('name'), getRequestOrigin(c));
  if (!svg) throw new HttpError(404, 'Unknown QR link.');

  return c.body(svg, 200, {
    'Content-Type': 'image/svg+xml',
    'Cache-Control': 'no-cache',
  });
});

export default router;
