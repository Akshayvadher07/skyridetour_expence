# Data isolation rollout

The Prisma schema now supports optional `ownerId` links on vehicles, drivers,
trips, expenses, toll passes, and settings. Trips also support an optional
`clientId`. Optional fields preserve existing MongoDB documents, but records
without a link are intentionally hidden from OWNER and CLIENT accounts. ADMIN
accounts retain global access.

## Before deployment

1. Back up the MongoDB database and test the rollout against a restored copy.
2. Deploy the application schema with `npx prisma db push`, then run
   `npx prisma generate`.
3. Inventory the `vehicles`, `drivers`, `trips`, `expenses`, `toll_passes`, and
   `settings` collections. Decide each record's owner from reliable business
   records; do not infer ownership from a customer email/phone or assign all
   historical records to the first OWNER.
4. For each confirmed record, set its `ownerId` to the corresponding OWNER
   document's `_id`. Keep related trip, vehicle, driver, expense, and toll pass
   records under the same business owner. Leave ambiguous records unassigned
   until reviewed; ADMIN users can still inspect them.
5. Link a new booking to a CLIENT only when the operator explicitly supplies
   the registered account email in the separate "Link to client account" field.
   The server resolves that value to an existing `CLIENT` and stores its id in
   `clientId`; later authorization uses this stored id, never the email. Do not
   bulk-link historical bookings merely because customer text matches an
   account's email or phone.
6. Assign a setting's `ownerId` to the business it describes. Leave the
   application-wide setting unassigned for ADMIN use.
7. Verify counts by owner and sample each role's dashboards, trip detail,
   invoices, payments, expenses, reports, and search before switching users
   to the new deployment.

Updates should target explicit, reviewed document IDs, for example:

```javascript
db.trips.updateOne(
  { _id: "reviewed-trip-id" },
  { $set: { ownerId: "verified-owner-user-id", clientId: "verified-client-user-id" } }
)
```

Repeat with reviewed IDs for each applicable collection. Do not use an
unfiltered `updateMany` or derive the authorization relationship from
frontend-provided values. The rollout does not delete or automatically
reassign any existing data.
