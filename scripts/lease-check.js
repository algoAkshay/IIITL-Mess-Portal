const assert = require("assert");
const { connectTestDb } = require("./_testEnv");

const ReminderLog = require("../models/ReminderLog");

async function main() {
  const mongoose = await connectTestDb();
  const ReminderLogModel = ReminderLog.getModel();
  const keyRace = `lease-race-${Date.now()}`;
  const keyExpired = `lease-expired-${Date.now()}`;
  const keySent = `lease-sent-${Date.now()}`;

  try {
    await ReminderLogModel.syncIndexes();

    // 1) 2 parallel acquireLease calls -> exactly 1 succeeds
    const [r1, r2] = await Promise.all([
      ReminderLog.acquireLease(keyRace, 60000, { force: false }),
      ReminderLog.acquireLease(keyRace, 60000, { force: false }),
    ]);
    const parallelAcquired = [r1, r2].filter((r) => r.acquired).length;
    assert.strictEqual(parallelAcquired, 1, `Expected 1 parallel lease acquisition, got ${parallelAcquired}`);

    // 2) Expired "running" lease -> acquirable
    const past = new Date(Date.now() - 60000);
    await ReminderLogModel.create({ key: keyExpired, status: "running", leaseUntil: past });
    const expiredRes = await ReminderLog.acquireLease(keyExpired, 60000, { force: false });
    assert.strictEqual(expiredRes.acquired, true, "Expired running lease should be acquirable");

    // 3) "sent" without force -> not acquired; with force -> acquired
    await ReminderLogModel.create({ key: keySent, status: "sent", recipients: 10 });
    const sentNoForce = await ReminderLog.acquireLease(keySent, 60000, { force: false });
    assert.strictEqual(sentNoForce.acquired, false, "Sent job without force must not acquire lease");

    const sentWithForce = await ReminderLog.acquireLease(keySent, 60000, { force: true });
    assert.strictEqual(sentWithForce.acquired, true, "Sent job with force should acquire lease");

    console.log(
      `lease-check: parallelAcquired=${parallelAcquired}/2, expiredReclaimed=${expiredRes.acquired}, sentNoForce=${sentNoForce.acquired}, sentWithForce=${sentWithForce.acquired}`
    );
    console.log("PASS: Atomic job lease concurrency, expiry, and force rules verified.");
  } finally {
    await ReminderLogModel.deleteOne({ key: keyRace });
    await ReminderLogModel.deleteOne({ key: keyExpired });
    await ReminderLogModel.deleteOne({ key: keySent });
    await mongoose.disconnect();
  }
}

main().catch((err) => {
  console.error("lease-check failed:", err);
  process.exit(1);
});
