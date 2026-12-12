// Runs before EACH integration test file, before any app code is loaded.
// Pointing DATABASE_URL at the test database here means that when the app's
// src/config/env.js later loads .env, dotenv does NOT overwrite it (dotenv
// never replaces variables that are already set), so the shared PrismaClient
// connects to the test database.
const { getTestDatabaseUrl } = require("../helpers/testDatabaseUrl");

process.env.DATABASE_URL = getTestDatabaseUrl();
process.env.NODE_ENV = "test";
