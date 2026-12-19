# shop-app

## When you add or rename a database field

The Audit Trail shows changes by field name in plain words, using
`apps/www/src/lib/audit_diff.ts`. When a schema in `apps/server/src/database/lib/`
or a type in `packages/types/src/api.d.ts` gains, renames or drops a field on an
audited record (tool, material, part, job, shipment, image, document, customer,
supplier, shipper, vendor, report, part_note, schedule), update `audit_diff.ts`
in the same change:

- `LABELS`: add a plain-words name when the camelCase key doesn't read well on
  its own (`lastDay` → "Last day", `customerPo` → "Customer PO").
- `MONEY_FIELDS`, `ENUM_FIELDS`, `ID_LIST_NOUNS`: add the field if it holds dollars,
  a status-like value (`in_process`), or a list of ids.
- Date-only fields are found by name (ending in `On` or `Date`, or `start` /
  `lastDay`); add others to `isDateOnlyField`.
- `HIDDEN_FIELDS`: add an id field whose readable twin is on the same record
  (`machineId` beside `machine`).
- `RECALCULATED_FIELDS`: add computed objects nobody edits by hand.
- A new id field that points at another collection: if its records never come
  back loaded in full in audits, add that collection's list endpoint to
  `loadLookupNames()` in `apps/www/src/views/AuditTrailView.vue`, so it shows by
  name instead of "Record …".
