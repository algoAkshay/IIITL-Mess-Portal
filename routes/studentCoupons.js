const express = require("express");
const router = express.Router();
const Razorpay = require("razorpay");

const Buyer = require("../models/Buyer");
const Time = require("../models/Time");
const Order = require("../models/Order");
const CouponWeek = require("../services/couponWeek");
const { fulfillOrder } = require("../services/orderFulfillment");
const {
  resetSecretLimiter,
  createOrderLimiter,
  checkOrderLimiter,
} = require("../middleware/rateLimiters");

const { validatePaymentVerification } = require("razorpay/dist/utils/razorpay-utils");

const WEEK_DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const MEAL_KEYS = ["breakfast", "lunch", "dinner"];

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Validate and normalize selected meal map to the 7 weekdays and 3 meal booleans.
 */
function sanitizeSelectedMeals(rawSelected) {
  if (!isPlainObject(rawSelected)) return null;

  const dayKeys = Object.keys(rawSelected);
  if (dayKeys.length === 0) return null;

  for (const day of dayKeys) {
    if (!WEEK_DAYS.includes(day)) return null;
    const meals = rawSelected[day];
    if (!isPlainObject(meals)) return null;
    for (const [meal, value] of Object.entries(meals)) {
      if (!MEAL_KEYS.includes(meal) || typeof value !== "boolean") {
        return null;
      }
    }
  }

  const normalized = {};
  for (const day of WEEK_DAYS) {
    const source = rawSelected[day] || {};
    normalized[day] = {
      breakfast: Boolean(source.breakfast),
      lunch: Boolean(source.lunch),
      dinner: Boolean(source.dinner),
    };
  }
  return normalized;
}

function toNumber(n, fallback = 0) {
  const x = Number(n);
  return Number.isFinite(x) ? x : fallback;
}

function calculateTotalFromSelection(selected, costsByMeal) {
  let total = 0;
  for (const val of Object.values(selected || {})) {
    if (val?.breakfast) total += costsByMeal.breakfast || 0;
    if (val?.lunch)     total += costsByMeal.lunch || 0;
    if (val?.dinner)    total += costsByMeal.dinner || 0;
  }
  return total;
}

router.get("/data", async (req, res) => {
  try { res.send(await Buyer.getBuyer(req.user?.email)); }
  catch (e) { console.error(e); res.status(500).send({ error: "Failed to fetch buyer data" }); }
});

router.post("/resetSecret", resetSecretLimiter, async (req, res) => {
  try {
    const buyer = await Buyer.resetSecret(req.user?.email);
    if (!buyer) return res.status(404).send({ error: "Buyer not found" });
    res.send(buyer);
  } catch (e) {
    console.error(e);
    res.status(500).send({ error: "Failed to reset secret" });
  }
});

router.get("/boughtNextWeek", async (req, res) => {
  try { res.send(await Buyer.boughtNextWeek(req.user?.email)); }
  catch (e) { console.error(e); res.status(500).send({ error: "Failed to fetch next week status" }); }
});


async function createOrderHandler(req, res, options = {}) {
  try {
    const now = options.now ? new Date(options.now) : new Date();
    if (CouponWeek.isWithinOrderCutoff(now)) {
      const cutoffMinutes = CouponWeek.getOrderCutoffMinutes();
      return res.status(409).send({
        error: `Ordering is closed within ${cutoffMinutes} minutes of the weekly coupon rollover`,
      });
    }

    const couponStatus = await Buyer.boughtNextWeek(req.user?.email, now);
    if (couponStatus.bought) {
      return res.status(409).send({ error: `Coupons for ${couponStatus.period.label} have already been bought` });
    }

    const costs = await Time.getTimes(); 
    const priceByMeal = {};
    for (const c of costs) priceByMeal[c.meal] = toNumber(c.cost, 0);

    const selected = sanitizeSelectedMeals(req.body?.selected);
    if (!selected) {
      return res.status(400).send({ error: "Invalid meal selection" });
    }

    const total = calculateTotalFromSelection(selected, priceByMeal);
    const paise = Math.round(toNumber(total, 0) * 100);
    if (!Number.isFinite(paise) || paise <= 0) {
      return res.status(400).send({ error: "Invalid total amount" });
    }

    const keyId = process.env.PAY_ID;
    const createRazorpayOrder =
      options.createRazorpayOrder ||
      (async (orderParams) => {
        const instance = new Razorpay({ key_id: keyId, key_secret: process.env.PAY_SECRET });
        return await instance.orders.create(orderParams);
      });

    const order = await createRazorpayOrder({
      amount: paise,
      currency: "INR",
      notes: { source: "IIITL MESS PORTAL" },
    });

    await Order.saveOrder(order.id, selected, couponStatus.period.start, req.user?.email);

    console.log("createOrder", {
      env: keyId?.startsWith("rzp_test_") ? "TEST" : "LIVE",
      id: order.id, amount: order.amount
    });

    res.send({ id: order.id, amount: order.amount, currency: order.currency, key: keyId });
  } catch (e) {
    console.error("createOrder error:", e);
    res.status(500).send({ error: "Failed to create order" });
  }
}

router.post("/createOrder", createOrderLimiter, (req, res) => createOrderHandler(req, res));

router.post("/checkOrder", checkOrderLimiter, async (req, res) => {
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body || {};
    if (
      typeof razorpay_order_id !== "string" || !razorpay_order_id.trim() ||
      typeof razorpay_payment_id !== "string" || !razorpay_payment_id.trim() ||
      typeof razorpay_signature !== "string" || !razorpay_signature.trim()
    ) {
      return res.status(400).send({ ok: false, error: "Missing payment fields" });
    }

    const isValid = validatePaymentVerification(
      { order_id: razorpay_order_id, payment_id: razorpay_payment_id },
      razorpay_signature,
      process.env.PAY_SECRET
    );
    if (!isValid) {
      return res.status(400).send({ ok: false, error: "Invalid payment signature" });
    }

    const userEmail = req.user?.email;
    const order = await Order.getOrder(razorpay_order_id);
    if (!order) {
      return res.status(404).send({ ok: false, error: "Order not found" });
    }
    if (order.email !== userEmail) {
      return res.status(409).send({ ok: false, error: "order already used or not yours" });
    }

    const result = await fulfillOrder({
      orderid: razorpay_order_id,
      paymentId: razorpay_payment_id,
      source: "checkout",
    });

    if (result.ok) {
      return res.send(true);
    }
    if (result.reason === "not_found") {
      return res.status(404).send({ ok: false, error: "Order not found" });
    }

    const errorMessage =
      result.reason === "expired_week"
        ? "This payment order is for an expired coupon week"
        : result.reason === "already_bought"
          ? "Coupons for the coming week have already been bought"
          : "Could not credit coupons for this order";

    return res.status(409).send({ ok: false, error: errorMessage });
  } catch (e) {
    console.error("checkOrder error:", e);
    return res.status(500).send({ ok: false, error: "Failed to verify order" });
  }
});

module.exports = router;
module.exports.createOrderHandler = createOrderHandler;
