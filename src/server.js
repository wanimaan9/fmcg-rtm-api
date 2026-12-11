// Entry point: connects to the database, then starts the HTTP server.
const env = require("./config/env"); // must be first: loads .env
const app = require("./app");
const prisma = require("./config/prisma");

async function startServer() {
  // Connect up front so a wrong DATABASE_URL fails at startup,
  // not on the first real request.
  await prisma.$connect();
  console.log("Connected to PostgreSQL");

  const server = app.listen(env.port, () => {
    console.log(`Server running on http://localhost:${env.port} (${env.nodeEnv})`);
  });

  // Graceful shutdown: stop accepting requests, then close DB connections.
  const shutdown = (signal) => {
    console.log(`${signal} received, shutting down...`);
    server.close(async () => {
      await prisma.$disconnect();
      process.exit(0);
    });
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

startServer().catch(async (error) => {
  console.error("Failed to start server:", error.message);
  await prisma.$disconnect();
  process.exit(1);
});
