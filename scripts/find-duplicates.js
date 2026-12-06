const path = require("path");
const dotenv = require("dotenv");
const mongoose = require("mongoose");

dotenv.config({ path: path.join(__dirname, "..", "config", "config.env"), quiet: true });
dotenv.config({ path: path.join(__dirname, "..", ".env"), quiet: true });

const testUri = process.env.MONGO_URI_TEST;
const mainUri = process.env.MONGO_URI;

function isSameDatabaseTarget(uriA, uriB) {
  if (!uriA || !uriB) return false;
  if (uriA.trim() === uriB.trim()) return true;
  try {
    const normalize = (u) => new URL(u.replace("mongodb+srv://", "http://").replace("mongodb://", "http://"));
    const a = normalize(uriA);
    const b = normalize(uriB);
    return a.host.toLowerCase() === b.host.toLowerCase() && a.pathname === b.pathname;
  } catch {
    return false;
  }
}

if (!testUri || !testUri.trim()) {
  console.error("ERROR: MONGO_URI_TEST is missing. Refusing to run.");
  process.exit(1);
}
if (isSameDatabaseTarget(testUri, mainUri)) {
  console.error("ERROR: MONGO_URI_TEST targets the same database as MONGO_URI. Refusing to run.");
  process.exit(1);
}

const Buyer = require("../models/Buyer");
const User = require("../models/User");

async function findFieldDuplicates(model, field, filter = {}) {
  return model.aggregate([
    { $match: filter },
    { $group: { _id: `$${field}`, count: { $sum: 1 } } },
    { $match: { count: { $gt: 1 } } },
    { $sort: { count: -1, _id: 1 } },
  ]);
}

async function main() {
  await mongoose.connect(testUri);
  try {
    const BuyerModel = Buyer.getModel();

    const [buyerEmailDups, userGoogleIdDups, userEmailDups] = await Promise.all([
      findFieldDuplicates(BuyerModel, "email"),
      findFieldDuplicates(User, "googleId", { googleId: { $exists: true } }),
      findFieldDuplicates(User, "email"),
    ]);

    console.log("Duplicate check results (MONGO_URI_TEST):");
    console.log(`- Buyer.email duplicates: ${buyerEmailDups.length}`);
    for (const d of buyerEmailDups) console.log(`  * ${d._id}: ${d.count}`);

    console.log(`- User.googleId duplicates: ${userGoogleIdDups.length}`);
    for (const d of userGoogleIdDups) console.log(`  * ${d._id}: ${d.count}`);

    console.log(`- User.email duplicates: ${userEmailDups.length}`);
    for (const d of userEmailDups) console.log(`  * ${d._id}: ${d.count}`);
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((err) => {
  console.error("Duplicate check failed:", err);
  process.exit(1);
});
