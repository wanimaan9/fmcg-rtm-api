// Loads .env into process.env and exposes the settings the app needs.
// Every other file reads configuration from here, never from process.env directly.
require("dotenv/config");

if (!process.env.DATABASE_URL) {
  // Fail fast: without a database URL nothing in this API can work.
  throw new Error("DATABASE_URL is not set. Copy .env.example to .env and fill it in.");
}

const env = {
  port: Number(process.env.PORT) || 3000,
  nodeEnv: process.env.NODE_ENV || "development",
};

module.exports = env;
