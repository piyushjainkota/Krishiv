import assert from "node:assert/strict";
import { test } from "node:test";
import * as dashboardScope from "../apps/web/app/dashboard-scope.ts";

const { selectDashboardScope, getDashboardFilterOptions } = dashboardScope;
const source = {
  registrations: [
    { id: "paddy-1", crop: "PADDY", variety: "PB-1718", organizerId: "mixed", expectedYieldQtl: 100 },
    { id: "paddy-2", crop: "PADDY", variety: "PB-1509", organizerId: "paddy-only", expectedYieldQtl: 200 },
    { id: "soy-1", crop: "SOYBEAN", variety: "JS-95-60", organizerId: "mixed", expectedYieldQtl: 300 },
    { id: "soy-2", crop: " soybean ", variety: "js-95-60", organizerId: "", expectedYieldQtl: 400 }
  ],
  receipts: [
    { id: "receipt-paddy", cropRegistrationId: "paddy-1", lines: [{ godownId: "paddy-godown", noOfBags: 200, netWeightQtl: 97.9 }] },
    { id: "receipt-soy", cropRegistrationId: "soy-1", lines: [{ godownId: "soy-godown", noOfBags: 200, netWeightQtl: 98.3 }] }
  ],
  lots: [
    { id: "lot-paddy", cropRegistrationId: "paddy-1", godownId: "paddy-godown", currentQtyQtl: 97.9 },
    { id: "lot-soy", cropRegistrationId: "soy-1", godownId: "soy-godown", currentQtyQtl: 98.3 }
  ],
  discrepancies: [
    { id: "disc-paddy", cropRegistrationId: "paddy-1", godownId: "paddy-godown" },
    { id: "disc-soy", cropRegistrationId: "soy-1", godownId: "soy-godown" }
  ],
  discrepancyShifts: [{ id: "shift-paddy", discrepancyId: "disc-paddy" }, { id: "shift-soy", discrepancyId: "disc-soy" }],
  stackAccommodations: [
    { id: "accom-paddy", sourceRegistrationId: "paddy-1", targetRegistrationId: "paddy-2" },
    { id: "accom-soy", sourceRegistrationId: "soy-1", targetRegistrationId: "soy-2" }
  ],
  financialVouchers: [
    { id: "voucher-paddy", cropRegistrationId: "paddy-1", balanceAmount: 100 },
    { id: "voucher-soy", cropRegistrationId: "soy-1", balanceAmount: 200 }
  ],
  organizers: [{ id: "mixed" }, { id: "paddy-only" }, { id: "unrelated" }],
  organizerPayments: [{ id: "payment-mixed", organizerId: "mixed" }, { id: "payment-paddy", organizerId: "paddy-only" }],
  godowns: [{ id: "paddy-godown" }, { id: "soy-godown" }, { id: "empty-godown" }],
  stacks: [{ id: "stack-paddy", godownId: "paddy-godown" }, { id: "stack-soy", godownId: "soy-godown" }]
};

test("all-crop selection preserves the full source without mutations", () => {
  const before = structuredClone(source);
  const scope = selectDashboardScope(source, "", "");
  assert.equal(scope.data, source);
  assert.equal(scope.hasPartialOrganizerSettlements, false);
  selectDashboardScope(source, "PADDY", "PB-1718");
  assert.deepEqual(source, before);
});

test("crop and variety scope every linked dashboard record", () => {
  const { data, hasPartialOrganizerSettlements } = selectDashboardScope(source, " paddy ", "pb-1718");
  assert.deepEqual(data.registrations.map((item) => item.id), ["paddy-1"]);
  for (const [field, id] of Object.entries({
    receipts: "receipt-paddy", lots: "lot-paddy", discrepancies: "disc-paddy", discrepancyShifts: "shift-paddy",
    stackAccommodations: "accom-paddy", financialVouchers: "voucher-paddy", organizers: "mixed",
    organizerPayments: "payment-mixed", godowns: "paddy-godown", stacks: "stack-paddy"
  })) assert.deepEqual(data[field].map((item) => item.id), [id], field);
  assert.equal(data.registrations.reduce((sum, item) => sum + item.expectedYieldQtl, 0), 100);
  assert.equal(data.receipts.flatMap((item) => item.lines).reduce((sum, line) => sum + line.netWeightQtl, 0), 97.9);
  assert.equal(hasPartialOrganizerSettlements, true);
});

test("variety options depend on crop and ignore spelling case and whitespace", () => {
  assert.deepEqual(getDashboardFilterOptions(source.registrations, "PADDY"), {
    crops: ["PADDY", "SOYBEAN"], varieties: ["PB-1509", "PB-1718"]
  });
  assert.deepEqual(getDashboardFilterOptions(source.registrations, "SOYBEAN").varieties, ["JS-95-60"]);
  assert.equal(selectDashboardScope(source, "SOYBEAN", "JS-95-60").data.registrations.length, 2);
});

test("complete organizer selection permits settlement and no matches produces empty totals", () => {
  const complete = selectDashboardScope(source, "PADDY", "PB-1509");
  assert.equal(complete.hasPartialOrganizerSettlements, false);
  assert.deepEqual(complete.data.organizers.map((item) => item.id), ["paddy-only"]);
  const empty = selectDashboardScope(source, "PADDY", "unknown");
  for (const records of Object.values(empty.data)) assert.deepEqual(records, []);
  assert.equal(empty.hasPartialOrganizerSettlements, false);
});
