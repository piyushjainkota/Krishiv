import assert from "node:assert/strict";
import { test } from "node:test";
import * as XLSX from "xlsx";
import { SeedService } from "../apps/api/src/modules/seed/seed.service.ts";
import { reportFilterSchema } from "../apps/api/src/modules/seed/seed.schemas.ts";
import { RegistrationModel, ReceiptModel, LotModel, GodownModel, DiscrepancyModel, DiscrepancyShiftModel } from "../apps/api/src/models/seed.models.ts";

test("API previews and Excel exports enforce exact workspace scope as well as report filters", async () => {
  const registrations = [
    { id: "soy", crop: "SOYBEAN", variety: "JS-95-60", farmerName: "Aaron" },
    { id: "paddy-z", crop: "PADDY", variety: "PB-1718", farmerName: "Zara" },
    { id: "near-match", crop: "PADDY", variety: "PB-1718A", farmerName: "Out of scope" },
    { id: "paddy-a", crop: " paddy ", variety: "pb-1718", farmerName: "Amar" }
  ].map((row) => ({ ...row, cropRegistrationCode: row.id, season: "KHARIF", year: "2026", village: "Test Village", district: "Test District", expectedYieldQtl: 200, totalReceivedQtl: 50, balanceQtl: 150 }));
  const receipts = registrations.map((registration, index) => ({
    id: `receipt-${index}`, cropRegistrationId: registration.id, receiptNo: String(index + 1), receiptDate: "2026-10-24",
    lines: [{ godownId: "g", stackNo: "A", noOfBags: 100, grossWeightQtl: 51, netWeightQtl: 50, qtyQtl: 50, weightPerBagKg: 50, allocations: [] }]
  }));
  const fixtureModels = [[RegistrationModel, registrations], [ReceiptModel, receipts], [LotModel, []], [GodownModel, [{ id: "g", name: "Warehouse" }]], [DiscrepancyModel, []], [DiscrepancyShiftModel, []]];
  const originals = fixtureModels.map(([model]) => model.find);
  fixtureModels.forEach(([model, records]) => { model.find = () => ({ lean: async () => records }); });
  try {
    const service = new SeedService();
    const filters = reportFilterSchema.parse({ reportType: "GODOWN_WISE_DETAIL", scopeCrop: "Paddy", scopeVariety: "PB-1718" });
    const preview = await service.previewReport(filters);
    assert.deepEqual(preview.rows.map((row) => row["Seed Grower"]), ["Amar", "Zara"]);
    assert.equal(preview.totals["Total Net (QTL)"], 100);
    const exported = await service.exportReports(filters);
    const workbook = XLSX.read(exported.content, { type: "buffer" });
    const cells = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]], { header: 1 }).flat();
    assert.ok(cells.includes("Amar"));
    assert.ok(cells.includes("Zara"));
    assert.ok(!cells.includes("Aaron"));
    assert.ok(!cells.includes("Out of scope"));
    const narrowed = await service.previewReport({ ...filters, farmerName: "Zara" });
    assert.equal(narrowed.rows.length, 1);
    const conflicting = await service.previewReport({ ...filters, crop: "SOYBEAN" });
    assert.equal(conflicting.rows.length, 0);
    const unknown = await service.previewReport({ ...filters, scopeVariety: "unknown" });
    assert.equal(unknown.rows.length, 0);
    const all = await service.previewReport(reportFilterSchema.parse({ reportType: "GODOWN_WISE_DETAIL" }));
    assert.deepEqual(all.rows.map((row) => row["Seed Grower"]), ["Amar", "Zara", "Out of scope", "Aaron"]);
  } finally {
    fixtureModels.forEach(([model], index) => { model.find = originals[index]; });
  }
});
