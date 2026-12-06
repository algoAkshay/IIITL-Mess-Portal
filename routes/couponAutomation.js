const express = require("express");
const router = express.Router();

const CouponReminder = require('../services/couponReminder');
const CouponRollover = require('../services/couponRollover');

router.post(
    "/sendCouponReminder",
    async (req, res) => {
        try {
            const result = await CouponReminder.sendWeeklyCouponReminder({ force: true });
            if (result.skipped) {
                return res.status(409).send(result);
            }
            res.send(result);
        } catch (e) {
            console.error(e);
            res.status(500).send({ error: "Failed to send coupon reminder" });
        }
    }
);

router.post(
    "/rolloverCoupons",
    async (req, res) => {
        try {
            const result = await CouponRollover.rolloverWeeklyCoupons({ force: true });
            if (result.skipped) {
                return res.status(409).send(result);
            }
            res.send(result);
        } catch (e) {
            console.error(e);
            res.status(500).send({ error: "Failed to rollover coupons" });
        }
    }
);

module.exports = router;
