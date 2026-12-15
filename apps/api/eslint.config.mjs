import serverConfig from "@repo/eslint-config/server.js";

export default [
  {
    ignores: ["src/generated/**", "dist/**", "coverage/**"]
  },
  ...serverConfig,
  {
    files: ["src/**/*.ts", "tests/**/*.ts", "prisma/**/*.ts"],
    rules: {
      "no-console": "error"
    }
  }
];