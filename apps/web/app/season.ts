export const ACTIVE_SEASON = {
  id: process.env.NEXT_PUBLIC_SEASON_ID?.trim() || "",
  code: process.env.NEXT_PUBLIC_SEASON_CODE?.trim().toUpperCase() || "RABI",
  year: process.env.NEXT_PUBLIC_SEASON_YEAR?.trim() || "2025-26",
  label: process.env.NEXT_PUBLIC_SEASON_LABEL?.trim() || "Rabi 2025-26",
  emptyStart: process.env.NEXT_PUBLIC_EMPTY_START === "true"
};

export const REPORT_SEASON_LABEL = `${ACTIVE_SEASON.code} ${ACTIVE_SEASON.year}`;
export const AUTH_STORAGE_KEY = ACTIVE_SEASON.id ? `krishiv-auth:${ACTIVE_SEASON.id}` : "krishiv-auth";
export const PROCESSING_PREVIEW_STORAGE_KEY = ACTIVE_SEASON.id
  ? `krishiv-processing-govt-preview:${ACTIVE_SEASON.id}`
  : "krishiv-processing-govt-preview";

const apiPort = process.env.NEXT_PUBLIC_API_PORT || "4000";
export const API_BASE = process.env.NEXT_PUBLIC_API_BASE?.trim() ||
  (ACTIVE_SEASON.id ? "" :
    typeof window !== "undefined"
      ? `${window.location.protocol}//${window.location.hostname}:${apiPort}`
      : `http://127.0.0.1:${apiPort}`);

export const DEFAULT_BACKUP_DIRECTORY = ACTIVE_SEASON.id
  ? `mongo-backups/${ACTIVE_SEASON.id}`
  : "mongo-backups";
