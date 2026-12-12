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

// Order note parser (Google Gemini). The API key is optional on purpose: without
// it only POST /orders/parse-note fails (503); the rest of the API still works.
const ORDER_NOTE_THINKING_LEVELS = ["MINIMAL", "LOW", "MEDIUM", "HIGH"];
const orderNoteParser = {
  apiKey: process.env.GEMINI_API_KEY || undefined,
  model: process.env.ORDER_NOTE_MODEL || "gemini-3.5-flash",
  // Extracting a few items from a short note is a simple task: LOW thinking is
  // fast and was accurate in testing. Raise it if messy notes need it.
  thinkingLevel: (process.env.ORDER_NOTE_THINKING_LEVEL || "LOW").toUpperCase(),
  timeoutMs: Number(process.env.ORDER_NOTE_TIMEOUT_MS) || 30000,
};

if (!ORDER_NOTE_THINKING_LEVELS.includes(orderNoteParser.thinkingLevel)) {
  throw new Error(`ORDER_NOTE_THINKING_LEVEL must be one of: ${ORDER_NOTE_THINKING_LEVELS.join(", ")}.`);
}

const env = {
  port: Number(process.env.PORT) || 3000,
  nodeEnv: process.env.NODE_ENV || "development",
  businessUtcOffsetMinutes,
  orderNoteParser,
};

module.exports = env;
