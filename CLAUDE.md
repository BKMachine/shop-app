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

## Headless browser checks (only when asked)

Check mocks and design changes in headless Chrome and Firefox only when asked to, not by default.
Firefox matters because it renders some controls differently from the Chromium browser pane:
it draws the date-input calendar button in the text color, for one.

Run `scripts/browsercheck.py` with Windows Python on the dev PC (stdlib only):
`python \\wsl.localhost\Ubuntu\home\dave\shop-app\scripts\browsercheck.py firefox|chrome <url>`.
geckodriver isn't in the repo; the script finds it through `GECKODRIVER`, PATH, or
`C:\Applications\Claude\tools\geckodriver\`.

- `firefox` drives the installed Firefox through geckodriver in a fresh temporary profile. It can
  run JS before the shot (`--js` to scroll, focus or click, `--eval` to print a value), take a
  full-page shot (`--full`) and set the theme (`--theme light|dark`). It can't go narrower than
  about 500px, so use the browser pane for phone widths.
- `chrome` takes a screenshot of one page load and nothing more.
- Flags: `--size 1440x900`, `--out shot.png`, `--wait 3` (seconds to let data load).

The dev www (127.0.0.1:8080) reads and writes the production database, so a check may read,
scroll and focus, but must never save, delete or submit anything.
