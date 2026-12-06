const express = require("express");
const { validateWebhookSignature } = require("razorpay/dist/utils/razorpay-utils");
const { fulfillOrder } = require("../services/orderFulfillment");
const { webhookLimiter } = require("../middleware/rateLimiters");

const router = express.Router();

async function handleRazorpayWebhook(req, res) {
  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!webhookSecret || !webhookSecret.trim()) {
    console.error("RAZORPAY_WEBHOOK_SECRET is not configured");
    return res.status(500).json({ error: "Webhook secret not configured" });
  }

  const signature = req.get("X-Razorpay-Signature");
  if (
    typeof signature !== "string" ||
    !signature.trim() ||
    !Buffer.isBuffer(req.body) ||
    req.body.length === 0
  ) {
    return res.status(400).json({ error: "Missing webhook signature or body" });
  }

  const rawBody = req.body.toString("utf8");
  let isValid = false;
  try {
    isValid = validateWebhookSignature(rawBody, signature, webhookSecret);
  } catch {
    isValid = false;
  }

  if (!isValid) {
    return res.status(400).json({ error: "Invalid webhook signature" });
  }

  let event;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return res.status(400).json({ error: "Invalid webhook JSON payload" });
  }

  const eventName = event?.event;
  if (eventName === "payment.captured" || eventName === "order.paid") {
    const paymentEntity = event?.payload?.payment?.entity;
    const orderEntity = event?.payload?.order?.entity;
    const orderid = paymentEntity?.order_id || orderEntity?.id;
    const paymentId = paymentEntity?.id;

    if (!orderid || !paymentId) {
      return res.status(200).json({ received: true, ignored: true });
    }

    const result = await fulfillOrder({
      orderid,
      paymentId,
      source: "webhook",
    });
    return res.status(200).json({ received: true, ...result });
  }

  return res.status(200).json({ received: true, ignored: true });
}

router.post(
  "/razorpay",
  webhookLimiter,
  express.raw({ type: "application/json" }),
  (req, res, next) => {
    handleRazorpayWebhook(req, res).catch(next);
  }
);

module.exports = router;
module.exports.handleRazorpayWebhook = handleRazorpayWebhook;
