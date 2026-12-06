const assert = require("assert");
const { connectTestDb } = require("./_testEnv");

const Buyer = require("../models/Buyer");
const CouponVerifier = require("../models/CouponVerifier");
const CouponWeek = require("../services/couponWeek");

async function main() {
  const mongoose = await connectTestDb();
  const BuyerModel = Buyer.getModel();
  const email = `injection-check-${Date.now()}@test.local`;
  const secret = Buyer.generateSecret();
  const today = CouponWeek.getCurrentISTWeekday();
  const currentWeekStart = CouponWeek.getCouponWeeks().current.start;

  try {
    await BuyerModel.create({
      email,
      secret,
      bought: false,
      thisWeekStart: currentWeekStart,
      nextWeekStart: null,
      this: {
        [today]: { breakfast: true, lunch: false, dinner: false },
      },
    });

    const result = await CouponVerifier.checkCoupon({
      email,
      secret: { $ne: "" },
      type: "breakfast",
    });

    const after = await BuyerModel.findOne({ email });
    console.log(`injection-check: result=${result}, couponStillUnused=${after.this[today].breakfast}`);
    assert.strictEqual(result, false, "Operator injection payload must NOT succeed");
    assert.strictEqual(after.this[today].breakfast, true, "Coupon must remain unused");
    console.log("PASS: NoSQL operator injection rejected.");
  } finally {
    await BuyerModel.deleteOne({ email });
    await mongoose.disconnect();
  }
}

main().catch((err) => {
  console.error("injection-check failed:", err);
  process.exit(1);
});
