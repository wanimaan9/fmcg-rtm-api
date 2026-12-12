// Works out which database the integration tests use, and refuses to run
// against anything that is not clearly a test database.
//
// Default: same server and credentials as DATABASE_URL, database name + "_test"
//   e.g. .../fmcg_rtm?schema=public  ->  .../fmcg_rtm_test?schema=public
// Override: set TEST_DATABASE_URL.
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "../../.env"), quiet: true });

function getTestDatabaseUrl() {
  let testUrl = process.env.TEST_DATABASE_URL;

  if (!testUrl) {
    if (!process.env.DATABASE_URL) {
      throw new Error("Set DATABASE_URL (or TEST_DATABASE_URL) in .env before running integration tests.");
    }
    const url = new URL(process.env.DATABASE_URL);
    const devDatabaseName = url.pathname.replace(/^\//, "");
    url.pathname = `/${devDatabaseName}_test`;
    testUrl = url.toString();
  }

  // Safety net: tests DELETE data, so never let them touch a non-test database.
  const databaseName = new URL(testUrl).pathname.replace(/^\//, "");
  if (!databaseName.endsWith("_test")) {
    throw new Error(
      `Refusing to run integration tests against database "${databaseName}": its name must end with "_test".`
    );
  }
  return testUrl;
}

module.exports = { getTestDatabaseUrl };
