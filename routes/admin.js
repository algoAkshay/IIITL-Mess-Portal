const express = require("express");
const router = express.Router();


const Menu = require('../models/Menu');
const Time = require('../models/Time');
const Buyer = require('../models/Buyer');
const DishRating = require('../models/DishRating');


router.post(
    "/setTime",
    async (req, res) => {
        try {
            if (!Time.validateTimesPayload(req.body?.times)) {
                return res.status(400).send({ error: "Invalid times payload" });
            }
            await Time.setTimes(req.body.times);
            res.send();
        } catch (e) {
            console.error(e);
            res.status(e.statusCode || 500).send({ error: e.statusCode === 400 ? e.message : "Failed to save times" });
        }
    }
);


router.post(
    "/setMenu",
    async (req, res) => {
        try {
            if (!Menu.validateMenusPayload(req.body?.menus)) {
                return res.status(400).send({ error: "Invalid menus payload" });
            }
            await Menu.setMenus(req.body.menus);
            res.send();
        } catch (e) {
            console.error(e);
            res.status(e.statusCode || 500).send({ error: e.statusCode === 400 ? e.message : "Failed to save menu" });
        }
    }
);


router.post(
    "/meals",
    async (req, res) => {
        try {
            const week = req.body?.week;
            if (week !== "this" && week !== "next") {
                return res.status(400).send({ error: "Invalid week" });
            }
            const processed = await Buyer.countMealsForWeek(week);
            res.send(processed);
        } catch (e) {
            console.error(e);
            res.status(500).send({ error: "Failed to count meals" });
        }
    }
);

router.get(
    "/dishRatings",
    async (req, res) => {
        try {
            const date = req.query?.date || new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
            const [summary, ratings] = await Promise.all([
                DishRating.getRatingSummaryForDate(date),
                DishRating.getRatingsForDate(date),
            ]);

            res.send({ date, summary, ratings });
        } catch (e) {
            console.error(e);
            res.status(500).send({ error: "Failed to fetch dish ratings" });
        }
    }
);


module.exports = router;
