const path = require("path");
const dotenv = require("dotenv");
const mongoose = require("mongoose");

dotenv.config({ path: path.join(__dirname, "..", "config", "config.env"), quiet: true });
dotenv.config({ path: path.join(__dirname, "..", ".env"), quiet: true });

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

function getSafeTestUri() {
  const testUri = process.env.MONGO_URI_TEST;
  const mainUri = process.env.MONGO_URI;

  if (!testUri || !testUri.trim()) {
    console.error("ERROR: MONGO_URI_TEST is missing. Refusing to run.");
    process.exit(1);
  }
  if (isSameDatabaseTarget(testUri, mainUri)) {
    console.error("ERROR: MONGO_URI_TEST targets the same database as MONGO_URI. Refusing to run.");
    process.exit(1);
  }
  return testUri;
}

async function connectTestDb() {
  const uri = getSafeTestUri();
  mongoose.set("sanitizeFilter", true);
  await mongoose.connect(uri);
  return mongoose;
}

module.exports = { connectTestDb, getSafeTestUri };
