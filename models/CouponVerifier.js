const Buyer = require("./Buyer");
const CouponWeek = require("../services/couponWeek");

const BuyerModel = Buyer.getModel();
const VALID_MEALS = new Set(["breakfast", "lunch", "dinner"]);

// Validate a student's QR credentials and consume the selected meal coupon.
module.exports.checkCoupon = async function (data) {
    if (
        !data ||
        typeof data !== "object" ||
        typeof data.email !== "string" ||
        !data.email.trim() ||
        typeof data.secret !== "string" ||
        !data.secret.trim() ||
        data.secret.length > 128 ||
        typeof data.type !== "string" ||
        !VALID_MEALS.has(data.type)
    ) {
        return false;
    }

    await Buyer.synchronizeCouponWeeks(data.email);

    const day = CouponWeek.getCurrentISTWeekday();
    const fieldPath = "this." + day + "." + data.type;
    const updated = await BuyerModel.findOneAndUpdate(
        {
            email: data.email,
            secret: data.secret,
            [fieldPath]: true,
        },
        {
            $set: { [fieldPath]: false },
        },
        { new: true }
    );

    return Boolean(updated);
}
