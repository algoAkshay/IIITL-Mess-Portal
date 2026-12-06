const express = require("express");
const router = express.Router();

const CouponVerifier = require("../models/CouponVerifier");
const Menu = require("../models/Menu");
const DishRating = require("../models/DishRating");
const requireScanner = require("../middleware/requireScanner");
const { redeemLimiter } = require("../middleware/rateLimiters");

const VALID_MEALS = new Set(["breakfast", "lunch", "dinner"]);

router.post("/checkCoupon", redeemLimiter, requireScanner, async (req, res) => {
  try {
    const { email, secret, type } = req.body || {};
    if (
      typeof email !== "string" ||
      !email.trim() ||
      typeof secret !== "string" ||
      !secret.trim() ||
      secret.length > 128 ||
      typeof type !== "string" ||
      !VALID_MEALS.has(type)
    ) {
      return res.status(400).send({ error: "Invalid coupon payload" });
    }

    res.send(await CouponVerifier.checkCoupon({ email, secret, type }));
  } catch (e) {
    console.error(e);
    res.status(500).send({ error: "Failed to check coupon" });
  }
});

function getCurrentISTDateMeta() {
  const now = new Date();
  const day = now.toLocaleDateString("en-US", { weekday: "long", timeZone: "Asia/Kolkata" }).toLowerCase();
  const date = now.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  return { day, date };
}

router.get("/dishRatings/today", async (req, res) => {
  try {
    const { day, date } = getCurrentISTDateMeta();
    const menu = await Menu.getMenu();
    const dayMenu = menu.find((m) => m.day === day);
    if (!dayMenu) return res.status(404).send({ error: "Menu not found for current day" });

    const ratings = await DishRating.getUserRatingsForDate(req.user?.email, date);
    const ratingsByMeal = {};
    for (const r of ratings) ratingsByMeal[r.meal] = r.rating;

    res.send({ day, date, dayMenu, ratings: ratingsByMeal });
  } catch (e) {
    console.error(e);
    res.status(500).send({ error: "Failed to fetch dish rating data" });
  }
});

router.post("/dishRatings", async (req, res) => {
  try {
    const { meal, rating } = req.body || {};
    const normalizedMeal = String(meal || "").toLowerCase();
    const numericRating = Number(rating);
    if (!["breakfast", "lunch", "dinner"].includes(normalizedMeal) || !Number.isInteger(numericRating) || numericRating < 1 || numericRating > 5) {
      return res.status(400).send({ error: "Invalid meal or rating" });
    }

    const { day, date } = getCurrentISTDateMeta();
    const menu = await Menu.getMenu();
    const dayMenu = menu.find((m) => m.day === day);
    if (!dayMenu) return res.status(404).send({ error: "Menu not found for current day" });

    await DishRating.saveRating({
      email: req.user?.email,
      day,
      meal: normalizedMeal,
      dish: dayMenu[normalizedMeal],
      rating: numericRating,
      date
    });
    res.send({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).send({ error: "Failed to save rating" });
  }
});

module.exports = router;
