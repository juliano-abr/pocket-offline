const path = require("path");

/** Shared Jest settings for Node-side packages (shared, core, server). */
module.exports = {
  testEnvironment: "node",
  testMatch: ["**/*.test.ts", "**/*.test.tsx"],
  moduleNameMapper: {
    "^@pocket/shared$": path.join(__dirname, "packages/shared/src/index.ts"),
    "^@pocket/core/testing$": path.join(__dirname, "packages/core/src/testing/index.ts"),
    "^@pocket/core$": path.join(__dirname, "packages/core/src/index.ts"),
  },
  transform: {
    "^.+\\.tsx?$": ["ts-jest", { tsconfig: path.join(__dirname, "tsconfig.jest.json") }],
  },
};
