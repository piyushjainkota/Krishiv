import assert from "node:assert/strict";
import { test } from "node:test";
import mongoose from "mongoose";
import { readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const database = `krishiv_season_test_${Date.now()}`;
const backupRoot = path.join(tmpdir(), database);
Object.assign(process.env, {
  MONGODB_URI: "mongodb://127.0.0.1:27017/krishiv_seed",
  MONGODB_DB_NAME: database,
  APP_SEASON_ID: "khareef-2026",
  APP_SEASON_CODE: "KHARIF",
  APP_SEASON_YEAR: "2026",
  APP_SEASON_LABEL: "Khareef 2026",
  SEED_DEFAULT_MASTERS: "false",
  BACKUP_ROOT: backupRoot,
  MONGODB_BIN: path.join(backupRoot, "unavailable-tools"),
  IMPORT_ADMIN_PASSWORD: "season-test-import",
  NEXT_PUBLIC_SEASON_ID: "khareef-2026",
  NEXT_PUBLIC_SEASON_CODE: "KHARIF",
  NEXT_PUBLIC_SEASON_YEAR: "2026",
  NEXT_PUBLIC_SEASON_LABEL: "Khareef 2026",
  NEXT_PUBLIC_EMPTY_START: "true"
});

const { buildApp } = await import("../apps/api/src/server.ts");
const { parseRegistrationWorkbook, parseReportWorkbookMeta } = await import("../apps/web/app/mvp.ts");

test("a blank season preserves the old database and supports import, intake and processing", async () => {
  // The fixture owns a separate database and marker; the real installation stays read-only.
  const app = await buildApp({cutoverMarkerPath:path.join(backupRoot,"isolated-cutover.json")});
  app.log.level = "silent";
  const oldDb = mongoose.connection.getClient().db("krishiv_seed");
  const oldNames = (await oldDb.listCollections().toArray()).map((item) => item.name);
  const oldCounts = await Promise.all(oldNames.map((name) => oldDb.collection(name).countDocuments()));
  try {
    assert.equal(mongoose.connection.name, database);
    const health = (await app.inject({ method: "GET", url: "/health" })).json();
    assert.equal(health.season.label, "Khareef 2026");
    const login = await app.inject({ method: "POST", url: "/api/auth/login", payload: { email: "admin", password: "admin123" } });
    assert.equal(login.statusCode, 200);
    const headers = { authorization: `Bearer ${login.json().token}` };
    const request = (method, url, payload) => app.inject({ method, url, payload, headers });
    const blank = await request("GET", "/api/seed/bootstrap");
    assert.equal(blank.statusCode, 200);
    for (const field of ["registrations", "godowns", "stacks", "organizers", "lots", "receipts", "discrepancies", "discrepancyShifts", "stackAccommodations", "financialVouchers", "organizerPayments"]) {
      assert.deepEqual(blank.json()[field], [], `${field} must start empty`);
    }
    assert.deepEqual(parseReportWorkbookMeta([["Season: Khareef 2026"]]), { season: "KHARIF", year: "2026" });
    assert.deepEqual(parseReportWorkbookMeta([["SEASON: RABI-2025-26"]]), { season: "RABI", year: "2025-26" });
    assert.deepEqual(parseReportWorkbookMeta([]), { season: "KHARIF", year: "2026" });
    const rows = [["Farmer master"], [1, "Name: Test Farmer\nVillage: Kota\nDistrict: Kota", "Crop Registration Code: KH2026-001\nCrop: Soyabean\nVariety: Test\nClass: CS", "RO: Kota", 5, 5, 0, 0, 5, 500, 0, 500]];
    const registrations = parseRegistrationWorkbook(rows);
    assert.equal(registrations[0].season, "KHARIF");
    assert.equal(registrations[0].year, "2026");
    const importPayload = { fileName: "season-test.xlsx", importPassword: "season-test-import", registrations };
    const wrongSeason = await request("POST", "/api/seed/import/registrations", {
      ...importPayload, registrations: registrations.map((item) => ({ ...item, season: "RABI", year: "2025-26" }))
    });
    assert.equal(wrongSeason.statusCode, 400);
    assert.match(wrongSeason.json().message, /Khareef 2026/);
    assert.equal(await mongoose.connection.collection("importbatches").countDocuments(), 0);
    const godown = await request("POST", "/api/seed/masters/godowns", { name: "Season Test Godown" });
    assert.equal(godown.statusCode, 200);
    const imported = await request("POST", "/api/seed/import/registrations", importPayload);
    assert.equal(imported.statusCode, 200);
    assert.equal(imported.json().registrations[0].seasonKey, "KHARIF::2026");
    const intake = await request("POST", "/api/seed/intake/receipts", {
      receiptDate: "2026-10-01", cropRegistrationId: registrations[0].id,
      lines: [{ id: "test-line", godownId: godown.json().id, stackNo: "A-01", grossWeightQtl: 250,
        noOfBags: 500, weightPerBagKg: 50, netWeightQtl: 245.75, moisturePercent: 10, vehicleNo: "TEST-001", remarks: "" }]
    });
    assert.equal(intake.statusCode, 200, intake.body);
    const saved = (await request("GET", "/api/seed/bootstrap")).json();
    assert.equal(saved.receipts[0].receiptNo, "001");
    assert.equal(saved.receipts[0].seasonKey, "KHARIF::2026");
    assert.equal(saved.lots.length, 2);
    assert.ok(saved.lots.every((lot) => lot.lotCode.startsWith("2026/") && lot.currentQtyQtl <= 200));
    assert.equal(saved.registrations[0].totalReceivedQtl, 245.75);
    const processing = await request("GET", "/api/seed/processing/final-adjusted-lots");
    assert.equal(processing.statusCode, 200);
    const pv = await request("POST", "/api/seed/processing/govt-pv/preview", { godownName: "Season Test Godown", reportDate: "2026-10-01" });
    assert.equal(pv.statusCode, 200, pv.body);
    assert.equal(pv.json().header.season, "Khareef 2026");
    const backup = await request("POST", "/api/seed/database/backup", { backupDirectory: backupRoot });
    assert.equal(backup.statusCode, 200, backup.body);
    const backupDirectory = backup.json().backupDirectory;
    const manifestPath = path.join(backupDirectory, "manifest.json");
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    assert.equal(manifest.database, database);
    assert.equal(manifest.seasonId, "khareef-2026");
    await writeFile(manifestPath, JSON.stringify({ ...manifest, seasonId: "rabi-2025-26" }));
    const wrongRestore = await request("POST", "/api/seed/database/restore", { restoreDirectory: backupDirectory });
    assert.equal(wrongRestore.statusCode, 400);
    await writeFile(manifestPath, JSON.stringify(manifest));
    const restore = await request("POST", "/api/seed/database/restore", { restoreDirectory: backupDirectory });
    assert.equal(restore.statusCode, 200, restore.body);
    const restored = (await request("GET", "/api/seed/bootstrap")).json();
    assert.equal(restored.receipts[0].receiptNo, "001");
    assert.equal(restored.registrations[0].seasonKey, "KHARIF::2026");
    const paddyRegistration = { ...registrations[0], id: "reg-KH2026-002", cropRegistrationCode: "KH2026-002", crop: "PADDY" };
    const paddyImport = await request("POST", "/api/seed/import/registrations", { ...importPayload, registrations: [paddyRegistration] });
    assert.equal(paddyImport.statusCode, 200, paddyImport.body);
    const paddyPayload = {
      receiptDate: "2026-10-01", cropRegistrationId: paddyRegistration.id,
      lines: [{ id: "paddy-line", godownId: godown.json().id, stackNo: "P-01", grossWeightQtl: 100,
        noOfBags: 200, weightPerBagKg: 50, netWeightQtl: 98.3, moisturePercent: 10, vehicleNo: "TEST-002", remarks: "" }]
    };
    const paddyIntake = await request("POST", "/api/seed/intake/receipts", paddyPayload);
    assert.equal(paddyIntake.statusCode, 200, paddyIntake.body);
    const paddyReceipt = paddyIntake.json().receipts.find((receipt) => receipt.cropRegistrationId === paddyRegistration.id);
    assert.equal(paddyReceipt.lines[0].netWeightQtl, 97.9, "backend must apply the paddy rule even if the client submits the old net weight");
    assert.equal(paddyReceipt.lines[0].qtyQtl, 97.9);
    const paddyEdit = await request("PUT", `/api/seed/intake/receipts/${paddyReceipt.id}`, {
      ...paddyPayload, receiptNo: paddyReceipt.receiptNo,
      lines: [{ ...paddyPayload.lines[0], grossWeightQtl: 120, noOfBags: 240 }]
    });
    assert.equal(paddyEdit.statusCode, 200, paddyEdit.body);
    const paddySaved = paddyEdit.json();
    assert.equal(paddySaved.receipts.find((receipt) => receipt.cropRegistrationId === paddyRegistration.id).lines[0].netWeightQtl, 117.48);
    assert.equal(paddySaved.registrations.find((registration) => registration.id === paddyRegistration.id).totalReceivedQtl, 117.48);
    assert.equal(paddySaved.registrations.find((registration) => registration.id === registrations[0].id).totalReceivedQtl, 245.75);
    assert.equal(paddySaved.lots.filter((lot) => lot.cropRegistrationId === paddyRegistration.id).reduce((sum, lot) => sum + lot.currentQtyQtl, 0), 117.48);
    const oldCountsAfter = await Promise.all(oldNames.map((name) => oldDb.collection(name).countDocuments()));
    assert.deepEqual(oldCountsAfter, oldCounts, "existing season collection counts must remain unchanged");
  } finally {
    await app.close();
    assert.ok(mongoose.connection.name.startsWith("krishiv_season_test_"));
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
    await rm(backupRoot, { recursive: true, force: true });
  }
});
