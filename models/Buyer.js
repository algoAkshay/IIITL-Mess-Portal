const crypto = require("crypto");
const mongoose = require("mongoose");
const { trusted } = require("mongoose");
const User = require("./User");
const CouponWeek = require("../services/couponWeek");

function generateSecret() {
    return crypto.randomBytes(16).toString("hex");
}

const BuyerSchema = mongoose.model("buyer", new mongoose.Schema({
    email: { type: String, required: true, unique: true },
    secret: { type: String, required: true },
    bought: { type: Boolean, default: false },
    thisWeekStart: { type: String, default: null },
    nextWeekStart: { type: String, default: null },
    this: {
        monday: {
            breakfast: { type: Boolean, default: false },
            lunch: { type: Boolean, default: false },
            dinner: { type: Boolean, default: false }
        },
        tuesday: {
            breakfast: { type: Boolean, default: false },
            lunch: { type: Boolean, default: false },
            dinner: { type: Boolean, default: false }
        },
        wednesday: {
            breakfast: { type: Boolean, default: false },
            lunch: { type: Boolean, default: false },
            dinner: { type: Boolean, default: false }
        },
        thursday: {
            breakfast: { type: Boolean, default: false },
            lunch: { type: Boolean, default: false },
            dinner: { type: Boolean, default: false }
        },
        friday: {
            breakfast: { type: Boolean, default: false },
            lunch: { type: Boolean, default: false },
            dinner: { type: Boolean, default: false }
        },
        saturday: {
            breakfast: { type: Boolean, default: false },
            lunch: { type: Boolean, default: false },
            dinner: { type: Boolean, default: false }
        },
        sunday: {
            breakfast: { type: Boolean, default: false },
            lunch: { type: Boolean, default: false },
            dinner: { type: Boolean, default: false }
        }
    },
    next: {
        monday: {
            breakfast: { type: Boolean, default: false },
            lunch: { type: Boolean, default: false },
            dinner: { type: Boolean, default: false }
        },
        tuesday: {
            breakfast: { type: Boolean, default: false },
            lunch: { type: Boolean, default: false },
            dinner: { type: Boolean, default: false }
        },
        wednesday: {
            breakfast: { type: Boolean, default: false },
            lunch: { type: Boolean, default: false },
            dinner: { type: Boolean, default: false }
        },
        thursday: {
            breakfast: { type: Boolean, default: false },
            lunch: { type: Boolean, default: false },
            dinner: { type: Boolean, default: false }
        },
        friday: {
            breakfast: { type: Boolean, default: false },
            lunch: { type: Boolean, default: false },
            dinner: { type: Boolean, default: false }
        },
        saturday: {
            breakfast: { type: Boolean, default: false },
            lunch: { type: Boolean, default: false },
            dinner: { type: Boolean, default: false }
        },
        sunday: {
            breakfast: { type: Boolean, default: false },
            lunch: { type: Boolean, default: false },
            dinner: { type: Boolean, default: false }
        }
    }
}));

function emptyWeek() {
    return {
        monday: { breakfast: false, lunch: false, dinner: false },
        tuesday: { breakfast: false, lunch: false, dinner: false },
        wednesday: { breakfast: false, lunch: false, dinner: false },
        thursday: { breakfast: false, lunch: false, dinner: false },
        friday: { breakfast: false, lunch: false, dinner: false },
        saturday: { breakfast: false, lunch: false, dinner: false },
        sunday: { breakfast: false, lunch: false, dinner: false }
    };
}

function hasCoupons(week) {
    return Object.values(week || {}).some((day) =>
        Object.values(day || {}).some(Boolean)
    );
}

