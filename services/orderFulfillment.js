const Order = require("../models/Order");
const Buyer = require("../models/Buyer");
const CouponWeek = require("./couponWeek");

/**
 * Idempotently claim an order and credit next-week coupons to the buyer.
 */
async function fulfillOrder({ orderid, paymentId, source, now = new Date() }) {
  const order = await Order.getOrder(orderid);
  if (!order) {
    return { ok: false, reason: "not_found" };
  }

  let claimed;
  try {
    claimed = await Order.claimOrder(orderid, order.email, paymentId);
  } catch (err) {
    if (err?.code === 11000) {
      return { ok: false, reason: "duplicate_payment_id" };
    }
    throw err;
  }

  if (!claimed) {
    return { ok: true, alreadyFulfilled: true };
  }

  const recordFailure = async (reason, extraError) => {
    try {
      await Order.setFulfillmentError(orderid, reason);
    } catch (err) {
      console.error("Failed to record fulfillmentError:", {
        orderid,
        paymentId,
        email: order.email,
        source,
        reason,
        error: err,
      });
    }
    console.error("Order fulfillment failed after claim:", {
      orderid,
      paymentId,
      email: order.email,
      source,
      reason,
      ...(extraError ? { error: extraError } : {}),
    });
    return { ok: false, reason };
  };

  const targetWeek = CouponWeek.getCouponWeeks(now).next.start;
  if (claimed.couponWeekStart !== targetWeek) {
    return await recordFailure("expired_week");
  }

  let saved;
  try {
    saved = await Buyer.saveOrder(order.email, claimed.selected, now);
  } catch (err) {
    return await recordFailure("save_error", err);
  }

  if (!saved) {
    return await recordFailure("already_bought");
  }

  return { ok: true, alreadyFulfilled: false };
}

module.exports = { fulfillOrder };
