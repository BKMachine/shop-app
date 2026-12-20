import Materials from '../../../database/lib/material/material_service.js';
import { buildHighlightedPdf } from '../../../services/pdfs/pdf_highlight_service.js';
import pdfParserService from '../../../services/pdfs/pdf_parser_service.js';

/** Reads a supplier's price sheet: the prices found, and the PDF with them highlighted. */
async function parsePriceSheet(pdf: Buffer): Promise<ParsePdfResponse> {
  const { parsedResults, previewResults } = await pdfParserService(pdf);
  const highlightedPdfBuffer = await buildHighlightedPdf(pdf, parsedResults);
  return {
    previews: previewResults,
    highlightedPdf: highlightedPdfBuffer ? highlightedPdfBuffer.toString('base64') : null,
  };
}

/** Saves the per-foot prices picked from a price sheet. Gives the materials it changed. */
async function applyCostsPerFoot(
  updates: { materialId: string; costPerFoot: number }[],
  deviceId: string,
) {
  const updated = await Promise.all(
    updates.map(({ materialId, costPerFoot }) =>
      Materials.updateCostPerFoot(materialId, costPerFoot, deviceId),
    ),
  );
  return updated.filter(Boolean);
}

export default {
  parsePriceSheet,
  applyCostsPerFoot,
};
