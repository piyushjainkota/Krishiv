import type { FastifyInstance } from "fastify";
import { config } from "../../config";

export async function registerHealthRoutes(app: FastifyInstance) {
  app.get("/health", async () => ({
    ok: true,
    service: "krishiv-api",
    season: config.season
  }));
}
