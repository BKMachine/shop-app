import fs from 'node:fs';
import path from 'node:path';

const dataDir = path.join(process.cwd(), 'data');
export const imageDir = path.join(dataDir, 'images');
export const documentDir = path.join(dataDir, 'documents');

export const tempDir = path.join(imageDir, 'temp');
const toolsDir = path.join(imageDir, 'tools');
const partsDir = path.join(imageDir, 'parts');
const customerDir = path.join(imageDir, 'customers');
const vendorDir = path.join(imageDir, 'vendors');
const supplierDir = path.join(imageDir, 'suppliers');

const partsDocumentDir = path.join(documentDir, 'parts');

for (const dir of [
  dataDir,
  imageDir,
  documentDir,
  tempDir,
  toolsDir,
  partsDir,
  partsDocumentDir,
  customerDir,
  vendorDir,
  supplierDir,
]) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}
