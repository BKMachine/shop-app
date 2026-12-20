import { HttpError } from '@repo/utilities/errors';
import { isPieceMaterial } from '@repo/utilities/materials';
import {
  calculatePartsPerBar,
  formatRoutingOp,
  routingDepartmentLabel,
} from '@repo/utilities/parts';
import { isValidId } from '../../../database/index.js';
import Departments from '../../../database/lib/department/department_service.js';
import Jobs from '../../../database/lib/job/job_service.js';
import MiscSettings from '../../../database/lib/misc_settings/misc_settings_service.js';
import Parts from '../../../database/lib/part/part_service.js';
import PrinterService from '../../../database/lib/printer/printer_service.js';
import logger from '../../../logger.js';
import CupsService from '../../../services/cups_service.js';
import {
  buildItemLabel,
  buildJobTravelerPdf,
  buildLocationLabel,
} from '../../../services/image_processor_client.js';
import { IppError, printPdf } from '../../../services/ipp_service.js';
import { buildPhotoPdf, UnsupportedImageError } from '../../../services/photo_print_service.js';
import { getEntityId } from '../../../utilities/entities.js';
import { toImageProcessorUrl } from '../../../utilities/imageProcessorUrl.js';

function formatTravelerDate(value: string | Date | null | undefined) {
  if (!value) return '';

  if (typeof value === 'string') {
    const match = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (match) {
      return `${Number(match[2])}/${Number(match[3])}/${match[1]}`;
    }
  }

  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getUTCMonth() + 1}/${date.getUTCDate()}/${date.getUTCFullYear()}`;
}

function priorityLabel(priority: JobPriority | undefined) {
  if (priority === 'rush') return 'Rush';
  if (priority === 'low') return 'Low';
  return 'Normal';
}

function normalizeTravelerText(value: string) {
  return value
    .replaceAll('⌀', ' dia ')
    .replaceAll('Ø', ' dia ')
    .replaceAll('ø', ' dia ')
    .replace(/\s+/g, ' ')
    .trim();
}

function resolvePartMaterial(part: Part | null) {
  if (!part || typeof part.material === 'string') return null;
  return part.material ?? null;
}

function materialSummary(part: Part | null) {
  if (!part) return '';

  const material = resolvePartMaterial(part);
  const description = material
    ? normalizeTravelerText(
        isPieceMaterial(material)
          ? material.description
          : [material.materialType, material.description].filter(Boolean).join(' - '),
      )
    : '';

  if (!part.customerSuppliedMaterial) return description;
  return description ? `${description} (Customer Supplied)` : 'Customer Supplied';
}

function getBlanksPerPart(part: Part | null) {
  if (!part) return 1;
  if (part.materialCutType === 'bars' && !isPieceMaterial(resolvePartMaterial(part))) return 1;
  return Math.max(1, Number(part.blanksPerPart) || 1);
}

function cutTypeLabel(part: Part | null) {
  if (!part || isPieceMaterial(resolvePartMaterial(part))) return '';
  return part.materialCutType === 'bars' ? 'Bars' : 'Blanks';
}

function materialLengthLabel(part: Part | null) {
  if (!part?.materialLength || isPieceMaterial(resolvePartMaterial(part))) return '';
  if (part.materialCutType === 'bars') return String(part.materialLength);

  const blanksPerPart = getBlanksPerPart(part);
  if (blanksPerPart <= 1) return String(part.materialLength);

  return `${part.materialLength} / blank, ${blanksPerPart} blanks / part`;
}

function estimatedMaterialUsage(job: Job, part: Part | null) {
  const material = resolvePartMaterial(part);
  if (!part || !material) return '';

  const qty = Math.max(1, Number(job.qty) || 1);
  const blanksPerPart = getBlanksPerPart(part);

  if (isPieceMaterial(material)) {
    const totalPieces = qty * blanksPerPart;
    return `${totalPieces} ${totalPieces === 1 ? 'piece' : 'pieces'}`;
  }

  const fullBarLength = Number(material.length) || 0;
  const partsPerBar = calculatePartsPerBar(part, fullBarLength);

  if (!partsPerBar) return '';

  if (part.materialCutType === 'bars') {
    return `${(qty / partsPerBar).toFixed(1)} bars`;
  }

  const totalBlanks = qty * blanksPerPart;
  return `${(totalBlanks / partsPerBar).toFixed(1)} bars (${totalBlanks} blanks)`;
}

function buildTravelerRouting(
  part: Part | null,
  departmentNameById: ReadonlyMap<string, string>,
): PrintJobTravelerRoutingOp[] | undefined {
  const routing = part?.routing ?? [];
  if (!routing.length) return undefined;

  return routing.map((operation) => ({
    op: formatRoutingOp(operation.op),
    operation: normalizeTravelerText(operation.operation || ''),
    department: routingDepartmentLabel(operation.department, departmentNameById),
  }));
}

function buildTravelerRows(
  job: Job,
  part: Part | null,
  departmentNameById: ReadonlyMap<string, string> = new Map(),
): PrintJobTravelerBody {
  const customer = typeof job.customer === 'string' ? null : job.customer;
  const jobPart = typeof job.part === 'string' ? null : job.part;
  const resolvedPart = part ?? jobPart;
  const resolvedPartNumber = resolvedPart?.part?.trim() || job.partNumber || '';
  const resolvedPartDescription = resolvedPart?.description?.trim() || job.partDescription || '';
  const resolvedPartRevision = resolvedPart?.revision?.trim() || job.partRevision || '';

  const jobDetails: PrintJobTravelerRow[] = [
    { label: 'Customer', value: job.customerName || customer?.name || '' },
    { label: 'Part', value: resolvedPartNumber },
    { label: 'Description', value: resolvedPartDescription },
    { label: 'Revision', value: resolvedPartRevision },
    { label: 'Qty', value: String(Math.max(1, Number(job.qty) || 1)) },
    { label: 'Priority', value: priorityLabel(job.priority) },
    { label: 'Due', value: formatTravelerDate(job.dueDate) },
    { label: 'PO', value: job.customerPo || '' },
  ].filter((row) => row.value);

  const isPiece = isPieceMaterial(resolvePartMaterial(resolvedPart));
  const partDetails: PrintJobTravelerRow[] = [
    { label: 'Material', value: materialSummary(resolvedPart) },
    { label: 'Cut Type', value: cutTypeLabel(resolvedPart) },
    {
      label: 'Material Length',
      value: materialLengthLabel(resolvedPart),
    },
    {
      label: 'Bar Length',
      value: resolvedPart?.barLength && !isPiece ? String(resolvedPart.barLength) : '',
    },
    {
      label: 'Remnant Length',
      value: resolvedPart?.remnantLength && !isPiece ? String(resolvedPart.remnantLength) : '',
    },
    { label: 'Estimated Material', value: estimatedMaterialUsage(job, resolvedPart) },
    { label: 'Location', value: resolvedPart?.location || '' },
    { label: 'Position', value: resolvedPart?.position || '' },
  ].filter((row) => row.value);
  const shipmentPlan = (job.shipmentSchedule ?? [])
    .map((shipment) => ({
      shipDate: formatTravelerDate(shipment.shipDate),
      qty: String(Math.max(1, Number(shipment.qty) || 1)),
      po: shipment.po?.trim() || '',
      lineId: shipment.lineId?.trim() || '',
    }))
    .filter((shipment) => shipment.shipDate);
  const fallbackShipmentDate = formatTravelerDate(job.dueDate);
  const travelerShipmentPlan = shipmentPlan.length
    ? shipmentPlan
    : fallbackShipmentDate
      ? [
          {
            shipDate: fallbackShipmentDate,
            qty: String(Math.max(1, Number(job.qty) || 1)),
            po: job.customerPo?.trim() || '',
          },
        ]
      : undefined;

  return {
    jobNumber: job.jobNumber,
    barcodeText: `bk-job:${job._id}`,
    partImageUrl: resolvedPart?.img?.trim() || undefined,
    jobDetails,
    partDetails,
    shipmentPlan: travelerShipmentPlan,
    routing: buildTravelerRouting(resolvedPart, departmentNameById),
    operatorNotes: job.notes || '',
  };
}

/** Builds a location label and sends it to the label printer. Gives the PDF for a preview. */
async function printLocationLabel(label: PrintLocationBody): Promise<Buffer> {
  const pdf = await buildLocationLabel(label);
  await CupsService.printLocationLabel(pdf.buffer, label).catch((error) => {
    logger.warn(
      `CUPS location print failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  });
  return pdf.buffer;
}