function computeSynchronizedBuyerState(buyer, weeks) {
    const blankWeek = emptyWeek();
    let thisWeek = buyer.this || blankWeek;
    let nextWeek = buyer.next || blankWeek;
    let thisWeekStart = buyer.thisWeekStart;
    let nextWeekStart = buyer.nextWeekStart;

    // Documents created before week keys existed cannot be assigned safely, so expire them.
    if (!thisWeekStart && !nextWeekStart) {
        thisWeek = blankWeek;
        nextWeek = blankWeek;
        thisWeekStart = weeks.current.start;
        nextWeekStart = null;
    } else {
        if (nextWeekStart === weeks.current.start) {
            thisWeek = nextWeek;
            thisWeekStart = weeks.current.start;
            nextWeek = blankWeek;
            nextWeekStart = null;
        } else if (thisWeekStart !== weeks.current.start) {
            thisWeek = blankWeek;
            thisWeekStart = weeks.current.start;
        }

        if (nextWeekStart !== weeks.next.start) {
            nextWeek = blankWeek;
            nextWeekStart = null;
        }
    }

    const bought = nextWeekStart === weeks.next.start && hasCoupons(nextWeek);
    const needsUpdate =
        thisWeekStart !== buyer.thisWeekStart ||
        nextWeekStart !== buyer.nextWeekStart ||
        bought !== Boolean(buyer.bought);

    return {
        needsUpdate,
        updateFields: { this: thisWeek, next: nextWeek, thisWeekStart, nextWeekStart, bought },
    };
}

async function synchronizeCouponWeeks(email, now = new Date()) {
    const buyer = await BuyerSchema.findOne({ email });
    if (!buyer) return null;

    const weeks = CouponWeek.getCouponWeeks(now);
    const { needsUpdate, updateFields } = computeSynchronizedBuyerState(buyer, weeks);

    if (needsUpdate) {
        await BuyerSchema.updateOne(
            {
                _id: buyer._id,
                thisWeekStart: buyer.thisWeekStart ?? null,
                nextWeekStart: buyer.nextWeekStart ?? null,
            },
            updateFields
        );
    }
    return await BuyerSchema.findById(buyer._id).select({ _id: 0 });
}

// Get the user details 
module.exports.getBuyer = async function (email, now = new Date()) {
    const Buyer = await BuyerSchema.findOneAndUpdate(
        { email: email },
        {
            $setOnInsert: {
                bought: false,
                secret: generateSecret(),
                this: {
                    monday: {
                        breakfast: false,
                        lunch: false,
                        dinner: false
                    },
                    tuesday: {
                        breakfast: false,
                        lunch: false,
                        dinner: false
                    },
                    wednesday: {
                        breakfast: false,
                        lunch: false,
                        dinner: false
                    },
                    thursday: {
                        breakfast: false,
                        lunch: false,
                        dinner: false
                    },
                    friday: {
                        breakfast: false,
                        lunch: false,
                        dinner: false
                    },
                    saturday: {
                        breakfast: false,
                        lunch: false,
                        dinner: false
                    },
                    sunday: {
                        breakfast: false,
                        lunch: false,
                        dinner: false
                    }
                },
                next: {
                    monday: {
                        breakfast: false,
                        lunch: false,
                        dinner: false
                    },
                    tuesday: {
                        breakfast: false,
                        lunch: false,
                        dinner: false
                    },
                    wednesday: {
                        breakfast: false,
                        lunch: false,
                        dinner: false
                    },
                    thursday: {
                        breakfast: false,
                        lunch: false,
                        dinner: false
                    },
                    friday: {
                        breakfast: false,
                        lunch: false,
                        dinner: false
                    },
                    saturday: {
                        breakfast: false,
                        lunch: false,
                        dinner: false
                    },
                    sunday: {
                        breakfast: false,
                        lunch: false,
                        dinner: false
                    }
                }
            }
        },
        { new: true, upsert: true }
    ).select({ _id: 0 });
    const synced = await synchronizeCouponWeeks(email, now) || Buyer;
    if (synced && (!synced.secret || synced.secret.length < 32)) {
        const upgraded = await BuyerSchema.findOneAndUpdate(
            { email, secret: synced.secret ?? null },
            { $set: { secret: generateSecret() } },
            { new: true }
        ).select({ _id: 0 });
        return upgraded || await BuyerSchema.findOne({ email }).select({ _id: 0 });
    }
    return synced;
}

// Resets the user secret 
module.exports.resetSecret = async function (email) {
    const Buyer = await BuyerSchema.findOneAndUpdate(
        { email: email },
        { secret: generateSecret() },
        { new: true }
    ).select({ _id: 0 });
    return Buyer;
}

