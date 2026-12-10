/**
 * The URL the image processor should fetch an image from. The app's own images go through
 * INTERNAL_URL when it is set, as the production container can't connect to BASE_URL. Without it
 * they use BASE_URL: in dev, part images are only served through the Vite proxy there. Images on
 * other sites keep their URL.
 */
export function toImageProcessorUrl(imageUrl: string, requestOrigin: string): string {
  const baseUrl = process.env.BASE_URL?.trim() || requestOrigin;
  const internalUrl = process.env.INTERNAL_URL?.trim();
  const url = new URL(imageUrl, baseUrl);

  if (!internalUrl || url.origin !== new URL(baseUrl).origin) return url.toString();
  return new URL(`${url.pathname}${url.search}`, internalUrl).toString();
}
