const { rateLimit } = require("express-rate-limit");

function parsePositiveInt(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function createRateLimiter(envVar, defaultLimit) {
  return rateLimit({
    windowMs: 60 * 1000,
    limit: () => parsePositiveInt(process.env[envVar], defaultLimit),
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: "Too many requests, please try again later" },
  });
}

module.exports = {
  redeemLimiter: createRateLimiter("RATE_LIMIT_REDEEM_MAX", 60),
  resetSecretLimiter: createRateLimiter("RATE_LIMIT_RESET_SECRET_MAX", 5),
  createOrderLimiter: createRateLimiter("RATE_LIMIT_CREATE_ORDER_MAX", 20),
  checkOrderLimiter: createRateLimiter("RATE_LIMIT_CHECK_ORDER_MAX", 20),
  webhookLimiter: createRateLimiter("RATE_LIMIT_WEBHOOK_MAX", 120),
};
