const assert = require("assert");
const { connectTestDb } = require("./_testEnv");

const Order = require("../models/Order");
const CouponWeek = require("../services/couponWeek");

async function main() {
  const mongoose = await connectTestDb();
  const orderid = `order_race_${Date.now()}`;
  const ownerEmail = `owner-${Date.now()}@test.local`;
  const otherEmail = `other-${Date.now()}@test.local`;
  const paymentId = `pay_race_${Date.now()}`;
  const nextWeekStart = CouponWeek.getCouponWeeks().next.start;

  try {
    await Order.saveOrder(
      orderid,
      { monday: { breakfast: true, lunch: false, dinner: false } },
      nextWeekStart,
      ownerEmail
    );

    const wrongUserClaim = await Order.claimOrder(orderid, otherEmail, `pay_wrong_${Date.now()}`);
    assert.strictEqual(wrongUserClaim, null, "claimOrder with a different email must return null");

    const results = await Promise.all(
      Array.from({ length: 10 }, () => Order.claimOrder(orderid, ownerEmail, paymentId))
    );

    const successes = results.filter((r) => r !== null).length;
    const nulls = results.filter((r) => r === null).length;

    console.log(`race-claim: total=${results.length}, claimed=${successes}, rejected=${nulls}, wrongUserNull=${wrongUserClaim === null}`);
    assert.strictEqual(successes, 1, `Expected 1 claim success, got ${successes}`);
    assert.strictEqual(nulls, 9, `Expected 9 null rejections, got ${nulls}`);
    console.log("PASS: Exactly 1 concurrent claimOrder succeeded and wrong-user claim returned null.");
  } finally {
    await Order.deleteOrder(orderid);
    await mongoose.disconnect();
  }
}

main().catch((err) => {
  console.error("race-claim failed:", err);
  process.exit(1);
});
