const mongoose = require("mongoose");

const EXPECTED_MEALS = ["breakfast", "lunch", "dinner"];

const TimeSchema = mongoose.model("time", new mongoose.Schema({
    meal: { type: String, required: true, enum: EXPECTED_MEALS },
    time: { type: String, required: true },
    cost: { type: Number, required: true, min: 0 }
}));

function validateTimesPayload(times) {
    if (!Array.isArray(times) || times.length !== EXPECTED_MEALS.length) {
        return null;
    }

    const seen = new Set();
    const normalized = [];
    for (const item of times) {
        if (!item || typeof item !== "object" || Array.isArray(item)) return null;
        if (typeof item.meal !== "string" || !EXPECTED_MEALS.includes(item.meal) || seen.has(item.meal)) {
            return null;
        }
        if (typeof item.time !== "string" || !item.time.trim()) {
            return null;
        }
        if (typeof item.cost !== "number" || !Number.isFinite(item.cost) || item.cost < 0) {
            return null;
        }
        seen.add(item.meal);
        normalized.push({
            meal: item.meal,
            time: item.time.trim(),
            cost: item.cost,
        });
    }

    return seen.size === EXPECTED_MEALS.length ? normalized : null;
}

module.exports.validateTimesPayload = validateTimesPayload;

module.exports.getTimes = async function () {
    const Times = await TimeSchema.find({})
        .select({ _id: 0 });
    return Times;
}

module.exports.setTimes = async function (times) {
    const normalized = validateTimesPayload(times);
    if (!normalized) {
        const err = new Error("Invalid times payload");
        err.statusCode = 400;
        throw err;
    }

    await TimeSchema.bulkWrite(
        normalized.map((item) => ({
            updateOne: {
                filter: { meal: item.meal },
                update: { $set: item },
                upsert: true,
            },
        }))
    );
}

mongoose.connection.once('open', async () => {
    try {
        const count = await TimeSchema.countDocuments();
        if (count === 0) {
            const defaultTimes = [
                { meal: "breakfast", time: "8:00 AM", cost: 50 },
                { meal: "lunch", time: "1:00 PM", cost: 100 },
                { meal: "dinner", time: "8:00 PM", cost: 120 }
            ];
            await TimeSchema.insertMany(defaultTimes);
            console.log("Default time data inserted");
        }
    } catch (err) {
        console.error("Error populating default time data", err);
    }
});
