const assert = require("assert");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { performance } = require("perf_hooks");
const mongoose = require("mongoose");
const { getSafeTestUri } = require("./_testEnv");

const Buyer = require("../models/Buyer");
const CouponWeek = require("../services/couponWeek");
const adminRouter = require("../routes/admin");

const COUNT = 5000;
const RUNS = 5;
const BENCH_DATE = "2026-01-15";
const OUT_DIR = path.join(__dirname, "..", "loadtest-mess");
const BASELINE_JSON = path.join(OUT_DIR, "baseline.json");
const BASELINE_MD = path.join(OUT_DIR, "baseline.md");
const AFTER_MD = path.join(OUT_DIR, "after.md");

const IGNORED_COMMANDS = new Set([
  "hello",
  "ismaster",
  "isMaster",
  "ping",
  "buildInfo",
  "endSessions",
  "saslStart",
  "saslContinue",
]);

function createRng(seed = 0x12345678) {
  let state = seed >>> 0;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WEEK_DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const MEALS = ["breakfast", "lunch", "dinner"];

function randomWeek(rng, allFalse = false) {
  const week = {};
  for (const day of WEEK_DAYS) {
    week[day] = {};
    for (const meal of MEALS) {
      week[day][meal] = allFalse ? false : rng() < 0.55;
    }
  }
  return week;
}

function buildSyncedBuyers(weeks) {
  const rng = createRng(101);
  const docs = [];
  for (let i = 0; i < COUNT; i++) {
    const boughtNext = i % 2 === 0;
    docs.push({
      email: `bench-buyer-${String(i).padStart(4, "0")}@test.local`,
      secret: crypto.createHash("md5").update(`secret-${i}`).digest("hex"),
      bought: boughtNext,
      thisWeekStart: weeks.current.start,
      nextWeekStart: boughtNext ? weeks.next.start : null,
      this: randomWeek(rng, false),
      next: randomWeek(rng, !boughtNext),
    });
  }
  return docs;
}

function buildRolloverBuyers(weeks) {
  const rng = createRng(202);
  const prevWeekStart = CouponWeek.addDays(weeks.current.start, -7);
  const docs = [];
  for (let i = 0; i < COUNT; i++) {
    const bucket = i % 10;
    if (bucket < 3) {
      // Needs promotion: nextWeekStart === current.start
      docs.push({
        email: `bench-buyer-${String(i).padStart(4, "0")}@test.local`,
        secret: crypto.createHash("md5").update(`secret-${i}`).digest("hex"),
        bought: true,
        thisWeekStart: prevWeekStart,
        nextWeekStart: weeks.current.start,
        this: randomWeek(rng, false),
        next: randomWeek(rng, false),
      });
    } else if (bucket < 5) {
      // Stale expired buyer: needs clearing
      docs.push({
        email: `bench-buyer-${String(i).padStart(4, "0")}@test.local`,
        secret: crypto.createHash("md5").update(`secret-${i}`).digest("hex"),
        bought: true,
        thisWeekStart: prevWeekStart,
        nextWeekStart: prevWeekStart,
        this: randomWeek(rng, false),
        next: randomWeek(rng, false),
      });
    } else if (bucket < 8) {
      // Already current + bought next week
      docs.push({
        email: `bench-buyer-${String(i).padStart(4, "0")}@test.local`,
        secret: crypto.createHash("md5").update(`secret-${i}`).digest("hex"),
        bought: true,
        thisWeekStart: weeks.current.start,
        nextWeekStart: weeks.next.start,
        this: randomWeek(rng, false),
        next: randomWeek(rng, false),
      });
    } else {
      // Current week only, no next week
      docs.push({
        email: `bench-buyer-${String(i).padStart(4, "0")}@test.local`,
        secret: crypto.createHash("md5").update(`secret-${i}`).digest("hex"),
        bought: false,
        thisWeekStart: weeks.current.start,
        nextWeekStart: null,
        this: randomWeek(rng, false),
        next: randomWeek(rng, true),
      });
    }
  }
  return docs;
}

function buildDishRatings() {
  const rng = createRng(303);
  const docs = [];
  const baseTs = Date.UTC(2026, 0, 15, 8, 0, 0);
  const dishes = {
    breakfast: "Pav Bhaji, Milk and Bread",
    lunch: "Rajma, Rice, Roti",
    dinner: "Kadhai Paneer, Rice, Roti",
  };

  for (let i = 0; i < COUNT; i++) {
    const meal = MEALS[i % 3];
    const ts = new Date(baseTs + i * 1000);
    docs.push({
      email: `bench-rater-${String(i).padStart(4, "0")}@test.local`,
      day: "thursday",
      meal,
      dish: dishes[meal],
      rating: 1 + Math.floor(rng() * 5),
      date: BENCH_DATE,
      createdAt: ts,
      updatedAt: ts,
    });
  }
  return docs;
}

function getRouteHandler(router, method, routePath) {
  const layer = router.stack.find(
    (entry) => entry.route && entry.route.path === routePath && entry.route.methods[method]
  );
  if (!layer) {
    throw new Error(`Route handler not found: ${method.toUpperCase()} ${routePath}`);
  }
  return layer.route.stack[layer.route.stack.length - 1].handle;
}

async function invokeHandler(handler, req) {
  let statusCode = 200;
  let payload;
  const res = {
    status(code) {
      statusCode = code;
      return this;
    },
    send(data) {
      payload = data;
      return this;
    },
  };
  await handler(req, res);
  if (statusCode >= 400) {
    throw new Error(`Handler returned HTTP ${statusCode}: ${JSON.stringify(payload)}`);
  }
  return payload;
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

async function measureFiveRuns(mongoose, label, setupBeforeRun, fn) {
  const client = mongoose.connection.getClient();
  const durations = [];
  const peakHeapsMB = [];
  const dbCallCounts = [];
  let lastResult;

  for (let i = 0; i < RUNS; i++) {
    if (setupBeforeRun) {
      await setupBeforeRun();
    }
    if (typeof global.gc === "function") {
      global.gc();
    }

    let dbCalls = 0;
    const onCommand = (ev) => {
      if (!IGNORED_COMMANDS.has(ev.commandName)) {
        dbCalls += 1;
      }
    };

    const startHeap = process.memoryUsage().heapUsed;
    let peakHeap = startHeap;
    const sampler = setInterval(() => {
      const h = process.memoryUsage().heapUsed;
      if (h > peakHeap) peakHeap = h;
    }, 5);

    client.on("commandStarted", onCommand);
    const t0 = performance.now();
    try {
      lastResult = await fn();
    } finally {
      const elapsed = performance.now() - t0;
      client.off("commandStarted", onCommand);
      clearInterval(sampler);
      const endHeap = process.memoryUsage().heapUsed;
      if (endHeap > peakHeap) peakHeap = endHeap;

      durations.push(Number(elapsed.toFixed(2)));
      peakHeapsMB.push(Number(Math.max(0, (peakHeap - startHeap) / (1024 * 1024)).toFixed(2)));
      dbCallCounts.push(dbCalls);
      console.log(`[${label}] run ${i + 1}/${RUNS}: ${elapsed.toFixed(2)} ms, dbCalls=${dbCalls}`);
    }
  }

  return {
    label,
    runsMs: durations,
    medianMs: Number(median(durations).toFixed(2)),
    peakHeapIncreaseMB: Number(Math.max(...peakHeapsMB).toFixed(2)),
    medianHeapIncreaseMB: Number(median(peakHeapsMB).toFixed(2)),
    dbCalls: Math.round(median(dbCallCounts)),
    lastResult,
  };
}

function normalizeForHash(doc) {
  return {
    email: doc.email,
    bought: Boolean(doc.bought),
    thisWeekStart: doc.thisWeekStart ?? null,
    nextWeekStart: doc.nextWeekStart ?? null,
    this: WEEK_DAYS.reduce((acc, d) => {
      acc[d] = {
        breakfast: Boolean(doc.this?.[d]?.breakfast),
        lunch: Boolean(doc.this?.[d]?.lunch),
        dinner: Boolean(doc.this?.[d]?.dinner),
      };
      return acc;
    }, {}),
    next: WEEK_DAYS.reduce((acc, d) => {
      acc[d] = {
        breakfast: Boolean(doc.next?.[d]?.breakfast),
        lunch: Boolean(doc.next?.[d]?.lunch),
        dinner: Boolean(doc.next?.[d]?.dinner),
      };
      return acc;
    }, {}),
  };
}

async function hashBenchBuyers(BuyerModel) {
  const rows = await BuyerModel.find({ email: /^bench-buyer-/ })
    .sort({ email: 1 })
    .lean();
  const normalized = rows.map(normalizeForHash);
  return crypto.createHash("sha256").update(JSON.stringify(normalized)).digest("hex");
}

function getEnvSpecs() {
  const cpus = os.cpus();
  return {
    cpu: cpus[0]?.model?.trim() || "Unknown CPU",
    cores: cpus.length,
    ramGB: Number((os.totalmem() / (1024 ** 3)).toFixed(2)),
    db: "local Docker mongo:7",
  };
}

async function runBenchmark(mode) {
  const uri = getSafeTestUri();
  mongoose.set("sanitizeFilter", true);
  await mongoose.connect(uri, { monitorCommands: true });

  const BuyerModel = Buyer.getModel();
  await BuyerModel.syncIndexes();
  const DishRatingModel = mongoose.model("dishrating");
  const weeks = CouponWeek.getCouponWeeks();

  const mealsHandler = getRouteHandler(adminRouter, "post", "/meals");
  const dishRatingsHandler = getRouteHandler(adminRouter, "get", "/dishRatings");

  try {
    // 1) Benchmark meals count (POST /api/admin/meals)
    const syncedSeed = buildSyncedBuyers(weeks);
    await BuyerModel.deleteMany({ email: /^bench-/ });
    await BuyerModel.insertMany(syncedSeed);

    const mealsBench = await measureFiveRuns(
      mongoose,
      "admin/meals (5,000 buyers)",
      null,
      async () => invokeHandler(mealsHandler, { body: { week: "this" } })
    );
    const mealsOutput = mealsBench.lastResult;

    // 2) Benchmark dish ratings (GET /api/admin/dishRatings)
    const ratingSeed = buildDishRatings();
    await DishRatingModel.deleteMany({ date: BENCH_DATE });
    await DishRatingModel.insertMany(ratingSeed);

    const dishRatingsBench = await measureFiveRuns(
      mongoose,
      "admin/dishRatings (5,000 ratings)",
      null,
      async () => invokeHandler(dishRatingsHandler, { query: { date: BENCH_DATE } })
    );
    const dishRatingsOutput = JSON.parse(JSON.stringify(dishRatingsBench.lastResult));

    // 3) Benchmark Buyer.rolloverWeek (re-seed pre-rollover mix before each run)
    const rolloverSeed = buildRolloverBuyers(weeks);
    const rolloverBench = await measureFiveRuns(
      mongoose,
      "Buyer.rolloverWeek (5,000 buyers)",
      async () => {
        await BuyerModel.deleteMany({ email: /^bench-/ });
        await BuyerModel.insertMany(rolloverSeed);
      },
      async () => Buyer.rolloverWeek()
    );
    const rolloverStateHash = await hashBenchBuyers(BuyerModel);

    const specs = getEnvSpecs();
    const metrics = {
      meals: {
        medianMs: mealsBench.medianMs,
        runsMs: mealsBench.runsMs,
        peakHeapIncreaseMB: mealsBench.peakHeapIncreaseMB,
        dbCalls: mealsBench.dbCalls,
      },
      rollover: {
        medianMs: rolloverBench.medianMs,
        runsMs: rolloverBench.runsMs,
        peakHeapIncreaseMB: rolloverBench.peakHeapIncreaseMB,
        dbCalls: rolloverBench.dbCalls,
      },
      dishRatings: {
        medianMs: dishRatingsBench.medianMs,
        runsMs: dishRatingsBench.runsMs,
        peakHeapIncreaseMB: dishRatingsBench.peakHeapIncreaseMB,
        dbCalls: dishRatingsBench.dbCalls,
      },
    };

    fs.mkdirSync(OUT_DIR, { recursive: true });

    if (mode === "baseline") {
      fs.writeFileSync(
        BASELINE_JSON,
        JSON.stringify(
          {
            specs,
            metrics,
            outputs: {
              mealsOutput,
              rolloverStateHash,
              dishRatingsOutput,
            },
          },
          null,
          2
        )
      );

      const md = [
        "# Admin Scalability Benchmark — Baseline",
        "",
        `- **Machine CPU:** ${specs.cpu} (${specs.cores} logical cores)`,
        `- **Machine RAM:** ${specs.ramGB} GB`,
        `- **Database:** ${specs.db}`,
        `- **Dataset:** ${COUNT} Buyers, ${COUNT} DishRatings (fixed seed, ${RUNS} runs per operation)`,
        "",
        "| Operation | Median (ms) | Peak Heap Increase (MB) | DB Calls | Runs (ms) |",
        "|---|---:|---:|---:|---|",
        `| \`admin/meals\` (POST /api/admin/meals) | ${metrics.meals.medianMs} | ${metrics.meals.peakHeapIncreaseMB} | ${metrics.meals.dbCalls} | ${metrics.meals.runsMs.join(", ")} |`,
        `| \`Buyer.rolloverWeek\` | ${metrics.rollover.medianMs} | ${metrics.rollover.peakHeapIncreaseMB} | ${metrics.rollover.dbCalls} | ${metrics.rollover.runsMs.join(", ")} |`,
        `| \`admin/dishRatings\` (GET /api/admin/dishRatings) | ${metrics.dishRatings.medianMs} | ${metrics.dishRatings.peakHeapIncreaseMB} | ${metrics.dishRatings.dbCalls} | ${metrics.dishRatings.runsMs.join(", ")} |`,
        "",
        "## Baseline Verification Hashes / Outputs",
        "",
        `- **Post-rollover Buyer state SHA-256:** \`${rolloverStateHash}\``,
        `- **DishRatings summary:** \`${JSON.stringify(dishRatingsOutput.summary)}\` (${dishRatingsOutput.ratings.length} rows)`,
        `- **Meals count output:** \`${JSON.stringify(mealsOutput)}\``,
        "",
      ].join("\n");

      fs.writeFileSync(BASELINE_MD, md);
      console.log(md);
    } else {
      const baseline = JSON.parse(fs.readFileSync(BASELINE_JSON, "utf8"));

      assert.deepStrictEqual(mealsOutput, baseline.outputs.mealsOutput, "Meals output mismatch vs baseline!");
      assert.strictEqual(rolloverStateHash, baseline.outputs.rolloverStateHash, "Rollover Buyer state hash mismatch vs baseline!");
      assert.deepStrictEqual(dishRatingsOutput, baseline.outputs.dishRatingsOutput, "DishRatings output mismatch vs baseline!");

      const b = baseline.metrics;
      const md = [
        "# Admin Scalability Benchmark — Before vs After",
        "",
        `- **Machine CPU:** ${specs.cpu} (${specs.cores} logical cores)`,
        `- **Machine RAM:** ${specs.ramGB} GB`,
        `- **Database:** ${specs.db}`,
        `- **Dataset:** ${COUNT} Buyers, ${COUNT} DishRatings (fixed seed, ${RUNS} runs per operation)`,
        "",
        "| Operation | Before Median (ms) | After Median (ms) | Before Peak Heap (MB) | After Peak Heap (MB) | Before DB Calls | After DB Calls | Output Equality |",
        "|---|---:|---:|---:|---:|---:|---:|---|",
        `| \`admin/meals\` | ${b.meals.medianMs} | ${metrics.meals.medianMs} | ${b.meals.peakHeapIncreaseMB} | ${metrics.meals.peakHeapIncreaseMB} | ${b.meals.dbCalls} | ${metrics.meals.dbCalls} | PASS (exact match) |`,
        `| \`Buyer.rolloverWeek\` | ${b.rollover.medianMs} | ${metrics.rollover.medianMs} | ${b.rollover.peakHeapIncreaseMB} | ${metrics.rollover.peakHeapIncreaseMB} | ${b.rollover.dbCalls} | ${metrics.rollover.dbCalls} | PASS (SHA-256 match) |`,
        `| \`admin/dishRatings\` | ${b.dishRatings.medianMs} | ${metrics.dishRatings.medianMs} | ${b.dishRatings.peakHeapIncreaseMB} | ${metrics.dishRatings.peakHeapIncreaseMB} | ${b.dishRatings.dbCalls} | ${metrics.dishRatings.dbCalls} | PASS (exact match) |`,
        "",
        "## Output Equality Verification",
        "",
        `- **Meals output exact match:** PASS`,
        `- **Post-rollover Buyer state SHA-256:** \`${rolloverStateHash}\` (matches baseline \`${baseline.outputs.rolloverStateHash}\`)`,
        `- **DishRatings summary & rows exact match:** PASS (${dishRatingsOutput.ratings.length} rows)`,
        "",
        "## After Run Details (ms per run)",
        "",
        `- \`admin/meals\`: ${metrics.meals.runsMs.join(", ")}`,
        `- \`Buyer.rolloverWeek\`: ${metrics.rollover.runsMs.join(", ")}`,
        `- \`admin/dishRatings\`: ${metrics.dishRatings.runsMs.join(", ")}`,
        "",
      ].join("\n");

      fs.writeFileSync(AFTER_MD, md);
      console.log(md);
    }
  } finally {
    await BuyerModel.deleteMany({ email: /^bench-/ });
    await DishRatingModel.deleteMany({ date: BENCH_DATE });
    await mongoose.disconnect();
  }
}

const arg = process.argv[2];
const mode = arg === "--baseline" ? "baseline" : arg === "--after" ? "after" : fs.existsSync(BASELINE_JSON) ? "after" : "baseline";

runBenchmark(mode).catch((err) => {
  console.error("Benchmark failed:", err);
  process.exit(1);
});
