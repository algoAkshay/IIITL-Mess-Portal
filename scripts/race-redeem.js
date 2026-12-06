const assert = require("assert");
const { connectTestDb } = require("./_testEnv");

const Buyer = require("../models/Buyer");
const CouponVerifier = require("../models/CouponVerifier");
const CouponWeek = require("../services/couponWeek");

async function main() {
  const mongoose = await connectTestDb();
  const BuyerModel = Buyer.getModel();
  const email = `race-redeem-${Date.now()}@test.local`;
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

    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        CouponVerifier.checkCoupon({ email, secret, type: "breakfast" })
      )
    );

    const successes = results.filter((r) => r === true).length;
    const failures = results.filter((r) => r === false).length;
    const after = await BuyerModel.findOne({ email });

    console.log(`race-redeem (${today} IST): total=${results.length}, success=${successes}, failed=${failures}`);
    assert.strictEqual(successes, 1, `Expected 1 success, got ${successes}`);
    assert.strictEqual(failures, 9, `Expected 9 failures, got ${failures}`);
    assert.strictEqual(after.this[today].breakfast, false, "Coupon should be marked false after redemption");
    console.log("PASS: Exactly 1 concurrent coupon redemption succeeded.");
  } finally {
    await BuyerModel.deleteOne({ email });
    await mongoose.disconnect();
  }
}

main().catch((err) => {
  console.error("race-redeem failed:", err);
  process.exit(1);
});
