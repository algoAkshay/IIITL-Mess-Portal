const assert = require("assert");
const crypto = require("crypto");
const express = require("express");
const { connectTestDb } = require("./_testEnv");

const Buyer = require("../models/Buyer");
const Order = require("../models/Order");
const CouponWeek = require("../services/couponWeek");
const { fulfillOrder } = require("../services/orderFulfillment");
const webhookRouter = require("../routes/razorpayWebhook");

function signPayload(rawBody, secret) {
  return crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
}

async function main() {
  const mongoose = await connectTestDb();
  const BuyerModel = Buyer.getModel();
  const prevSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
  const webhookSecret = "test_razorpay_webhook_secret_check";
  process.env.RAZORPAY_WEBHOOK_SECRET = webhookSecret;

  const app = express();
  app.use("/api/webhooks", webhookRouter);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}/api/webhooks/razorpay`;

  const ts = Date.now();
  const email1 = `webhook-u1-${ts}@test.local`;
  const order1 = `order_wh1_${ts}`;
  const pay1 = `pay_wh1_${ts}`;

  const email2 = `webhook-u2-${ts}@test.local`;
  const order2 = `order_wh2_${ts}`;
  const pay2 = `pay_wh2_${ts}`;

  const nextWeekStart = CouponWeek.getCouponWeeks().next.start;
  const selected = {
    monday: { breakfast: true, lunch: false, dinner: false },
    tuesday: { breakfast: false, lunch: false, dinner: false },
    wednesday: { breakfast: false, lunch: false, dinner: false },
    thursday: { breakfast: false, lunch: false, dinner: false },
    friday: { breakfast: false, lunch: false, dinner: false },
    saturday: { breakfast: false, lunch: false, dinner: false },
    sunday: { breakfast: false, lunch: false, dinner: false },
  };

  try {
    await Order.saveOrder(order1, selected, nextWeekStart, email1);
    await Order.saveOrder(order2, selected, nextWeekStart, email2);

    const payload1 = JSON.stringify({
      event: "payment.captured",
      payload: { payment: { entity: { id: pay1, order_id: order1 } } },
    });
    const sig1 = signPayload(payload1, webhookSecret);

    // 1) Wrong signature -> 400
    const badRes = await fetch(baseUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Razorpay-Signature": "invalid_signature",
      },
      body: payload1,
    });
    assert.strictEqual(badRes.status, 400, `Expected 400 on bad signature, got ${badRes.status}`);

    // 2) Signed payment.captured -> credited once (200)
    const firstRes = await fetch(baseUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Razorpay-Signature": sig1,
      },
      body: payload1,
    });
    assert.strictEqual(firstRes.status, 200);
    const firstJson = await firstRes.json();
    assert.strictEqual(firstJson.ok, true);
    assert.strictEqual(firstJson.alreadyFulfilled, false);

    // 3) Replay same signed event 3 more times -> all 200, alreadyFulfilled: true
    const replayStatuses = [];
    for (let i = 0; i < 3; i++) {
      const r = await fetch(baseUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Razorpay-Signature": sig1,
        },
        body: payload1,
      });
      replayStatuses.push(r.status);
      const j = await r.json();
      assert.strictEqual(r.status, 200);
      assert.strictEqual(j.ok, true);
      assert.strictEqual(j.alreadyFulfilled, true);
    }

    const buyer1After = await BuyerModel.findOne({ email: email1 });
    const order1After = await Order.getOrder(order1);
    assert.strictEqual(buyer1After.next.monday.breakfast, true);
    assert.strictEqual(buyer1After.nextWeekStart, nextWeekStart);
    assert.strictEqual(order1After.consumed, true);
    assert.strictEqual(order1After.paymentId, pay1);

    // 4) Concurrent checkout + webhook fulfillOrder for same order -> credited once
    const [checkoutRes, webhookRes] = await Promise.all([
      fulfillOrder({ orderid: order2, paymentId: pay2, source: "checkout" }),
      fulfillOrder({ orderid: order2, paymentId: pay2, source: "webhook" }),
    ]);
    assert.strictEqual(checkoutRes.ok, true);
    assert.strictEqual(webhookRes.ok, true);
    const freshCount = [checkoutRes, webhookRes].filter((r) => r.alreadyFulfilled === false).length;
    const replayCount = [checkoutRes, webhookRes].filter((r) => r.alreadyFulfilled === true).length;
    assert.strictEqual(freshCount, 1, `Expected 1 fresh fulfillment, got ${freshCount}`);
    assert.strictEqual(replayCount, 1, `Expected 1 alreadyFulfilled, got ${replayCount}`);

    console.log(
      `webhook-check: badSig=${badRes.status}, first=${firstRes.status}(alreadyFulfilled=${firstJson.alreadyFulfilled}), replays=${replayStatuses.join(",")}, concurrentFresh=${freshCount}, concurrentAlreadyFulfilled=${replayCount}`
    );
    console.log("PASS: Webhook signature verification, idempotent retries, and concurrent checkout+webhook fulfillment verified.");
  } finally {
    if (prevSecret === undefined) delete process.env.RAZORPAY_WEBHOOK_SECRET;
    else process.env.RAZORPAY_WEBHOOK_SECRET = prevSecret;
    server.close();
    await BuyerModel.deleteOne({ email: email1 });
    await BuyerModel.deleteOne({ email: email2 });
    await Order.deleteOrder(order1);
    await Order.deleteOrder(order2);
    await mongoose.disconnect();
  }
}

main().catch((err) => {
  console.error("webhook-check failed:", err);
  process.exit(1);
});
