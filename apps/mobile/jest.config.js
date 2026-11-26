const path = require("path");

module.exports = {
  preset: "jest-expo",
  setupFilesAfterEnv: ["<rootDir>/jest.setup.ts"],
  testMatch: ["<rootDir>/src/**/*.test.ts", "<rootDir>/src/**/*.test.tsx"],
  moduleNameMapper: {
    "^@/(.*)$": "<rootDir>/src/$1",
    "^@pocket/shared$": path.join(__dirname, "../../packages/shared/src/index.ts"),
    "^@pocket/core/testing$": path.join(
      __dirname,
      "../../packages/core/src/testing/index.ts",
    ),
    "^@pocket/core$": path.join(__dirname, "../../packages/core/src/index.ts"),
  },
};
