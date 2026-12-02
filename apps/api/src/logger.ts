import { pino } from "pino";
import { config } from "./config.js";

export const logger = pino({
  level: process.env.LOG_LEVEL ?? (config.isProd ? "info" : "debug"),
  // Request logs (pino-http) include the headers: never write session tokens or cookies to the log
  // stream, where anyone who can read the logs could replay them.
  redact: {
    paths: ["req.headers.authorization", "req.headers.cookie", 'res.headers["set-cookie"]'],
    censor: "[redacted]",
  },
  transport: config.isProd
    ? undefined
    : { target: "pino/file", options: { destination: 1 } }, // stdout, no pino-pretty dep
});