// Save the purchased coupons 
module.exports.saveOrder = async function (email, data, now = new Date()) {
    await module.exports.getBuyer(email, now);
    const weeks = CouponWeek.getCouponWeeks(now);
    const result = await BuyerSchema.updateOne(
        { email, nextWeekStart: trusted({ $ne: weeks.next.start }) },
        { next: data, nextWeekStart: weeks.next.start, bought: true }
    );
    return result.modifiedCount === 1;
}

// Check if the user has already bought the coupons for the coming week
module.exports.boughtNextWeek = async function (email, now = new Date()) {
    const buyer = await module.exports.getBuyer(email, now);
    const weeks = CouponWeek.getCouponWeeks(now);
    return {
        bought: buyer.bought && buyer.nextWeekStart === weeks.next.start,
        period: weeks.next,
    };
}

// Returns details of all the users
module.exports.allBuyers = async function () {
    const Buyers = await BuyerSchema.find({});
    return Buyers;
}

const WEEK_DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const MEAL_KEYS = ["breakfast", "lunch", "dinner"];

// Aggregate active meal coupon counts for "this" or "next" week directly in MongoDB.
module.exports.countMealsForWeek = async function (week, now = new Date()) {
    const weeks = CouponWeek.getCouponWeeks(now);
    const isThis = week === "this";
    const weekField = isThis ? "this" : "next";
    const matchFilter = isThis
        ? { thisWeekStart: weeks.current.start }
        : { nextWeekStart: weeks.next.start };

    const groupStage = { _id: null };
    for (const day of WEEK_DAYS) {
        for (const meal of MEAL_KEYS) {
            groupStage[`${day}_${meal}`] = {
                $sum: {
                    $cond: [{ $eq: [`$${weekField}.${day}.${meal}`, true] }, 1, 0],
                },
            };
        }
    }

    const [agg] = await BuyerSchema.aggregate([
        { $match: matchFilter },
        { $group: groupStage },
    ]);

    return WEEK_DAYS.map((day) => ({
        day,
        breakfast: agg?.[`${day}_breakfast`] || 0,
        lunch: agg?.[`${day}_lunch`] || 0,
        dinner: agg?.[`${day}_dinner`] || 0,
    }));
};

// Returns registered users who have not bought coupons for the coming week.
module.exports.usersMissingNextWeekCoupon = async function () {
    await module.exports.rolloverWeek();
    const boughtEmails = await BuyerSchema.distinct("email", { bought: true });
    return await User.find({ email: trusted({ $nin: boughtEmails }) })
        .select({ _id: 0, displayName: 1, email: 1 });
}

const ROLLOVER_BATCH_SIZE = 500;

// Move purchased next-week coupons into the active week and clear next-week state.
module.exports.rolloverWeek = async function (now = new Date()) {
    const weeks = CouponWeek.getCouponWeeks(now);
    const cursor = BuyerSchema.find({})
        .select({ _id: 1, bought: 1, thisWeekStart: 1, nextWeekStart: 1, this: 1, next: 1 })
        .lean()
        .cursor({ batchSize: ROLLOVER_BATCH_SIZE });

    let processed = 0;
    let batch = [];

    for await (const buyer of cursor) {
        processed += 1;
        const { needsUpdate, updateFields } = computeSynchronizedBuyerState(buyer, weeks);
        if (!needsUpdate) continue;

        batch.push({
            updateOne: {
                filter: {
                    _id: buyer._id,
                    thisWeekStart: buyer.thisWeekStart ?? null,
                    nextWeekStart: buyer.nextWeekStart ?? null,
                },
                update: { $set: updateFields },
            },
        });

        if (batch.length >= ROLLOVER_BATCH_SIZE) {
            await BuyerSchema.bulkWrite(batch, { ordered: false });
            batch = [];
        }
    }

    if (batch.length > 0) {
        await BuyerSchema.bulkWrite(batch, { ordered: false });
    }

    return processed;
}

// Expose the buyer model and week synchronization to feature services that
// validate already-issued meal coupons.
module.exports.getModel = function () {
    return BuyerSchema;
}

module.exports.synchronizeCouponWeeks = synchronizeCouponWeeks;
module.exports.generateSecret = generateSecret;
