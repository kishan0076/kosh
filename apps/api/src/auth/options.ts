import { Router } from "express";
import { config } from "../config.js";
import { forbidden } from "../errors.js";

/** Sign-in options and the sign-up switch. Mounted ahead of the auth routes (app.ts), so a closed
 *  sign-up is refused before POST /auth/register runs. */
export const authOptionsRouter: Router = Router();

/** Public: which sign-in methods this instance offers, so the sign-in screen only shows what works. */
authOptionsRouter.get("/auth/options", (_req, res) => {
  res.json({
    signup: config.allowSignup,
    github: Boolean(config.github.clientId && config.github.clientSecret),
    password: true, // registered accounts + the env admin (when ADMIN_EMAIL is set)
  });
});

/** ALLOW_SIGNUP=0 closes self-service sign-up: only the operator admin and accounts an admin creates. */
authOptionsRouter.post("/auth/register", (_req, _res, next) => {
  next(config.allowSignup ? undefined : forbidden("Sign-ups are closed on this Kosh. Ask the admin to create an account for you."));
});
