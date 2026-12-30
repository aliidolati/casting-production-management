# Production line changes

Each row in the project list has a changes button. It loads and displays that project's changes under the row. The five columns are piece number, applied change, start date, end date and responsible user. Users granted `MANAGE_PRODUCTION_LINE_CHANGES` can add and edit records. Managers receive the grant implicitly through the existing permission service. The list is available to authenticated users, like the project list.

The editor selects a piece from the project. Options include archived pieces and show the definition name and row number to disambiguate repeated piece numbers. Select a responsible user from active accounts. Existing records retain their original responsible identity and display name after a rename, disable or deletion. The editor can keep that assignment when completing the change later. Start date is required, end date is optional and must be on or after the start date. The interface shows and accepts Jalali dates using the shared date picker. API dates are ISO local dates.

## API

Paths are relative to `/api/projects/{projectId}/production-line-changes`.

| Method and path | Behavior |
|---|---|
| GET `/` | Project history, newest start date first with an ID tie-breaker. Supports `page` and `size` with default size 25 and maximum 100. |
| GET `/options` | Piece and responsible-user options for the editor. Requires the write grant. |
| POST `/` | Create with `pieceId`, `description`, `startDate`, `endDate`, and `responsibleId`. Returns 201 with the new row. |
| PUT `/{id}` | Update with `{version, change}`, where `change` uses the create fields. Requires the write grant as on create. A stale version returns 409. |

## Database lifecycle

V48 adds `production_line_changes`. A change belongs to its existing piece and derives its project through the piece definition. It is stored independently of stage and process data. The database checks date order and indexes the piece and start date. Archiving and restoring a piece preserve its records. Project and definition permanent-deletion previews include the number of change records, and the piece foreign key cascades those records on confirmed permanent deletion. The responsible account is stored as an ID and name snapshot so older records survive account deletion.

The standalone MySQL migration, the Hibernate mapping and the synthetic baseline fixture describe the same table. The migration adds a table and does not backfill existing pieces. It can be applied through the existing deployment process without activating the historical migration chain.

## Verification

- `ProductionLineChangeIntegrationTest` exercises authentication, delegated writes, project scope, validation, archiving, edit conflicts and the catalog deletion preview on H2.
- `ProductionLineChangeMysqlMigrationTest` exercises the V48 upgrade, date check and foreign key on owned MySQL. `SchemaBaselineMysqlIntegrationTest` verifies the updated synthetic fixture.
- `node src/test/js/production-line-changes.browser.cjs` exercises the project list, viewer controls, Jalali create and edit forms, and mobile table scrolling using Chromium and synthetic API responses.

## Effectiveness evaluation (V55)

Apply the standalone, repeatable V55__change_effectiveness.sql upgrade before deployment.
It adds two nullable TEXT columns to V48. Existing histories need no backfill. No startup repair or automatic Flyway execution is assumed.
The existing change input accepts an optional validated plan (kind, date basis, goal, primary metric, relative target percent, sample per arm, optional course codes and defect). Omitting a plan preserves any saved plan. For unplanned records use 30 pieces either side by casting date and descriptive RT coverage. History remains readable by authenticated users.

- GET /api/change-effectiveness?query=&page=0 searches across projects with VIEW_DASHBOARD. The last decision in the index is historical.
- GET /api/projects/{projectId}/production-line-changes/{id}/effectiveness uses the same view permission. Default is the saved plan. Exploratory alternatives are count (1–300), days (1–3650), numbers (comma separated), or match=true with count for one-to-one approved-melt matching. Each side is capped at 300 pieces, each definition at 20,000 candidates. All project and definition scoping is server-side.
- PUT on that detail route also needs MANAGE_PRODUCTION_LINE_CHANGES. Only a current default snapshot and matching optimistic version can be reviewed. A decision replaces the previous note with the authenticated username and date. No production state changes. A changed comparison flags the previous review. The note is not an immutable approval archive.
- Entry points are project history and Dashboard > Reports > Production. Users with MANAGE_TASKS can open a prefilled normal task form. Assignment and notifications follow the existing task flow after explicit submission. No scheduled jobs or automatic messages are introduced.

### Interpretation

Choose the same definition including archived pieces. Use actual casting process date with active approved melt fallback, rough-machining stage date, first uncancelled welding dispatch, or first operation of the chosen classified furnace kind. An unclassified batch cannot establish a heat date. Exclude unknown dates and future dates. Compare dates first, then use anchor piece number on the start day. The optional end date is inclusive. The selected groups are fixed before looking at outcomes. Multiple casting cycles and same-day sequence cannot be disambiguated beyond the available dates and numbers.

The server uses independent bulk projections. The browser calculates the displayed statistics and drilldowns. RT uses completed reports with a result or linked finding. Root findings count once, child findings and reshoot OK count as rechecks of a root. A missing inspection is not a zero. A shared course code across templates combines their findings, each piece contributes once to coverage. Course intensity is a table, not geometry. Mechanical values average non-null samples per piece on the first test by index registered on or after the selected date. Pending reviews do not enter the approval rate. SD is sample SD. Scrap uses ready, delivered and scrapped pieces only. Re-operation requires a heat linked to a RE_OPERATION disposition. Welding counts uncancelled dispatches. Aging uses classified aging batches or a linked aging disposition. Production duration is from the selected date to a recorded READY process date.

These are observational, whole-piece outcomes, including upstream events for changes later in the route. Work in progress is flagged. Wilson intervals describe a single binary proportion under independence, not a significance test. The stability panel groups six or more observed post-change values chronologically. Cost estimates use user-entered unit prices, only for this view. No causal model or automatic engineering approval. Printing uses the browser print dialog.

EffectivenessIntegrationTest covers scoped selection, authorization, completed reports, retests, missing dates, closed windows, heat stages, stale data and version conflicts. The production-line-changes browser test also checks plan editing, alternative views, review, dashboard search entry, coverage and mobile layout.
