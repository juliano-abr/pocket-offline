jest.mock("@react-native-community/netinfo", () =>
  require("@react-native-community/netinfo/jest/netinfo-mock.js"),
);

// The sync engine publishes state from timers and promise callbacks that no test action owns.
// Tests wait for the visible result with findBy/waitFor, so the act() reminder is only noise here.
const originalError = console.error;
jest.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
  if (typeof args[0] === "string" && args[0].includes("not wrapped in act")) {
    return;
  }
  originalError(...args);
});

jest.mock("expo-crypto", () => ({
  randomUUID: () => require("node:crypto").randomUUID() as string,
}));
