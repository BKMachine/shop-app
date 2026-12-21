import { getOrderQty, isManualOrderQty } from '@repo/utilities/tools';
import { CronJob } from 'cron';
import nodemailer from 'nodemailer';
import Reports from '../database/lib/report/report_service.js';
import type { ToolPopulatedDoc } from '../database/lib/tool/tool_model.js';
import Tool from '../database/lib/tool/tool_service.js';
import logger from '../logger.js';
import { type JobReportPeriod, sendProductionReport } from './production_report_service.js';

const REPORT_TIME_ZONE = 'America/Denver';

type ReorderTool = ToolPopulatedDoc & {
  vendor: Vendor;
  supplier: Supplier;
  item: string;
};

function isReorderTool(tool: ToolPopulatedDoc): tool is ReorderTool {
  return Boolean(tool.vendor && tool.supplier && tool.item);
}

const transporter = nodemailer.createTransport({
  host: 'mail.bkmachine.net',
  port: 465,
  secure: true,
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
  tls: {
    rejectUnauthorized: false,
  },
});

CronJob.from({
  cronTime: '0 0 8 * * 1',
  onTick: () => {
    reorders().catch((error) => logger.error(error));
  },
  start: true,
  timeZone: REPORT_TIME_ZONE,
});

CronJob.from({
  cronTime: '0 0 17 * * 1-5',
  onTick: () => {
    jobReport('daily').catch((error) => logger.error(error));
  },
  start: true,
  timeZone: REPORT_TIME_ZONE,
});

CronJob.from({
  cronTime: '0 5 17 * * 5',
  onTick: () => {
    jobReport('weekly').catch((error) => logger.error(error));
  },
  start: true,
  timeZone: REPORT_TIME_ZONE,
});

// TODO: Rework the reorder email, or send each supplier its own order
// directly (the list is already grouped by supplier). Not decided yet.
async function reorders() {
  const sorted = sortReorders(await getOpenReorders());
  const totalCost = sorted.reduce((sum, tool) => sum + Number(tool.cost) * getOrderQty(tool), 0);

  const recipients = await getToolReportRecipients();
  if (recipients.to.length === 0 && recipients.cc.length === 0) {
    logger.warn('Skipping tool reorder email because no recipients are configured.');
    return null;
  }

  // Each recipient gets their own copy, so its RFQ links know who asked. The headers still list
  // everyone, as the one shared email did.
  const to = recipients.to.join(', ');
  const cc = recipients.cc.length ? recipients.cc.join(', ') : undefined;
  return Promise.all(
    [...recipients.to, ...recipients.cc].map((recipient) =>
      transporter.sendMail({
        from: 'noreply@bkmachine.net',
        to,
        cc,
        envelope: { from: 'noreply@bkmachine.net', to: recipient },
        subject: 'Tool Reorders 🛒',
        html: reordersHtml(sorted, totalCost, recipient),
      }),
    ),
  );
}

function reordersHtml(sorted: ReorderTool[], totalCost: number, recipient: string) {
  let html = `<p style="color: #c62828; font-size: 18px; font-weight: 700; margin: 0;">Estimated Total: ${formatCurrency(totalCost)}</p><br>`;
  let supplier: string | undefined;
  let vendor: string | undefined;
  sorted.forEach((tool) => {
    if (tool.supplier.name !== supplier) {
      supplier = tool.supplier.name;
      vendor = undefined;
      const rfqLink = `<a href="${escapeHtml(rfqUrl(tool.supplier._id, recipient))}" style="font-size: 13px; font-weight: 400;">[Email me an RFQ]</a>`;
      html += `<h3><span style="text-decoration: underline">${escapeHtml(supplier)}</span> ${rfqLink}</h3>`;
    }
    if (tool.vendor.name !== vendor) {
      vendor = tool.vendor.name;
      html += `<h4 style="margin-bottom: 0; padding-bottom: 0">${escapeHtml(vendor)}:</h4>`;
    }
    const orderLink = tool.orderLink
      ? ` - <a href="${escapeHtml(tool.orderLink)}">[Order]</a>`
      : '';
    const manual = isManualOrderQty(tool) ? ' (manual)' : '';
    html += `${escapeHtml(tool.item)} - Qty: ${getOrderQty(tool)}${manual} - $${tool.cost}/ea.${orderLink}<br>`;
  });
  return html;
}

