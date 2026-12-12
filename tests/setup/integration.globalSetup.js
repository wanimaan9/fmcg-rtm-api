// Runs ONCE before all integration tests: creates the test database if needed
// and applies every migration, so its tables always match schema.prisma.
const { execSync } = require("child_process");
const path = require("path");
const { getTestDatabaseUrl } = require("../helpers/testDatabaseUrl");

module.exports = async function globalSetup() {
  const testDatabaseUrl = getTestDatabaseUrl();
  const databaseName = new URL(testDatabaseUrl).pathname.slice(1);
  console.log(`\nPreparing test database "${databaseName}" (prisma migrate deploy)...`);

  execSync("npx prisma migrate deploy", {
    cwd: path.join(__dirname, "../.."),
    env: { ...process.env, DATABASE_URL: testDatabaseUrl },
    stdio: "pipe", // keep the test output clean; errors still throw
  });
};
