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
