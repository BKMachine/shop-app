import { Router } from 'express';
import SMTPService from '../../services/smtp_service.js';
import { SERVER_VERSION } from '../../version.js';
import AuditRoutes from './routes/audits.js';
import CustomerRoutes from './routes/customers.js';
import DepartmentRoutes from './routes/departments.js';
import DeviceRoutes from './routes/devices.js';
import DocumentRoutes from './routes/documents.js';
import DownloadRoutes from './routes/downloads.js';
import ImageRoutes from './routes/images.js';
import JobRoutes from './routes/jobs.js';
import MachineRoutes from './routes/machines.js';
import MaterialRoutes from './routes/materials.js';
import MiscSettingsRoutes from './routes/misc_settings.js';
import PartNoteRoutes from './routes/part_notes.js';
import PartRoutes from './routes/parts.js';
import PresenceDeviceRoutes from './routes/presence_devices.js';
import PresencePeopleRoutes from './routes/presence_people.js';
import PresencePlacementRoutes from './routes/presence_placements.js';
import PrintRoutes from './routes/print.js';
import PrinterRoutes from './routes/printers.js';
import ReportRoutes from './routes/reports.js';
import ReviewRoutes from './routes/reviews.js';
import ScheduleRoutes from './routes/schedule.js';
import ShipmentRoutes from './routes/shipments.js';
import ShipperRoutes from './routes/shippers.js';
import SupplierRoutes from './routes/suppliers.js';
import ToolCategoryRoutes from './routes/tool_categories.js';
import ToolRoutes from './routes/tools.js';
import VendorRoutes from './routes/vendors.js';

const router: Router = Router();

router.get('/', (_req, res, _next) => {
  res.status(200).json({ message: 'Welcome to the API' });
});

// Pages now get the version over the websocket; this stays for pages loaded before that.
router.get('/version', (_req, res, next) => {
  try {
    res.status(200).send(SERVER_VERSION);
  } catch (e) {
    next(e);
  }
});

router.use(CustomerRoutes);
router.use(DepartmentRoutes);
router.use(SupplierRoutes);
router.use(VendorRoutes);
router.use(ToolCategoryRoutes);
router.use(ToolRoutes);
router.use(AuditRoutes);
router.use(PrintRoutes);
router.use(PrinterRoutes);
router.use(PartRoutes);
router.use(PartNoteRoutes);
router.use(JobRoutes);
router.use(MachineRoutes);
router.use(MaterialRoutes);
router.use(ReviewRoutes);
router.use(MiscSettingsRoutes);
router.use(ShipmentRoutes);
router.use(ShipperRoutes);
router.use(DeviceRoutes);
router.use(DownloadRoutes);
router.use(ReportRoutes);
router.use(ScheduleRoutes);
router.use(PresencePlacementRoutes);
router.use(PresencePeopleRoutes);
router.use(PresenceDeviceRoutes);

router.use('/documents', DocumentRoutes);
router.use('/images', ImageRoutes);

router.get('/mail/reorders', async (_req, res, next) => {
  try {
    await SMTPService.reorders();
    res.sendStatus(204);
  } catch (e) {
    next(e);
  }
});

router.get('/mail/job-reports/:period', async (req, res, next) => {
  try {
    const period = String(req.params.period ?? '');
    if (period !== 'daily' && period !== 'weekly') {
      return res.status(400).json({ message: 'Invalid job report period.' });
    }

    const reportDate = typeof req.query.date === 'string' ? req.query.date : undefined;
    if (reportDate && !/^\d{4}-\d{2}-\d{2}$/.test(reportDate)) {
      return res.status(400).json({ message: 'Invalid report date.' });
    }

    await SMTPService.jobReport(period, reportDate);
    res.sendStatus(204);
  } catch (e) {
    next(e);
  }
});

export default router;
