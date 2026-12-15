import serverConfig from "@repo/eslint-config/server.js";

export default [
  ...serverConfig,
  {
    files: ["src/**/*.ts", "tests/**/*.ts", "prisma/**/*.ts"],
    rules: {
      "no-console": "error"
    }
  }
];