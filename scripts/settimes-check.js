const assert = require("assert");
const { connectTestDb } = require("./_testEnv");

const Time = require("../models/Time");
const adminRouter = require("../routes/admin");

function getSetTimeHandler() {
  const layer = adminRouter.stack.find(
    (entry) => entry.route && entry.route.path === "/setTime" && entry.route.methods.post
  );
  return layer.route.stack[layer.route.stack.length - 1].handle;
}

async function callSetTime(handler, times) {
  let statusCode = 200;
  let body;
  const res = {
    status(code) {
      statusCode = code;
      return this;
    },
    send(payload) {
      body = payload;
      return this;
    },
  };
  await handler({ body: { times } }, res);
  return { statusCode, body };
}

async function main() {
  const mongoose = await connectTestDb();
  const handler = getSetTimeHandler();
  const baselineTimes = [
    { meal: "breakfast", time: "8:00 AM", cost: 50 },
    { meal: "lunch", time: "1:00 PM", cost: 100 },
    { meal: "dinner", time: "8:00 PM", cost: 120 },
  ];
  const existing = await Time.getTimes();
  const snapshot = existing.length === 3 ? existing.map((t) => ({ meal: t.meal, time: t.time, cost: t.cost })) : baselineTimes;

  try {
    await Time.setTimes(snapshot);
    const before = await Time.getTimes();

    // 1) Invalid payload (negative cost & missing meal) -> 400 and original data unchanged
    const invalidRes = await callSetTime(handler, [
      { meal: "breakfast", time: "8:00 AM", cost: -10 },
      { meal: "lunch", time: "1:00 PM", cost: 100 },
    ]);
    assert.strictEqual(invalidRes.statusCode, 400, `Expected 400 on invalid times, got ${invalidRes.statusCode}`);
    const afterInvalid = await Time.getTimes();
    assert.deepStrictEqual(
      afterInvalid.map((t) => ({ meal: t.meal, time: t.time, cost: t.cost })).sort((a, b) => a.meal.localeCompare(b.meal)),
      before.map((t) => ({ meal: t.meal, time: t.time, cost: t.cost })).sort((a, b) => a.meal.localeCompare(b.meal)),
      "DB must remain unchanged after invalid setTime"
    );

    // 2) Valid payload -> 200 and updated
    const updatedPayload = [
      { meal: "breakfast", time: "8:15 AM", cost: 55 },
      { meal: "lunch", time: "1:15 PM", cost: 105 },
      { meal: "dinner", time: "8:15 PM", cost: 125 },
    ];
    const validRes = await callSetTime(handler, updatedPayload);
    assert.strictEqual(validRes.statusCode, 200, `Expected 200 on valid times, got ${validRes.statusCode}`);
    const afterValid = await Time.getTimes();
    assert.deepStrictEqual(
      afterValid.map((t) => ({ meal: t.meal, time: t.time, cost: t.cost })).sort((a, b) => a.meal.localeCompare(b.meal)),
      updatedPayload.sort((a, b) => a.meal.localeCompare(b.meal)),
      "DB should reflect valid setTime upsert"
    );

    console.log(`settimes-check: invalidStatus=${invalidRes.statusCode} (dataUnchanged=true), validStatus=${validRes.statusCode} (updated=true)`);
    console.log("PASS: Invalid setTime rejected with 400 leaving DB intact; valid setTime upserted cleanly.");
  } finally {
    await Time.setTimes(snapshot);
    await mongoose.disconnect();
  }
}

main().catch((err) => {
  console.error("settimes-check failed:", err);
  process.exit(1);
});
