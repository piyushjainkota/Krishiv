import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const seasonId = process.argv[2];
if (!seasonId || !/^[a-z][a-z0-9-]+$/.test(seasonId)) {
  throw new Error("Supply a season profile, for example: khareef-2026");
}
const season = JSON.parse(readFileSync(path.join(root, "seasons", `${seasonId}.json`), "utf8"));
if (season.id !== seasonId || season.database === "krishiv_seed" || !/^krishiv_seed_[a-z0-9_]+$/.test(season.database)) {
  throw new Error("The season profile must select a separate season database.");
}

async function assertPortAvailable(port) {
  await new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", () => reject(new Error(`Port ${port} is already in use. Check the running season app.`)));
    server.listen(port, "0.0.0.0", () => server.close(resolve));
  });
}
await assertPortAvailable(season.apiPort);
await assertPortAvailable(season.webPort);

const apiEnv = {
  ...process.env,
  MONGODB_URI: process.env.SEASON_MONGODB_URI || `mongodb://127.0.0.1:27017/${season.database}`,
  MONGODB_DB_NAME: season.database,
  PORT: String(season.apiPort),
  APP_SEASON_ID: season.id,
  APP_SEASON_CODE: season.code,
  APP_SEASON_YEAR: season.year,
  APP_SEASON_LABEL: season.label,
  APP_WORKSPACE_ROOT: root,
  SEED_DEFAULT_MASTERS: season.emptyStart ? "false" : "true",
  BACKUP_ROOT: path.join(root, "mongo-backups", season.id),
  FRONTEND_ORIGINS: `http://localhost:${season.webPort},http://127.0.0.1:${season.webPort}`
};
const webEnv = {
  ...process.env,
  NEXT_DIST_DIR: `.next-${season.id}`,
  SEASON_API_PORT: String(season.apiPort),
  NEXT_PUBLIC_API_BASE: "",
  NEXT_PUBLIC_API_PORT: String(season.apiPort),
  NEXT_PUBLIC_SEASON_ID: season.id,
  NEXT_PUBLIC_SEASON_CODE: season.code,
  NEXT_PUBLIC_SEASON_YEAR: season.year,
  NEXT_PUBLIC_SEASON_LABEL: season.label,
  NEXT_PUBLIC_EMPTY_START: String(season.emptyStart)
};

const children = [];
let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (process.platform === "win32") {
      spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true });
    } else {
      child.kill("SIGTERM");
    }
  }
  process.exitCode = code;
}
function launch(cli, args, cwd, env) {
  const child = spawn(process.execPath, [path.join(root, cli), ...args], {
    cwd: path.join(root, cwd), env, stdio: "inherit", windowsHide: true
  });
  children.push(child);
  child.on("error", (error) => { console.error(error.message); stop(1); });
  child.on("exit", (code) => { if (!stopping) stop(code || 1); });
}
process.on("SIGINT", () => stop());
process.on("SIGTERM", () => stop());

console.log(`${season.label}: http://localhost:${season.webPort}/platform`);
console.log(`Database: ${season.database}. Existing season data is preserved.`);
launch("node_modules/tsx/dist/cli.mjs", ["watch", "src/index.ts"], "apps/api", apiEnv);
launch("node_modules/next/dist/bin/next", ["dev", "-H", "0.0.0.0", "-p", String(season.webPort)], "apps/web", webEnv);
