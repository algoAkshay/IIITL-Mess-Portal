const assert = require("assert");
const { connectTestDb } = require("./_testEnv");

const Buyer = require("../models/Buyer");
const Order = require("../models/Order");
const Time = require("../models/Time");
const CouponWeek = require("../services/couponWeek");
const { fulfillOrder } = require("../services/orderFulfillment");
const { createOrderHandler } = require("../routes/studentCoupons");

async function invokeCreateOrder(email, selected, now, mockOrderId) {
  let statusCode = 200;
  let body;
  const req = {
    user: { email },
    body: { selected },
  };
  const res = {
    status(code) {
      statusCode = code;
      return this;
    },
    send(payload) {
      body = payload;
      return this;
    },
  };

  await createOrderHandler(req, res, {
    now,
    createRazorpayOrder: async ({ amount, currency }) => ({
      id: mockOrderId,
      amount,
      currency,
    }),
  });
  return { statusCode, body };
}

async function main() {
  const mongoose = await connectTestDb();
  const BuyerModel = Buyer.getModel();
  const ts = Date.now();
  const email = `cutoff-${ts}@test.local`;
  const mockOrderId = `order_cutoff_${ts}`;
  const paymentId = `pay_cutoff_${ts}`;

  const selected = {
    monday: { breakfast: true, lunch: false, dinner: false },
  };

  // Ensure Time prices exist for createOrder calculation
  const existingTimes = await Time.getTimes();
  if (existingTimes.length === 0) {
    await Time.setTimes([
      { meal: "breakfast", time: "8:00 AM", cost: 50 },
      { meal: "lunch", time: "1:00 PM", cost: 100 },
      { meal: "dinner", time: "8:00 PM", cost: 120 },
    ]);
  }

  // Sunday 23:50 IST (10 minutes before Monday 00:00 IST rollover -> inside default 15-min cutoff)
  const insideCutoffNow = new Date("2026-12-06T23:50:00.000+05:30");
  // Sunday 23:40 IST (20 minutes before Monday 00:00 IST rollover -> outside 15-min cutoff)
  const outsideCutoffNow = new Date("2026-12-06T23:40:00.000+05:30");
  // Monday 00:05 IST (after week rolled over -> order created for 2026-12-07 is now expired_week)
  const expiredWeekNow = new Date("2026-12-07T00:05:00.000+05:30");

  try {
    // 1) Inside cutoff -> createOrder rejected with 409
    const insideRes = await invokeCreateOrder(email, selected, insideCutoffNow, `order_unused_${ts}`);
    assert.strictEqual(insideRes.statusCode, 409, `Expected 409 inside cutoff, got ${insideRes.statusCode}`);

    // 2) Outside cutoff -> createOrder allowed (200)
    const outsideRes = await invokeCreateOrder(email, selected, outsideCutoffNow, mockOrderId);
    assert.strictEqual(outsideRes.statusCode, 200, `Expected 200 outside cutoff, got ${outsideRes.statusCode}`);
    assert.strictEqual(outsideRes.body.id, mockOrderId);

    // 3) Payment arrives after week boundary -> fulfillOrder must NOT credit and sets fulfillmentError = "expired_week"
    const fulfillRes = await fulfillOrder({
      orderid: mockOrderId,
      paymentId,
      source: "webhook",
      now: expiredWeekNow,
    });
    assert.strictEqual(fulfillRes.ok, false);
    assert.strictEqual(fulfillRes.reason, "expired_week");

    const orderAfter = await Order.getOrder(mockOrderId);
    const buyerAfter = await BuyerModel.findOne({ email });
    assert.strictEqual(orderAfter.consumed, true);
    assert.strictEqual(orderAfter.fulfillmentError, "expired_week");
    assert.strictEqual(buyerAfter.bought, false);
    assert.strictEqual(buyerAfter.next.monday.breakfast, false);

    console.log(
      `cutoff-check: insideStatus=${insideRes.statusCode}, outsideStatus=${outsideRes.statusCode}, expiredFulfill=${fulfillRes.ok}:${fulfillRes.reason}, orderError=${orderAfter.fulfillmentError}, buyerBought=${buyerAfter.bought}`
    );
    console.log("PASS: Cutoff window and expired-week payment handling verified.");
  } finally {
    await BuyerModel.deleteOne({ email });
    await Order.deleteOrder(mockOrderId);
    await mongoose.disconnect();
  }
}

main().catch((err) => {
  console.error("cutoff-check failed:", err);
  process.exit(1);
});