/**
 * Builds an item label, offset as the shop's settings say, and sends it to the label printer.
 * `origin` is the address the client used, which a relative image URL is resolved against.
 */
async function printItemLabel(
  label: Omit<PrintItemBody, 'labelOffsetX' | 'labelOffsetY'>,
  origin: string,
): Promise<Buffer> {
  const miscSettings = await MiscSettings.get();
  const body: PrintItemBody = {
    ...label,
    imageUrl: label.imageUrl ? toImageProcessorUrl(label.imageUrl, origin) : undefined,
    labelOffsetX: miscSettings.itemLabelOffset.x,
    labelOffsetY: miscSettings.itemLabelOffset.y,
  };
  const pdf = await buildItemLabel(body);
  await CupsService.printAddressLabel(pdf.buffer, body).catch((error) => {
    logger.warn(
      `CUPS part position print failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  });
  return pdf.buffer;
}

/** A job's traveler as a PDF, or null when there is no such job. */
async function buildJobTraveler(
  jobId: string,
  origin: string,
): Promise<{ pdf: Buffer; jobNumber: number } | null> {
  const job = await Jobs.findById(jobId);
  if (!job) return null;

  const partId = getEntityId(job.part);
  const part = partId && isValidId(partId) ? await Parts.findById(partId) : null;
  const departmentNameById = await Departments.getNameById();
  const body = buildTravelerRows(job as unknown as Job, part, departmentNameById);

  if (!body.partImageUrl && part) {
    body.partImageUrl = (await Parts.listAssemblyImages())[String(part._id)];
  }

  if (body.partImageUrl) {
    body.partImageUrl = toImageProcessorUrl(body.partImageUrl, origin);
  }

  const pdf = await buildJobTravelerPdf(body);
  return { pdf: pdf.buffer, jobNumber: job.jobNumber };
}

/**
 * Prints a photo on a network printer, with its caption and capture time under it. Null when
 * there is no such printer.
 */
async function printPhoto(
  printerId: string,
  photo: { image: Buffer; caption?: string; timestamp: string },
  deviceName: string,
): Promise<{ printer: string; jobId: number | null } | null> {
  const printer = await PrinterService.findById(printerId);
  if (!printer) return null;

  try {
    const pdf = await buildPhotoPdf(photo);
    const result = await printPdf(printer.hostname, pdf, {
      jobName: photo.caption ? `Photo - ${photo.caption}` : 'Photo',
      userName: deviceName,
    });

    logger.info(`Photo printed on ${printer.name} (${printer.hostname}) for device ${deviceName}`);
    return { printer: printer.name, jobId: result.jobId };
  } catch (e) {
    if (e instanceof UnsupportedImageError) throw new HttpError(415, e.message);
    if (e instanceof IppError) {
      logger.warn(`Photo print failed: ${e.message}`);
      throw new HttpError(502, e.message, { expose: true });
    }
    throw e;
  }
}

export default {
  printLocationLabel,
  printItemLabel,
  buildJobTraveler,
  printPhoto,
};
