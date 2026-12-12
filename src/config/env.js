// Loads .env into process.env and exposes the settings the app needs.
// Every other file reads configuration from here, never from process.env directly.
require("dotenv/config");

if (!process.env.DATABASE_URL) {
  // Fail fast: without a database URL nothing in this API can work.
  throw new Error("DATABASE_URL is not set. Copy .env.example to .env and fill it in.");
}

// The distributor's local timezone as minutes ahead of UTC. Decides where
// "today" starts and ends for visits. Default 330 = IST (UTC+05:30), which
// has no daylight saving, so a fixed offset is exact.
const DEFAULT_UTC_OFFSET_MINUTES = 330;
const rawOffset = process.env.BUSINESS_UTC_OFFSET_MINUTES;
const businessUtcOffsetMinutes =
  rawOffset === undefined || rawOffset.trim() === "" ? DEFAULT_UTC_OFFSET_MINUTES : Number(rawOffset);

if (!Number.isInteger(businessUtcOffsetMinutes)) {
  throw new Error("BUSINESS_UTC_OFFSET_MINUTES must be a whole number of minutes, e.g. 330 for IST.");
}

const env = {
  port: Number(process.env.PORT) || 3000,
  nodeEnv: process.env.NODE_ENV || "development",
  businessUtcOffsetMinutes,
};

module.exports = env;
