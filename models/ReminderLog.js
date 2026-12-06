const mongoose = require("mongoose");
const { trusted } = require("mongoose");

const DEFAULT_JOB_LEASE_MS = 15 * 60 * 1000;

function getJobLeaseMs() {
    const parsed = Number.parseInt(process.env.JOB_LEASE_MS, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_JOB_LEASE_MS;
}

const ReminderLogModel = mongoose.model("reminderLog", new mongoose.Schema({
    key: { type: String, required: true, unique: true },
    status: { type: String, enum: ["running", "sent", "failed"], default: "running" },
    leaseUntil: { type: Date },
    recipients: { type: Number, default: 0 },
    error: { type: String },
    sentAt: { type: Date },
}, { timestamps: true }));

/**
 * Atomically acquire or reclaim an expired job lease for the given key.
 */
module.exports.acquireLease = async function (key, leaseMs = getJobLeaseMs(), options = {}) {
    const force = Boolean(options?.force);
    const now = options?.now ? new Date(options.now) : new Date();
    const leaseUntil = new Date(now.getTime() + leaseMs);

    const filter = {
        key,
        $or: [
            { status: trusted({ $ne: "running" }) },
            { leaseUntil: trusted({ $lt: now }) },
            { leaseUntil: null },
        ],
    };
    if (!force) {
        filter.status = trusted({ $ne: "sent" });
    }

    try {
        const log = await ReminderLogModel.findOneAndUpdate(
            filter,
            {
                $set: { status: "running", leaseUntil },
                $unset: { error: "" },
            },
            { upsert: true, new: true }
        );
        return { acquired: Boolean(log), log };
    } catch (err) {
        if (err?.code === 11000) {
            return { acquired: false, log: null };
        }
        throw err;
    }
};

module.exports.markSent = async function (key, recipients) {
    await ReminderLogModel.updateOne(
        { key },
        { status: "sent", recipients, sentAt: new Date(), $unset: { error: "", leaseUntil: "" } }
    );
};

module.exports.markFailed = async function (key, error) {
    await ReminderLogModel.updateOne(
        { key },
        { status: "failed", error: String(error).slice(0, 1000), $unset: { leaseUntil: "" } }
    );
};

module.exports.getJobLeaseMs = getJobLeaseMs;
module.exports.getModel = function () {
    return ReminderLogModel;
};
