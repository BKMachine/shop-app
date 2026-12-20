import { HttpError } from '@repo/utilities/errors';
import type { MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';

/** A file sent in a multipart form, read into memory: the fields routes used from multer. */
export type UploadedFile = {
  buffer: Buffer;
  /** The file's name on the client. */
  originalname: string;
  /** The type the client gave the part, such as image/png. */
  mimetype: string;
  size: number;
};

export type Upload = {
  /** The file sent in the field asked for, if one was. */
  file: UploadedFile | undefined;
  /** The form's text fields. */
  fields: Record<string, string>;
};

export const MB = 1024 * 1024;

/** Room in a multipart body for the boundaries, part headers and text fields around the file. */
const MULTIPART_OVERHEAD_BYTES = MB;

/**
 * Reads a multipart form with (at most) one file in `field` into `c.var.upload`, like multer's
 * `upload.single(field)`. A file over `maxFileBytes` is refused with 413, before the body is read
 * whenever its length says it can't fit.
 */
export function singleFile(
  field: string,
  options: { maxFileBytes: number; tooLargeMessage?: string },
): MiddlewareHandler<{ Variables: { upload: Upload } }> {
  const tooLarge = () =>
    new HttpError(413, options.tooLargeMessage ?? 'Upload too large', { expose: true });
  const limit = bodyLimit({
    maxSize: options.maxFileBytes + MULTIPART_OVERHEAD_BYTES,
    onError: () => {
      throw tooLarge();
    },
  });

  return (c, next) =>
    limit(c, async () => {
      const form = await c.req.parseBody();
      const fields: Record<string, string> = {};
      for (const [key, value] of Object.entries(form)) {
        if (typeof value === 'string') fields[key] = value;
      }

      const part = form[field];
      let file: UploadedFile | undefined;
      if (part instanceof File) {
        if (part.size > options.maxFileBytes) throw tooLarge();
        file = {
          buffer: Buffer.from(await part.arrayBuffer()),
          originalname: part.name,
          mimetype: part.type,
          size: part.size,
        };
      }

      c.set('upload', { file, fields });
      await next();
    });
}
