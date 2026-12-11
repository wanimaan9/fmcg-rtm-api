// Builds and configures the Express application, but does NOT start listening.
// Keeping this separate from server.js lets Supertest (Phase 9) test the app
// without opening a real network port.
const express = require("express");
const prisma = require("./config/prisma");
const { notFoundHandler, errorHandler } = require("./middlewares/errorHandler");

const app = express();

// Parse JSON request bodies into req.body.
app.use(express.json());

// Health check: confirms the server is up and can reach PostgreSQL.
app.get("/health", async (req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: "ok", database: "connected" });
  } catch (error) {
    console.error("Health check failed:", error.message);
    res.status(503).json({ status: "error", database: "unreachable" });
  }
});

// API routes will be mounted here in Phase 4, e.g. app.use("/api/v1", routes);

// These two must come after all routes.
app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
