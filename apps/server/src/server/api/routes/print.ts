import { isPieceMaterial } from '@repo/utilities/materials';
import {
  calculatePartsPerBar,
  formatRoutingOp,
  routingDepartmentLabel,
} from '@repo/utilities/parts';
import { type Request, Router } from 'express';
import { isValidId } from '../../../database/index.js';
import Departments from '../../../database/lib/department/department_service.js';
import Jobs from '../../../database/lib/job/job_service.js';
import MiscSettings from '../../../database/lib/misc_settings/misc_settings_service.js';
import Part from '../../../database/lib/part/part_model.js';
import Parts from '../../../database/lib/part/part_service.js';
import logger from '../../../logger.js';
import CupsService from '../../../services/cups_service.js';
import {
  buildItemLabel,
  buildJobTravelerPdf,
  buildLocationLabel,
} from '../../../services/image_processor_client.js';
import { getEntityId } from '../../../utilities/entities.js';
import { toImageProcessorUrl } from '../../../utilities/imageProcessorUrl.js';
import HttpError from '../../middleware/httpError.js';
import { narrowKnownDevice, requireKnownDevice } from '../../middleware/knownDevices.js';

const router: Router = Router();

function getRequestOrigin(req: Request) {
  return `${req.protocol}://${req.get('host')}`;
}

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

router.post('/print/location', requireKnownDevice, async (req, res, next) => {
  narrowKnownDevice(req);
  const { loc, pos }: PrintLocationBody = req.body;
  if (!loc || !pos) return next(new HttpError(400, 'loc and pos are required.'));

  try {
    const pdf = await buildLocationLabel({ loc, pos });
    await CupsService.printLocationLabel(pdf.buffer, { loc, pos }).catch((error) => {
      logger.warn(
        `CUPS location print failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="location-label-preview.pdf"');
    res.status(200).send(pdf.buffer);
  } catch (e) {
    next(e);
  }
});

router.post('/print/item', requireKnownDevice, async (req, res, next) => {
  narrowKnownDevice(req);
  const { identifier, description, entity, loc, pos, imageUrl, qrText }: PrintItemBody = req.body;
  if (!identifier || !description || !entity || !loc || !pos || !qrText) {
    return next(
      new HttpError(400, 'identifier, description, entity, loc, pos, and qrText are required.'),
    );
  }

  try {
    const miscSettings = await MiscSettings.get();
    const body: PrintItemBody = {
      identifier,
      description,
      entity,
      loc,
      pos,
      qrText,
      imageUrl: imageUrl ? toImageProcessorUrl(imageUrl, getRequestOrigin(req)) : undefined,
      labelOffsetX: miscSettings.itemLabelOffset.x,
      labelOffsetY: miscSettings.itemLabelOffset.y,
    };
    const pdf = await buildItemLabel(body);
    await CupsService.printAddressLabel(pdf.buffer, body).catch((error) => {
      logger.warn(
        `CUPS part position print failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="part-position-label-preview.pdf"');
    res.status(200).send(pdf.buffer);
  } catch (e) {
    next(e);
  }
});

router.get('/print/jobs/:id/traveler', requireKnownDevice, async (req, res, next) => {
  narrowKnownDevice(req);

  const { id } = req.params;
  if (!isValidId(id)) return next(new HttpError(400, 'Invalid job id'));

  try {
    const job = await Jobs.findById(id);
    if (!job) return next(new HttpError(404, 'Job not found.'));

    const partId = getEntityId(job.part);
    const part =
      partId && isValidId(partId)
        ? ((await Part.findById(partId).populate('material').lean()) as Part | null)
        : null;
    const departmentNameById = await Departments.getNameById();
    const body = buildTravelerRows(job as unknown as Job, part, departmentNameById);

    if (!body.partImageUrl && part) {
      body.partImageUrl = (await Parts.listAssemblyImages())[String(part._id)];
    }

    if (body.partImageUrl) {
      body.partImageUrl = toImageProcessorUrl(body.partImageUrl, getRequestOrigin(req));
    }

    const pdf = await buildJobTravelerPdf(body);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="job-${job.jobNumber}-traveler.pdf"`);
    res.status(200).send(pdf.buffer);
  } catch (e) {
    next(e);
  }
});

export default router;
