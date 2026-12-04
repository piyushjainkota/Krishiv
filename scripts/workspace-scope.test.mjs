import assert from "node:assert/strict";
import { test } from "node:test";
import * as workspaceScope from "../apps/web/app/workspace-scope.ts";
import { matchesSeedScope } from "../packages/domain/src/seed-scope.ts";

const { selectWorkspaceScope } = workspaceScope;
const source = {
  registrations: [
    { id: "soy", crop: "Soybean", variety: "JS-95-60", farmerName: "Aaron", organizerId: "mixed" },
    { id: "paddy-z", crop: "Paddy", variety: "PB-1718", farmerName: "Zara", organizerId: "mixed" },
    { id: "paddy-a", crop: "Paddy", variety: "PB-1718", farmerName: "Amar", organizerId: "paddy-only" },
    { id: "paddy-other", crop: "Paddy", variety: "PB-1509", farmerName: "Zubin", organizerId: "" }
  ],
  receipts: [{ id: "r-soy", cropRegistrationId: "soy", lines: [] }, { id: "r-paddy", cropRegistrationId: "paddy-z", lines: [] }],
  lots: [{ id: "l-soy", cropRegistrationId: "soy" }, { id: "l-paddy", cropRegistrationId: "paddy-a" }],
  discrepancies: [{ id: "d-soy", cropRegistrationId: "soy" }, { id: "d-paddy", cropRegistrationId: "paddy-z" }],
  discrepancyShifts: [{ id: "s-soy", discrepancyId: "d-soy" }, { id: "s-paddy", discrepancyId: "d-paddy" }],
  stackAccommodations: [],
  financialVouchers: [{ id: "v-soy", cropRegistrationId: "soy" }, { id: "v-paddy", cropRegistrationId: "paddy-a" }],
  organizers: [{ id: "mixed" }, { id: "paddy-only" }],
  organizerPayments: [{ id: "payment", organizerId: "mixed", amount: 2000 }],
  godowns: [{ id: "empty-warehouse" }],
  stacks: [{ id: "empty-stack", godownId: "empty-warehouse" }]
};

test("one variety scopes registrations and all linked operational records without changing the complete bootstrap", () => {
  const before = structuredClone(source);
  const scope = selectWorkspaceScope(source, " paddy ", "pb-1718");
  assert.deepEqual(scope.data.registrations.map((row) => row.id), ["paddy-a", "paddy-z"]);
  for (const [field, expected] of Object.entries({ receipts: "r-paddy", lots: "l-paddy", discrepancies: "d-paddy", discrepancyShifts: "s-paddy", financialVouchers: "v-paddy" })) {
    assert.deepEqual(scope.data[field].map((row) => row.id), [expected]);
  }
  assert.deepEqual([...scope.partialOrganizerIds], ["mixed"]);
  assert.equal(scope.hasPartialOrganizerSettlements, true);
  assert.deepEqual(source, before);
});

test("All groups by crop then variety, with alphabetical farmer names inside each group", () => {
  assert.deepEqual(selectWorkspaceScope(source, "", "").data.registrations.map((row) => row.id), ["paddy-other", "paddy-a", "paddy-z", "soy"]);
  assert.equal(selectWorkspaceScope(source, "", "").partialOrganizerIds.size, 0);
});

test("a variety with no intake still has all storage options for its first entry", () => {
  const { data } = selectWorkspaceScope(source, "Paddy", "PB-1509");
  assert.equal(data.registrations.length, 1);
  assert.equal(data.receipts.length, 0);
  assert.deepEqual(data.godowns, source.godowns);
  assert.deepEqual(data.stacks, source.stacks);
});

test("an empty or unknown selection never falls back to another variety's entries", () => {
  const { data } = selectWorkspaceScope(source, "Paddy", "missing");
  for (const field of ["registrations", "receipts", "lots", "financialVouchers", "discrepancies"]) assert.deepEqual(data[field], []);
  assert.equal(matchesSeedScope({ crop: "Paddy", variety: "PB-1718A" }, { crop: "Paddy", variety: "PB-1718" }), false);
  assert.equal(matchesSeedScope({ crop: " paddy ", variety: "pb-1718" }, { crop: "Paddy", variety: "PB-1718" }), true);
});
