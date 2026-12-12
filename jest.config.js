// Two kinds of tests, configured as two Jest "projects":
//  - unit:        pure logic with fakes; no database needed
//  - integration: real HTTP requests (Supertest) against a real test database
module.exports = {
  projects: [
    {
      displayName: "unit",
      testEnvironment: "node",
      testMatch: ["<rootDir>/tests/unit/**/*.test.js"],
    },
    {
      displayName: "integration",
      testEnvironment: "node",
      testMatch: ["<rootDir>/tests/integration/**/*.test.js"],
      globalSetup: "<rootDir>/tests/setup/integration.globalSetup.js",
      setupFiles: ["<rootDir>/tests/setup/integration.env.js"],
    },
  ],
};
