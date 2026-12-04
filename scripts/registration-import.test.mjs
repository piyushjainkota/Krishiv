import assert from "node:assert/strict";
import { test } from "node:test";
import * as webMvp from "../apps/web/app/mvp.ts";
import { importRegistrationsSchema } from "../apps/api/src/modules/seed/seed.schemas.ts";

const headers = ["SN", "Seed Grower Details", "Crop", "Land Details", "Lot Details", "Registered Area(in HA)",
  "Inspected Area(in HA)", "Not Found Area(in HA)", "Rejected Area(in HA)", "Certified Area(in HA)",
  "Total Estimated Yield(in QT)", "Total Intake Quantity(in QT)", "Total No. of Bags", "Total No. of Bags Size"];
const row = [1, "Name:Test Farmer\nF/H Name:Test Parent\nVillage:Kota,\nDistrict:Kota",
  "Crop Registration Code:K26-TEST-001\nCrop:PADDY\nVariety:Pusa Basmati-1985\nClass:CS",
  "RO:Kota", "lotNo:SOURCE-001\nBag marka:", 8, 8, 0,
  "0 [Damaged]\n0 [NotSown]\n0 [QF]Total Rejected\n0", 8, 184, 0, "\n", "\n"];

test("department farmer master maps numeric columns past Lot Details", () => {
  const registrations = webMvp.parseRegistrationWorkbook([headers, row]);
  assert.equal(registrations.length, 1);
  const registration = registrations[0];
  assert.equal(registration.registeredAreaHa, 8);
  assert.equal(registration.inspectedAreaHa, 8);
  assert.equal(registration.rejectedAreaHa, 0);
  assert.equal(registration.certifiedAreaHa, 8);
  assert.equal(registration.expectedYieldQtl, 184);
  assert.equal(registration.allowedIntakeQtl, 184);
  assert.equal(registration.totalReceivedQtl, 0);
  assert.equal(registration.crop, "PADDY");
  assert.equal(registration.variety, "Pusa Basmati-1985");
  assert.equal(registration.status, "ACTIVE");
  assert.equal(importRegistrationsSchema.safeParse(JSON.parse(JSON.stringify({
    fileName: "farmer-master.xlsx", importPassword: "test", registrations
  }))).success, true);
});

test("header matching handles reordered columns and labelled rejection totals", () => {
  const reorderedRow = [...row];
  reorderedRow[8] = "1 [Damaged]\n2 [NotSown]\nTotal Rejected\n3";
  const order = [0, 2, 1, 3, 4, 9, 5, 6, 7, 8, 10, 11, 12, 13];
  const [registration] = webMvp.parseRegistrationWorkbook([
    order.map((index) => headers[index]), order.map((index) => reorderedRow[index])
  ]);
  assert.equal(registration.cropRegistrationCode, "K26-TEST-001");
  assert.equal(registration.rejectedAreaHa, 3);
  assert.equal(registration.certifiedAreaHa, 8);
});

test("invalid area values are reported with the Excel row", () => {
  const invalidRow = [...row];
  invalidRow[9] = "not a number";
  assert.throws(() => webMvp.parseRegistrationWorkbook([headers, invalidRow]), /Excel row 2: Certified area/);
});

test("empty imports are rejected before creating an import batch", () => {
  assert.equal(importRegistrationsSchema.safeParse({ fileName: "empty.xlsx", importPassword: "test", registrations: [] }).success, false);
});
