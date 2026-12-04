import type {
  CertificationLot, DiscrepancyShift, FinancialVoucher, Godown, IntakeDiscrepancy,
  IntakeReceipt, Organizer, OrganizerPayment, RegistrationRecord, Stack, StackAccommodation
} from "./mvp";

export interface DashboardSource {
  registrations: RegistrationRecord[];
  receipts: IntakeReceipt[];
  lots: CertificationLot[];
  discrepancies: IntakeDiscrepancy[];
  discrepancyShifts: DiscrepancyShift[];
  stackAccommodations: StackAccommodation[];
  financialVouchers: FinancialVoucher[];
  organizers: Organizer[];
  organizerPayments: OrganizerPayment[];
  godowns: Godown[];
  stacks: Stack[];
}

function normalize(value: string) {
  return String(value ?? "").trim().toLowerCase();
}

function uniqueLabels(values: string[]) {
  const labels = new Map<string, string>();
  for (const value of values) {
    const key = normalize(value);
    if (key && !labels.has(key)) labels.set(key, value.trim());
  }
  return [...labels.values()].sort((left, right) => left.localeCompare(right, "en", { sensitivity: "base" }));
}

export function getDashboardFilterOptions(registrations: RegistrationRecord[], crop: string) {
  return {
    crops: uniqueLabels(registrations.map((registration) => registration.crop)),
    varieties: uniqueLabels(registrations
      .filter((registration) => !crop || normalize(registration.crop) === normalize(crop))
      .map((registration) => registration.variety))
  };
}

export function selectDashboardScope(source: DashboardSource, crop: string, variety: string) {
  if (!crop && !variety) return { data: source, hasPartialOrganizerSettlements: false };

  const registrations = source.registrations.filter((registration) =>
    (!crop || normalize(registration.crop) === normalize(crop)) &&
    (!variety || normalize(registration.variety) === normalize(variety))
  );
  const registrationIds = new Set(registrations.map((registration) => registration.id));
  const receipts = source.receipts.filter((receipt) => registrationIds.has(receipt.cropRegistrationId));
  const lots = source.lots.filter((lot) => registrationIds.has(lot.cropRegistrationId));
  const discrepancies = source.discrepancies.filter((item) => registrationIds.has(item.cropRegistrationId));
  const discrepancyIds = new Set(discrepancies.map((item) => item.id));
  const organizerIds = new Set(registrations.map((registration) => registration.organizerId).filter(Boolean));
  const godownIds = new Set([
    ...lots.map((lot) => lot.godownId),
    ...receipts.flatMap((receipt) => receipt.lines.map((line) => line.godownId)),
    ...discrepancies.map((item) => item.godownId)
  ]);

  return {
    data: {
      registrations,
      receipts,
      lots,
      discrepancies,
      discrepancyShifts: source.discrepancyShifts.filter((item) => discrepancyIds.has(item.discrepancyId)),
      stackAccommodations: source.stackAccommodations.filter((item) =>
        registrationIds.has(item.sourceRegistrationId) || registrationIds.has(item.targetRegistrationId)),
      financialVouchers: source.financialVouchers.filter((voucher) => registrationIds.has(voucher.cropRegistrationId)),
      organizers: source.organizers.filter((organizer) => organizerIds.has(organizer.id)),
      organizerPayments: source.organizerPayments.filter((payment) => organizerIds.has(payment.organizerId)),
      godowns: source.godowns.filter((godown) => godownIds.has(godown.id)),
      stacks: source.stacks.filter((stack) => godownIds.has(stack.godownId))
    },
    hasPartialOrganizerSettlements: source.registrations.some((registration) =>
      organizerIds.has(registration.organizerId) && !registrationIds.has(registration.id))
  };
}
