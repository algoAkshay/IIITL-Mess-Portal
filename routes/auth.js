const express = require('express');
const passport = require('passport');

const router = express.Router();

function getPrimaryFrontendUrl() {
  const first = String(process.env.FRONTEND || '')
    .split(',')
    .map((origin) => origin.trim())
    .find(Boolean);
  return first || '/';
}

/* -------------------------------------------------------------------------- */
/* Sign in                                                                     */
/* -------------------------------------------------------------------------- */

router.get(
  '/signin',
  passport.authenticate('google', {
    prompt: 'select_account',
    scope: ['profile', 'email'],
  })
);

/* -------------------------------------------------------------------------- */
/* Sign out                                                                    */
/* -------------------------------------------------------------------------- */

router.get('/signout', (req, res, next) => {
  req.logout((err) => {
    if (err) {
      return next(err);
    }

    req.session?.destroy((sessionError) => {
      if (sessionError) {
        return next(sessionError);
      }

      return res.redirect(getPrimaryFrontendUrl());
    });
  });
});

/* -------------------------------------------------------------------------- */
/* Google callback                                                             */
/* -------------------------------------------------------------------------- */

router.get(
  '/google/callback',

  passport.authenticate('google', {
    failureRedirect: getPrimaryFrontendUrl(),
  }),

  (req, res) => {
    res.redirect(getPrimaryFrontendUrl());
  }
);

module.exports = router;