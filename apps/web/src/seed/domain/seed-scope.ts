export interface SeedScope {
  crop?: string;
  variety?: string;
}

const label = (value: string | undefined) => String(value ?? "").trim().toLowerCase();

/** Workspace selections are exact labels, unlike the report's free-text search. */
export function matchesSeedScope(record: SeedScope, scope: SeedScope): boolean {
  return (!label(scope.crop) || label(record.crop) === label(scope.crop)) &&
    (!label(scope.variety) || label(record.variety) === label(scope.variety));
}

export function compareSeedLabels(left: string | undefined, right: string | undefined): number {
  return label(left).localeCompare(label(right), "en", { sensitivity: "base" });
}

export function compareSeedGroups(left: SeedScope, right: SeedScope): number {
  return compareSeedLabels(left.crop, right.crop) || compareSeedLabels(left.variety, right.variety);
}

export function compareSeedEntries(
  left: SeedScope & { farmerName?: string; cropRegistrationCode?: string },
  right: SeedScope & { farmerName?: string; cropRegistrationCode?: string }
): number {
  return compareSeedGroups(left, right) || compareSeedLabels(left.farmerName, right.farmerName) ||
    compareSeedLabels(left.cropRegistrationCode, right.cropRegistrationCode);
}
