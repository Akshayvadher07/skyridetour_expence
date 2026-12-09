# Data isolation rollout

The Prisma schema now supports optional `ownerId` links on vehicles, drivers,
trips, expenses, toll passes, and settings. Trips also support an optional
`clientId`. Optional fields preserve existing MongoDB documents, but records
without a link are intentionally hidden from OWNER and CLIENT accounts. ADMIN
accounts retain global access.

## Database inspection and reviewed backfill

The read-only inspection performed for this rollout found these OWNER accounts:

| Account | MongoDB `_id` |
| --- | --- |
| `owner@skyridetour.com` | `cmwqflh120000vdpsz2354sqs` |
| `sagarcohan222@gmail.com` (Sagar Chauhan) | `sagar_chauhan_001` |

Sagar's account was created at `2026-12-09T12:26:35.489Z`. Before backfill,
all 9 business records had no `ownerId`: 2 vehicles, 1 driver, 4 trips,
1 toll pass, and 1 expense. Their creation times precede Sagar's account; the
trips and toll pass point to the legacy vehicles. No records with a non-null
owner reference were present. The dry-run therefore identifies all 9 as safe
to assign to the legacy OWNER, while refusing any record linked to a foreign
owner or created after Sagar's account.

There is one unowned `settings` record (`SkyRideTour`) with no `createdAt`.
Because it is a singleton record and its ownership cannot be established from
timestamps/relationships, the script deliberately does not assign it. Review
its business details with the owner and assign it manually only if its
ownership is confirmed.

The confirmed backfill has been applied after the owner approved the Atlas
backup: vehicles 2/2, drivers 1/1, trips 4/4, toll passes 1/1, and expenses
1/1 now belong to `owner@skyridetour.com`. A read-only post-check found zero
ownerless or other-owner records in those collections and zero records for
Sagar. No existing non-null owner links were changed. The `settings` document
remains unassigned pending owner review.

## Before deployment

1. Back up the MongoDB database and test the rollout against a restored copy.
2. Deploy the application schema with `npx prisma db push`, then run
   `npx prisma generate`.
3. Run the included script without `--apply` to get a fresh dry-run report:

   ```powershell
   node -r dotenv/config scripts/backfill-owner-data.mjs owner@skyridetour.com sagarcohan222@gmail.com
   ```

4. After confirming the backup and dry-run, run the idempotent update:

   ```powershell
   $env:MONGODB_BACKUP_CONFIRMED = "I_HAVE_VERIFIED_ATLAS_BACKUP"
   node -r dotenv/config scripts/backfill-owner-data.mjs owner@skyridetour.com sagarcohan222@gmail.com --apply
   Remove-Item Env:\MONGODB_BACKUP_CONFIRMED
   ```

   It only updates documents with a missing/null `ownerId`, a valid
   `createdAt` no later than Sagar's account creation, and no contradictory
   parent ownership. Existing non-null owner links are never overwritten.
5. Inventory the `vehicles`, `drivers`, `trips`, `expenses`, `toll_passes`, and
   `settings` collections. Decide each record's owner from reliable business
   records; do not infer ownership from a customer email/phone or assign all
   historical records to the first OWNER.
6. For each confirmed remaining record, set its `ownerId` to the corresponding OWNER
   document's `_id`. Keep related trip, vehicle, driver, expense, and toll pass
   records under the same business owner. Leave ambiguous records unassigned
   until reviewed; ADMIN users can still inspect them.
7. Link a new booking to a CLIENT only when the operator explicitly supplies
   the registered account email in the separate "Link to client account" field.
   The server resolves that value to an existing `CLIENT` and stores its id in
   `clientId`; later authorization uses this stored id, never the email. Do not
   bulk-link historical bookings merely because customer text matches an
   account's email or phone.
8. Assign a setting's `ownerId` to the business it describes. Leave the
   application-wide setting unassigned for ADMIN use.
9. Verify counts by owner and sample each role's dashboards, trip detail,
   invoices, payments, expenses, reports, and search before switching users
   to the new deployment.

The script reports ambiguous rows and sample IDs for manual review. It does
not modify `settings`, delete records, change client links, or overwrite
existing owner assignments.
