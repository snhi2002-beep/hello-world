import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client.js";
import { env } from "../src/config/env.js";

if (env.NODE_ENV !== "development") {
  throw new Error("The development seed is disabled outside NODE_ENV=development.");
}

const adapter = new PrismaPg({ connectionString: env.DATABASE_URL });
const prisma = new PrismaClient({ adapter });

try {
  // This fixture is intentionally unverified and cannot authenticate through Google.
  await prisma.user.upsert({
    where: { googleSubject: "local-development-seed" },
    update: {},
    create: {
      googleSubject: "local-development-seed",
      email: "seed@example.test",
      emailVerified: false,
      displayName: "Local development fixture"
    }
  });
} finally {
  await prisma.$disconnect();
}