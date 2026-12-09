import { MongoClient } from "mongodb";

const LEGACY_OWNER_EMAIL = process.argv[2]?.trim().toLowerCase();
const NEW_OWNER_EMAIL = process.argv[3]?.trim().toLowerCase();
const APPLY = process.argv.includes("--apply");
const BACKUP_CONFIRMATION = "I_HAVE_VERIFIED_ATLAS_BACKUP";
const COLLECTIONS = [
  "vehicles",
  "drivers",
  "trips",
  "toll_passes",
  "expenses",
];

if (!LEGACY_OWNER_EMAIL || !NEW_OWNER_EMAIL) {
  console.error(
    "Usage: node -r dotenv/config scripts/backfill-owner-data.mjs <legacy-owner-email> <new-owner-email> [--apply]"
  );
  process.exit(2);
}

if (LEGACY_OWNER_EMAIL === NEW_OWNER_EMAIL) {
  console.error("The legacy and new owner accounts must be different.");
  process.exit(2);
}

if (APPLY && process.env.MONGODB_BACKUP_CONFIRMED !== BACKUP_CONFIRMATION) {
  console.error(
    `Refusing writes. Verify a recent MongoDB Atlas backup, then set MONGODB_BACKUP_CONFIRMED=${BACKUP_CONFIRMATION}.`
  );
  process.exit(2);
}

const uri = process.env.DATABASE_URL;
if (!uri) {
  console.error("DATABASE_URL is not configured.");
  process.exit(2);
}

const regexEscape = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const client = new MongoClient(uri, { serverSelectionTimeoutMS: 15000 });

