const mongoose = require("mongoose");

const EXPECTED_DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];

const MenuSchema = mongoose.model("menuitem", new mongoose.Schema({
    day: { type: String, required: true, enum: EXPECTED_DAYS },
    breakfast: { type: String, required: true },
    lunch: { type: String, required: true },
    dinner: { type: String, required: true }
}));

function validateMenusPayload(menus) {
    if (!Array.isArray(menus) || menus.length !== EXPECTED_DAYS.length) {
        return null;
    }

    const seen = new Set();
    const normalized = [];
    for (const item of menus) {
        if (!item || typeof item !== "object" || Array.isArray(item)) return null;
        if (typeof item.day !== "string" || !EXPECTED_DAYS.includes(item.day) || seen.has(item.day)) {
            return null;
        }
        if (
            typeof item.breakfast !== "string" || !item.breakfast.trim() ||
            typeof item.lunch !== "string" || !item.lunch.trim() ||
            typeof item.dinner !== "string" || !item.dinner.trim()
        ) {
            return null;
        }
        seen.add(item.day);
        normalized.push({
            day: item.day,
            breakfast: item.breakfast.trim(),
            lunch: item.lunch.trim(),
            dinner: item.dinner.trim(),
        });
    }

    return seen.size === EXPECTED_DAYS.length ? normalized : null;
}

module.exports.validateMenusPayload = validateMenusPayload;

// Get the weekly menu
module.exports.getMenu = async function () {
    const menuItems = await MenuSchema.find({})
        .select({ _id: 0 });
    return menuItems;
}

// Set the weekly menu
module.exports.setMenus = async function (menus) {
    const normalized = validateMenusPayload(menus);
    if (!normalized) {
        const err = new Error("Invalid menus payload");
        err.statusCode = 400;
        throw err;
    }

    await MenuSchema.bulkWrite(
        normalized.map((item) => ({
            updateOne: {
                filter: { day: item.day },
                update: { $set: item },
                upsert: true,
            },
        }))
    );
}

// Auto-populate default menu data if collection is empty
mongoose.connection.once('open', async () => {
    try {
        const count = await MenuSchema.countDocuments();
        if (count === 0) {
            const defaultMenus = [
    { 
        day: "monday", 
        breakfast: "Pav Bhaji, Milk and Bread", 
        lunch: "Chole, Puri, Dahi, Rice", 
        dinner: "Aloo Palwal, Arhar Dal, Rice, Roti, Salad" 
    },
    { 
        day: "tuesday", 
        breakfast: "Medu Vada with Sambhar, Milk and Bread", 
        lunch: "Rajma, Rice, Roti", 
        dinner: "Masala Bhindi, Arhar Dal, Rice, Roti, Salad" 
    },
    { 
        day: "wednesday", 
        breakfast: "Aloo Parantha with Curd, Milk and Bread", 
        lunch: "Black Chana, Rice, Roti, Salad", 
        dinner: "Kadhai Paneer, Rice, Roti, Salad, Halwa" 
    },
    { 
        day: "thursday", 
        breakfast: "Uttapam with Sambhar, Milk and Bread", 
        lunch: "Punjabi Kadhi, Rice, Roti, Salad", 
        dinner: "Lauki Kofta, Tehri, Roti, Salad" 
    },
    { 
        day: "friday", 
        breakfast: "Poha, Milk and Bread", 
        lunch: "Masala Bhindi, Arhar Dal, Rice, Roti, Salad", 
        dinner: "Aloo Matar Sabzi, Masoor Dal, Rice, Roti, Salad" 
    },
    { 
        day: "saturday", 
        breakfast: "Paratha with White Matar, Milk and Bread", 
        lunch: "Chole Bhature, Rice, Boondi Raita", 
        dinner: "Mix Veg, Arhar Dal, Rice, Roti, Salad" 
    },
    { 
        day: "sunday", 
        breakfast: "Idli with Sambhar, Milk and Bread", 
        lunch: "Dal Makhni, Veg Biryani, Paratha, Salad", 
        dinner: "Paneer Butter Masala, Rice, Roti, Salad, Ice Cream" 
    }
];
            await MenuSchema.insertMany(defaultMenus);
            console.log("Default menu data inserted");
        }
    } catch (err) {
        console.error("Error populating default menu data", err);
    }
});
