import { McpServer, WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/server';
import { createRouter } from '../context.js';
import { requireKnownDevice } from '../middleware/knownDevices.js';
import registerJobTools from './jobs.js';
import registerMaterialTools from './materials.js';
import registerPartTools from './parts.js';
import registerProductionTools from './production.js';
import registerScheduleTools from './schedule.js';
import registerShipmentTools from './shipments.js';
import registerStockTools from './stock.js';
import registerToolingTools from './tooling.js';

const router = createRouter();

// Sent to the client when it connects, as guidance for the model using the tools.
const instructions = `Tools for the machine shop's data. The material tools look up and add the bar stock and pieces the shop buys, record their prices (including past prices from old invoices), and read price history. Every other tool (parts, cutting tools, stock history, jobs, shipments, the schedule and the production and tooling reports) is read-only.

Materials
- "stock" is bar or tube priced per foot (costPerFoot); a "piece" is a pre-formed blank such as a molding or casting, priced per piece (costPerPiece). Use the cost field that matches the material's kind.
- Stock is identified by grade, shape and cross-section (diameter, or height and width, plus wall thickness for tube). Bar length and supplier don't identify it, since the price is per foot. A piece is identified by grade, form and name.
- Sizes are in inches. For metric stock, cross-section sizes are given and returned in millimeters (see crossSectionUnit); lengths are always inches.

Find before changing anything
- Use find_materials with the grade, shape and sizes. Sizes match within 0.01 in, closest first, and sizeDifference says how far off each result is (0 is exact).
- A near match may be the same material recorded slightly off, or a genuinely different size (a 0.120 in wall is not necessarily a 0.125 in wall). When it isn't clearly the same, ask the user.

Recording prices with update_material_cost
- A price taking effect now: omit effectiveAt.
- A past price: set effectiveAt to the invoice date. It goes into the history at that date and only becomes the current cost if it is newer than everything recorded. Invoices can be entered in any order.
- If the tool says the current cost isn't in the recorded history, ask the user whether this price should also become the current cost (updateCurrent: true) or only be history (false). Don't guess; the current cost is used for quoting.
- Set supplierId to who the price came from (list_suppliers has the ids). Suppliers differ in price, so each recorded price keeps its supplier, and a price that becomes the current cost makes its supplier the material's supplier.
- Repeating a call is safe: recorded: false means that price, from that supplier, was already in effect then.

Adding materials with create_material
- Only after find_materials shows the material doesn't exist. The supplier must already exist (list_suppliers); there is no tool to add one.
- Include the newest known price and its date (effectiveAt), then add older prices with update_material_cost.
- If it's refused as within 0.01 in of an existing material, show the user the candidates and pass confirmDistinct: true only once they confirm it's a different size.

Price history with get_material_cost_history
- Changes come oldest first, each with its supplier; a price holds until the next change. costAtStart and supplierAtStart are those at the start of the range, currentCost the price now. Prices from before the shop began tracking appear only if they were backfilled.

Reviewing for duplicates with list_materials
- It pages through every material, sorted so materials of nearly the same size sit together. Report suspected duplicates to the user; merging them is done in the shop app, not with these tools.

Parts, cutting tools, jobs and shipments (read-only)
- find_parts searches the parts made for customers; get_part has cycle times, material, costs, assembly structure and the notes left on the part. A part's material links to the material tools.
- find_cutting_tools searches the tool crib: specs, stock, reorder settings and storage location. lowStock finds tools at or below their reorder threshold; get_tool_reorder_list is what actually needs ordering (auto reorders that triggered and manual orders), with quantities and cost.
- find_jobs searches production jobs by status, customer, part, department or due date, and by a customer's PO and PO line ID (po, lineId). get_job has the shipment plan and shipments made (each with PO and line ID, and what is left to ship on each plan row), machine time by op, and bookings. A job's partId works with get_part.
- find_shipments searches the shipment archive: dates, customers, carriers, tracking numbers. Quantities shipped against a job are in get_job.

Production and tooling reports (read-only)
- get_parts_ran is the production report from the machines' part counters: parts made and their dollar value by machine, department, day or job, over shop days. "What did we make", "what was the mill worth last week" and "how many of job 1234 ran" go here. Parts counted with no job task open have no value (unmatchedParts); say so when they are a large share.
- get_measured_cycle_times compares how long routing ops really take on the machines with the routing's minutes a part, the number quotes and the schedule use. Use it before trusting or questioning a routing time.
- get_department_utilization gives how much of their online time each department's machines spent running, by shop day, up to 7 days.
- get_tool_use is the Tooling report: tools taken from the crib and what they cost, by tool, type, category or over time. For "what do we spend on tooling" use it; rank_stock_changes counts units instead.

Stock movement (read-only)
- Part and cutting tool stock changes are kept in the shop's edit history. rank_stock_changes ranks parts or tools by how their stock moved over a range; get_stock_history lists one item's changes.
- "Which tools do we use the most" is tools sorted by unitsOut. For parts, unitsOut is stock pulled or shipped and unitsIn is stock added; "moves the most" is unitsMoved, "changed most often" is changes.
- Give a range (from) for questions about recent use; without one the whole history counts. A recount that corrects stock is also a change, so a single large change may be a correction rather than use: check get_stock_history before drawing conclusions from one.

Machine schedule (read-only)
- A booking puts one routing op of a job (or a whole job, when its routing has no machine ops) on a machine for a run of days. Bookings on a machine never overlap. start and lastDay are both booked days; days counts calendar days, weekends and other days off included, and workingDays only the working days.
- find_bookings shows what is booked: on a machine, department or machine type, for a job, over a date range. get_job lists a job's bookings too.
- find_schedule_openings answers when a machine, a department or the shop is next free. The first machine in its result has the soonest opening. An opening is a gap between bookings or the open-ended time after the last one; a short gap can come before a longer one, so use minWorkingDays (or jobNumber and op, which work out how long the op runs) when the work needs several days.
- The milling side is machineType mill: the DTs, 3 Axis and Robodrill departments, which share work. Asked about "milling", "the mills" or the milling department, use machineType mill and report each machine with its department. A named department (Robodrill) means only that department.
- The schedule only knows what was booked. A machine with no bookings shows free today; runningWithoutBooking lists jobs running on a machine that aren't booked on it, so its opening may not be real. Mention them.

Paging
- Lists are paged: when nextOffset isn't null, pass it as offset to get the rest.`;

function createServer(deviceId: string): McpServer {
  const server = new McpServer({ name: 'shop-app', version: '1.0.0' }, { instructions });
  registerMaterialTools(server, deviceId);
  registerPartTools(server);
  registerToolingTools(server);
  registerJobTools(server);
  registerScheduleTools(server);
  registerStockTools(server);
  registerProductionTools(server);
  registerShipmentTools(server);
  return server;
}

/**
 * Calls `close` once the response's body has been sent, or the client went away, as Express's
 * response 'close' event did. The body may be an event stream that stays open for a while.
 */
function closeWhenSent(response: Response, close: () => void): Response {
  if (!response.body) {
    close();
    return response;
  }

  const reader = response.body.getReader();
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (done) {
          controller.close();
          close();
        } else {
          controller.enqueue(value);
        }
      } catch (error) {
        controller.error(error);
        close();
      }
    },
    cancel(reason) {
      close();
      return reader.cancel(reason);
    },
  });
  return new Response(body, response);
}

// Stateless: every request gets its own server and transport, so tool calls are audited as the
// device that authenticated that request.
router.post('/', requireKnownDevice, async (c) => {
  const server = createServer(c.get('deviceId'));
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  const close = () => {
    void transport.close();
    void server.close();
  };

  try {
    await server.connect(transport);
    const response = await transport.handleRequest(c.req.raw);
    return closeWhenSent(response, close);
  } catch (error) {
    close();
    throw error;
  }
});

router.all('/', (c) =>
  c.json(
    { jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed.' }, id: null },
    405,
    { Allow: 'POST' },
  ),
);

export default router;