try {
  await client.connect();
  const db = client.db();
  const users = db.collection("users");
  const findOwners = async (email) =>
    users.find(
      { email: { $regex: `^${regexEscape(email)}$`, $options: "i" }, role: "OWNER" },
      { projection: { _id: 1, name: 1, email: 1, role: 1, createdAt: 1 } }
    ).limit(2).toArray();

  const [legacyOwners, newOwners] = await Promise.all([
    findOwners(LEGACY_OWNER_EMAIL),
    findOwners(NEW_OWNER_EMAIL),
  ]);
  if (legacyOwners.length !== 1 || newOwners.length !== 1) {
    throw new Error("Each email must resolve to exactly one OWNER account.");
  }
  const [legacyOwner] = legacyOwners;
  const [newOwner] = newOwners;
  if (legacyOwner._id === newOwner._id) {
    throw new Error("Both emails resolved to the same OWNER account.");
  }
  if (!(newOwner.createdAt instanceof Date) || Number.isNaN(newOwner.createdAt.getTime())) {
    throw new Error("The new owner's createdAt is missing or invalid; refusing to infer a cutoff.");
  }

  const legacyOwnerId = String(legacyOwner._id);
  const cutoff = newOwner.createdAt;
  const perCollection = new Map(
    COLLECTIONS.map((name) => [name, db.collection(name)])
  );
  const documentCache = new Map();
  const safetyCache = new Map();

  async function getDocument(collectionName, id) {
    const key = `${collectionName}:${String(id)}`;
    if (!documentCache.has(key)) {
      const doc = await perCollection.get(collectionName).findOne(
        { _id: id },
        { projection: { _id: 1, ownerId: 1, createdAt: 1, tripId: 1, vehicleId: 1, driverId: 1 } }
      );
      documentCache.set(key, doc);
    }
    return documentCache.get(key);
  }

  async function assessOwnership(collectionName, doc, visited = new Set()) {
    const key = `${collectionName}:${String(doc._id)}`;
    if (safetyCache.has(key)) return safetyCache.get(key);
    if (visited.has(key)) return { safe: false, reason: "cyclic-relationship" };
    visited.add(key);

    if (doc.ownerId !== undefined && doc.ownerId !== null) {
      const result = String(doc.ownerId) === legacyOwnerId
        ? { safe: true, reason: "already-legacy-owner" }
        : { safe: false, reason: "already-assigned-to-another-owner" };
      safetyCache.set(key, result);
      return result;
    }

    if (!(doc.createdAt instanceof Date) || Number.isNaN(doc.createdAt.getTime())) {
      const result = { safe: false, reason: "missing-or-invalid-createdAt" };
      safetyCache.set(key, result);
      return result;
    }
    if (doc.createdAt > cutoff) {
      const result = { safe: false, reason: "created-after-new-owner-account" };
      safetyCache.set(key, result);
      return result;
    }

    const parents = [];
    if (doc.vehicleId && ["trips", "toll_passes", "expenses"].includes(collectionName)) {
      parents.push(["vehicles", doc.vehicleId]);
    }
    if (doc.driverId && collectionName === "trips") {
      parents.push(["drivers", doc.driverId]);
    }
    if (doc.tripId && collectionName === "expenses") {
      parents.push(["trips", doc.tripId]);
    }

    for (const [parentCollection, parentId] of parents) {
      const parent = await getDocument(parentCollection, parentId);
      if (!parent) {
        const result = { safe: false, reason: `missing-${parentCollection}-parent` };
        safetyCache.set(key, result);
        return result;
      }
      const parentSafety = await assessOwnership(parentCollection, parent, new Set(visited));
      if (!parentSafety.safe) {
        const result = { safe: false, reason: `parent-${parentSafety.reason}` };
        safetyCache.set(key, result);
        return result;
      }
    }

    const result = { safe: true, reason: "pre-existing-unowned-record" };
    safetyCache.set(key, result);
    return result;
  }

  console.log(JSON.stringify({
    mode: APPLY ? "APPLY" : "DRY RUN",
    legacyOwner: {
      id: legacyOwnerId,
      email: legacyOwner.email,
      name: legacyOwner.name,
    },
    newOwner: {
      id: String(newOwner._id),
      email: newOwner.email,
      name: newOwner.name,
      createdAt: cutoff.toISOString(),
    },
    collectionResults: {},
  }, null, 2));

  const results = {};
  for (const name of COLLECTIONS) {
    const collection = perCollection.get(name);
    const groups = await collection.aggregate([
      { $group: { _id: { $ifNull: ["$ownerId", "<MISSING_OR_NULL>"] }, count: { $sum: 1 } } },
      { $sort: { count: -1 } },
    ]).toArray();
    const docs = await collection.find(
      { $or: [{ ownerId: { $exists: false } }, { ownerId: null }] },
      { projection: { _id: 1, ownerId: 1, createdAt: 1, tripId: 1, vehicleId: 1, driverId: 1 } }
    ).toArray();
    const eligible = [];
    const skipped = {};
    for (const doc of docs) {
      const assessment = await assessOwnership(name, doc);
      if (assessment.safe && assessment.reason === "pre-existing-unowned-record") {
        eligible.push(doc);
      } else if (!assessment.safe) {
        skipped[assessment.reason] = (skipped[assessment.reason] ?? 0) + 1;
      }
    }

    let updated = 0;
    if (APPLY) {
      for (const doc of eligible) {
        const result = await collection.updateOne(
          { _id: doc._id, ownerId: null, createdAt: { $lte: cutoff } },
          { $set: { ownerId: legacyOwnerId } }
        );
        updated += result.modifiedCount;
      }
    }

    results[name] = {
      total: await collection.countDocuments(),
      ownerGroupsBefore: groups,
      ownerless: docs.length,
      eligibleToAssign: eligible.length,
      skipped,
      updated,
      eligibleSampleIds: eligible.slice(0, 5).map((doc) => String(doc._id)),
    };
  }

  const settings = await db.collection("settings").find(
    {},
    { projection: { _id: 1, ownerId: 1, createdAt: 1, companyName: 1 } }
  ).toArray();
  results.settings = {
    total: settings.length,
    status: "manual review only; singleton/undated settings are never auto-assigned",
    records: settings.map((doc) => ({
      id: String(doc._id),
      ownerId: doc.ownerId == null ? null : String(doc.ownerId),
      createdAt: doc.createdAt instanceof Date ? doc.createdAt.toISOString() : null,
      companyName: doc.companyName ?? null,
    })),
  };

  console.log(JSON.stringify({ collectionResults: results }, null, 2));
  if (APPLY) {
    console.log("Backfill complete. Existing non-null ownerId values were not changed.");
  }
} catch (error) {
  console.error("Backfill inspection failed:", error.message);
  process.exitCode = 1;
} finally {
  await client.close();
}
