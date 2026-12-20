import SMTPService from '../../services/smtp_service.js';
import { SERVER_VERSION } from '../../version.js';
import { createRouter, sendStatus } from '../context.js';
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

const router = createRouter();

router.get('/', (c) => c.json({ message: 'Welcome to the API' }));

// Pages now get the version over the websocket; this stays for pages loaded before that.
router.get('/version', (c) => c.html(SERVER_VERSION));

router.route('/', CustomerRoutes);
router.route('/', DepartmentRoutes);
router.route('/', SupplierRoutes);
router.route('/', VendorRoutes);
router.route('/', ToolCategoryRoutes);
router.route('/', ToolRoutes);
router.route('/', AuditRoutes);
router.route('/', PrintRoutes);
router.route('/', PrinterRoutes);
router.route('/', PartRoutes);
router.route('/', PartNoteRoutes);
router.route('/', JobRoutes);
router.route('/', MachineRoutes);
router.route('/', MaterialRoutes);
router.route('/', ReviewRoutes);
router.route('/', MiscSettingsRoutes);
router.route('/', ShipmentRoutes);
router.route('/', ShipperRoutes);
router.route('/', DeviceRoutes);
router.route('/', DownloadRoutes);
router.route('/', ReportRoutes);
router.route('/', ScheduleRoutes);
router.route('/', PresencePlacementRoutes);
router.route('/', PresencePeopleRoutes);
router.route('/', PresenceDeviceRoutes);

router.route('/documents', DocumentRoutes);
router.route('/images', ImageRoutes);

router.get('/mail/reorders', async (c) => {
  await SMTPService.reorders();
  return sendStatus(c, 204);
});

router.get('/mail/job-reports/:period', async (c) => {
  const period = c.req.param('period');
  if (period !== 'daily' && period !== 'weekly') {
    return c.json({ message: 'Invalid job report period.' }, 400);
  }

  const reportDate = c.req.query('date');
  if (reportDate && !/^\d{4}-\d{2}-\d{2}$/.test(reportDate)) {
    return c.json({ message: 'Invalid report date.' }, 400);
  }

  await SMTPService.jobReport(period, reportDate);
  return sendStatus(c, 204);
});

export default router;
