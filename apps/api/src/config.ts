import dotenv from "dotenv";
import { fileURLToPath } from "node:url";

dotenv.config();
dotenv.config({
  path: fileURLToPath(new URL("../.env", import.meta.url)),
  override: false
});

const seasonId = process.env.APP_SEASON_ID?.trim() ?? "";
const mongodbDatabase = process.env.MONGODB_DB_NAME?.trim() || "krishiv_seed";

if (seasonId && mongodbDatabase === "krishiv_seed") {
  throw new Error("A season workspace requires its own database name.");
}

export const config = {
  mongodbUri: process.env.MONGODB_URI ?? "mongodb://127.0.0.1:27017/krishiv_seed",
  mongodbDatabase,
  season: {
    id: seasonId,
    code: process.env.APP_SEASON_CODE?.trim().toUpperCase() || "RABI",
    year: process.env.APP_SEASON_YEAR?.trim() || "2025-26",
    label: process.env.APP_SEASON_LABEL?.trim() || "Rabi 2025-26",
    locked: Boolean(seasonId)
  },
  seedDefaultMasters: process.env.SEED_DEFAULT_MASTERS !== "false",
  workspaceRoot: process.env.APP_WORKSPACE_ROOT || process.cwd(),
  port: Number(process.env.PORT ?? 4000),
  enableDiscrepancyWorkflow: process.env.ENABLE_DISCREPANCY_WORKFLOW !== "false",
  importAdminPassword: process.env.IMPORT_ADMIN_PASSWORD ?? "krishiv-import-lock",
  jwtSecret: `${process.env.JWT_SECRET ?? "krishiv-local-development-jwt-secret-change-in-production"}${seasonId ? `:${seasonId}` : ""}`,
  frontendOrigins: (process.env.FRONTEND_ORIGINS ?? "http://localhost:3000,http://127.0.0.1:3000,https://krishivseed.vercel.app")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
  requestBodyLimitBytes: Number(process.env.REQUEST_BODY_LIMIT_BYTES ?? 1_048_576),
  loginRateLimitMax: Number(process.env.LOGIN_RATE_LIMIT_MAX ?? 30),
  backupRoot: process.env.BACKUP_ROOT ?? "mongo-backups"
};
