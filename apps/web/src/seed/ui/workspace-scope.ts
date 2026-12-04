import { compareSeedEntries } from "@krishiv/domain";
import { selectDashboardScope, type DashboardSource } from "./dashboard-scope";

/** Keep the complete bootstrap separate from the operational view and its entry options. */
export function selectWorkspaceScope(source: DashboardSource, crop: string, variety: string) {
  const scope = selectDashboardScope(source, crop, variety);
  const registrations = [...scope.data.registrations].sort(compareSeedEntries);
  const registrationById = new Map(registrations.map((item) => [item.id, item]));
  const organizerIds = new Set(registrations.map((item) => item.organizerId).filter(Boolean));
  const partialOrganizerIds = new Set(source.registrations
    .filter((item) => organizerIds.has(item.organizerId) && !registrationById.has(item.id))
    .map((item) => item.organizerId));
  const order = (left: { cropRegistrationId: string }, right: { cropRegistrationId: string }) =>
    compareSeedEntries(registrationById.get(left.cropRegistrationId) ?? {}, registrationById.get(right.cropRegistrationId) ?? {});

  return {
    ...scope,
    partialOrganizerIds,
    data: {
      ...scope.data,
      registrations,
      receipts: [...scope.data.receipts].sort(order),
      lots: [...scope.data.lots].sort(order),
      discrepancies: [...scope.data.discrepancies].sort(order),
      financialVouchers: [...scope.data.financialVouchers].sort(order),
      // Empty warehouses and stacks remain usable for the first intake of a variety.
      godowns: source.godowns,
      stacks: source.stacks
    }
  };
}
