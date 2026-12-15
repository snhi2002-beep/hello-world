import { Router } from "express";
import type { PrismaClient } from "../../generated/prisma/client.js";

export function createHealthRouter(prisma: PrismaClient): Router {
  const router = Router();

  router.get("/live", (_req, res) => {
    res.status(200).json({ status: "ok" });
  });

  router.get("/ready", async (_req, res) => {
    try {
      await prisma.$queryRawUnsafe("SELECT 1");
      res.status(200).json({ status: "ready", dependencies: { postgres: "ok" } });
    } catch {
      res.status(503).json({ status: "not_ready", dependencies: { postgres: "unavailable" } });
    }
  });

  return router;
}