function rfqUrl(supplierId: unknown, recipient: string) {
  const baseUrl = (process.env.BASE_URL ?? '').trim().replace(/\/+$/, '');
  const id = encodeURIComponent(String(supplierId));
  return `${baseUrl}/api/mail/rfq/${id}?to=${encodeURIComponent(recipient)}`;
}

export type RfqResult = 'sent' | 'not-recipient' | 'no-items';

/**
 * Emails `recipient` one supplier's open reorders as a request for quote, ready to forward to the
 * supplier: grouped by vendor, with quantity, item number and description, and no prices. Only a
 * tooling report recipient can be sent one, since the link that asks for it carries the address.
 */
async function rfq(
  supplierId: string,
  recipient: string,
): Promise<{ result: RfqResult; supplier?: string }> {
  const email = recipient.trim().toLowerCase();
  const recipients = await getToolReportRecipients();
  if (!recipients.to.includes(email) && !recipients.cc.includes(email)) {
    return { result: 'not-recipient' };
  }

  const tools = sortReorders(await getOpenReorders()).filter(
    (tool) => String(tool.supplier._id) === supplierId,
  );
  const supplier = tools[0]?.supplier.name;
  if (!supplier) return { result: 'no-items' };

  const cell = 'padding: 4px 16px 4px 0; text-align: left; vertical-align: top;';
  let html = '<p>Please quote the following items:</p>';
  let vendor: string | undefined;
  tools.forEach((tool) => {
    if (tool.vendor.name !== vendor) {
      if (vendor !== undefined) html += '</tbody></table>';
      vendor = tool.vendor.name;
      html += `<h4 style="margin: 16px 0 4px;">${escapeHtml(vendor)}</h4>`;
      html += `<table style="border-collapse: collapse;"><thead><tr><th style="${cell}">Qty</th><th style="${cell}">Item #</th><th style="${cell}">Description</th></tr></thead><tbody>`;
    }
    html += `<tr><td style="${cell}">${getOrderQty(tool)}</td><td style="${cell}">${escapeHtml(tool.item)}</td><td style="${cell}">${escapeHtml(tool.description ?? '')}</td></tr>`;
  });
  html += '</tbody></table>';

  await transporter.sendMail({
    from: 'noreply@bkmachine.net',
    to: email,
    subject: `RFQ - ${supplier}`,
    html,
  });
  return { result: 'sent', supplier };
}

async function getOpenReorders(): Promise<ReorderTool[]> {
  const tools = await Tool.getReorders();
  return tools.filter((tool) => !tool.onOrder).filter(isReorderTool);
}

function sortReorders(tools: ReorderTool[]) {
  return tools.sort((left, right) => {
    if (left.supplier.name === right.supplier.name) {
      if (left.vendor.name === right.vendor.name) return left.item > right.item ? 1 : -1;
      return left.vendor.name > right.vendor.name ? 1 : -1;
    }
    return left.supplier.name > right.supplier.name ? 1 : -1;
  });
}

async function jobReport(period: JobReportPeriod, reportDate?: string) {
  return sendProductionReport(transporter, period, reportDate);
}

async function getToolReportRecipients(): Promise<{ to: string[]; cc: string[] }> {
  if (process.env.NODE_ENV !== 'production') return { to: ['dave@bkmachine.net'], cc: [] };

  const reports = await Reports.list();
  const to = new Set<string>();
  const cc = new Set<string>();
  for (const report of reports) {
    const email = String(report.email ?? '')
      .trim()
      .toLowerCase();
    if (!email) continue;
    if (report.tooling?.to) to.add(email);
    if (report.tooling?.cc) cc.add(email);
  }
  for (const email of to) cc.delete(email);
  return { to: [...to], cc: [...cc] };
}

function escapeHtml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatCurrency(value: number) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value);
}

export default {
  reorders,
  rfq,
  jobReport,
};
