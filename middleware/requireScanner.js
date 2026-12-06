function parseAllowedEmails(value) {
  return String(value || "")
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Authorize requests from the configured admin or scanner email allowlist.
 */
module.exports = function requireScanner(req, res, next) {
  if (!req.isAuthenticated || !req.isAuthenticated() || !req.user?.email) {
    return res.sendStatus(401);
  }

  const userEmail = String(req.user.email).trim().toLowerCase();
  const adminEmail = String(process.env.ADMIN || "").trim().toLowerCase();
  const scanners = parseAllowedEmails(process.env.SCANNERS);

  if ((adminEmail && userEmail === adminEmail) || scanners.includes(userEmail)) {
    return next();
  }

  return res.sendStatus(403);
};
