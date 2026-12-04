"use client";
import {unifiedSignOut} from "./unified-session";

import { type ChangeEvent, useEffect, useMemo, useState } from "react";
import * as XLSX from "xlsx";
import { ACTIVE_SEASON, API_BASE, AUTH_STORAGE_KEY, PROCESSING_PREVIEW_STORAGE_KEY } from "./season";
import { PortalAnnouncement, PortalHeader, PortalIcon, PortalSidebar, usePortalSidebar } from "./components/portal-chrome";

type ProcessingView =
  | "lotImport"
  | "processingMaster"
  | "govtPvFormats"
  | "formatConverter"
  | "processingEntries"
  | "exportHistory";

type ImportedLotRow = {
  rowNo: number;
  regCode: string;
  farmerName: string;
  lotNumber: string;
  godownName: string;
  stackNo: string;
  bags: number;
  netQtyQtl: number;
  moisturePercent: number;
  expectedYieldQtl: number;
  regTotalQtyQtl: number;
  status: "READY" | "ERROR";
  remarks: string;
};

type RegistrationMasterRow = {
  id: string;
  cropRegistrationCode: string;
  farmerName: string;
  expectedYieldQtl: number;
};

type ProcessingImportBatch = {
  id: string;
  fileName: string;
  importDate: string;
  importedBy: string;
  rowCount: number;
  readyCount: number;
  errorCount: number;
  regCodeCount: number;
  totalBags: number;
  totalQtyQtl: number;
  status: "SAVED" | "REJECTED";
  rows: ImportedLotRow[];
  createdAt?: string;
};

type ProcessingFinalAdjustedLotSourceRow = {
  srNo: number;
  systemLotNo: string;
  govtLotNo: string;
  mappingStatus: "MAPPED" | "PENDING";
  regCode: string;
  farmerName: string;
  village: string;
  district: string;
  expectedYieldQtl: number;
  totalNetIntakeQtl: number;
  paymentVoucherNo: string;
  govtIntakeDate?: string;
  govtIntakeReceiptNo?: string;
  warehouseName: string;
  godownName: string;
  stackNumber: string;
  bags: number;
  netWeightQtl: number;
  moisturePercent: number;
  sourceType: "ORIGINAL" | "ADJUSTED";
  adjustedMark: string;
};

type ProcessingMasterLotRow = ProcessingFinalAdjustedLotSourceRow & {
  processingStatus: "READY_FOR_PROCESSING";
};

type GovtPvSheetPreview = {
  title: string;
  columns: string[];
  rows: Array<Record<string, string | number>>;
  totals: Record<string, string | number>;
};

type GovtPvPreview = {
  header: {
    agencyName: string;
    registrationNo: string;
    season: string;
    unitName: string;
    godownName: string;
    godownAddress: string;
    reportDate: string;
  };
  sheets: GovtPvSheetPreview[];
  fileName: string;
};

type ProcessingLotSourceSnapshot = {
  id: string;
  snapshotDate: string;
  savedBy: string;
  rowCount: number;
  mappedCount: number;
  pendingCount: number;
  adjustedCount: number;
  totalBags: number;
  totalQtyQtl: number;
  createdAt?: string;
};

type GovtLotMappingImportRow = {
  rowNo: number;
  systemLotNo: string;
  govtLotNo: string;
  regCode?: string;
  farmerName?: string;
  intakeDate?: string;
  intakeReceiptNo?: string;
  warehouseName?: string;
  godownName?: string;
  stackNumber?: string;
  stackNo?: string;
  bags?: number;
  netQtyQtl?: number;
  moisturePercent: number;
  remarks: string;
};

type GovtLotAutoMatchRow = GovtLotMappingImportRow & {
  matchedSystemLotNo: string;
  matchStatus:
    | "MATCHED"
    | "NOT_FOUND"
    | "AMBIGUOUS"
    | "FIELD_MISMATCH"
    | "DUPLICATE_GOVT_LOT"
    | "DUPLICATE_SYSTEM_LOT"
    | "ALREADY_MAPPED";
  problem: string;
  candidateCount: number;
};

type GovtPreviewBootstrap = {
  fileName: string;
  message: string;
  problems: string[];
  rows: GovtLotAutoMatchRow[];
};



const navItems: { key: ProcessingView; label: string; description: string }[] = [
  {
    key: "lotImport",
    label: "Lot Import",
    description: "Import lot details from department Excel sheets"
  },
  {
    key: "processingMaster",
    label: "Processing Master",
    description: "Mapped government lot master for processing work"
  },
  {
    key: "govtPvFormats",
    label: "Govt PV Formats",
    description: "Generate Godown Wise, Farmer Wise and Summary sheets for department submission"
  },
  {
    key: "formatConverter",
    label: "Format Converter",
    description: "Convert imported lot data into government formats"
  },
  {
    key: "processingEntries",
    label: "Processing Entries",
    description: "Future module for processing, grading and recovery"
  },
  {
    key: "exportHistory",
    label: "Export History",
    description: "Track generated files and submission packs"
  }
];

const requiredFieldRows = [
  ["Reg Code", "Grouping key. One Reg Code can have many lot numbers."],
  ["Lot Number", "Provided by the Excel sheet. The system must not generate it."],
  ["Godown", "Final/department godown name."],
  ["Stack Number", "Final stack/block number."],
  ["No. of Bags", "Bags for that lot row."],
  ["Total Quantity", "Net quantity in QTL."],
  ["Moisture %", "Moisture value if provided."]
];

function normalizeHeader(value: unknown) {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

function getCell(row: Record<string, unknown>, aliases: string[]) {
  const normalizedAliases = aliases.map(normalizeHeader);
  const match = Object.entries(row).find(([key]) => normalizedAliases.includes(normalizeHeader(key)));
  return match?.[1] ?? "";
}

function toNumber(value: unknown) {
  const parsed = Number(String(value ?? "").replace(/,/g, "").trim());
  return Number.isFinite(parsed) ? parsed : 0;
}

function toText(value: unknown) {
  return String(value ?? "").trim();
}

function toIsoDateValue(value: unknown) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  const raw = String(value ?? "").trim();
  if (!raw) {
    return "";
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return raw;
  }
  const nativeParsed = new Date(raw);
  if (!Number.isNaN(nativeParsed.getTime())) {
    return nativeParsed.toISOString().slice(0, 10);
  }
  if (/^\d{1,2}[-/]\d{1,2}[-/]\d{2,4}$/.test(raw)) {
    const parts = raw.split(/[-/]/).map((part) => part.trim());
    if (parts.length === 3) {
      let [part1, part2, year] = parts;
      const fullYear = year.length === 2 ? `20${year}` : year;
      const first = Number(part1);
      const second = Number(part2);
      if (first > 12 && second <= 12) {
        return `${fullYear.padStart(4, "0")}-${part2.padStart(2, "0")}-${part1.padStart(2, "0")}`;
      }
      return `${fullYear.padStart(4, "0")}-${part1.padStart(2, "0")}-${part2.padStart(2, "0")}`;
    }
  }
  const numeric = Number(raw);
  if (Number.isFinite(numeric) && numeric > 30000 && numeric < 60000) {
    const parsed = XLSX.SSF.parse_date_code(numeric);
    if (parsed) {
      const year = String(parsed.y).padStart(4, "0");
      const month = String(parsed.m).padStart(2, "0");
      const day = String(parsed.d).padStart(2, "0");
      return `${year}-${month}-${day}`;
    }
  }
  return raw;
}

function roundQtl(value: number) {
  return Number(value.toFixed(2));
}

function normalizeMatchText(value: unknown) {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

function normalizeLotNo(value: unknown) {
  return String(value ?? "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "");
}

function normalizeStackNo(value: unknown) {
  const text = String(value ?? "").trim();
  return /^\d+$/.test(text) ? String(Number(text)) : normalizeMatchText(text);
}

function isCloseNumber(left: number, right: number, tolerance: number) {
  return Math.abs(Number(left ?? 0) - Number(right ?? 0)) <= tolerance;
}

function formatMatchStatusLabel(status: GovtLotAutoMatchRow["matchStatus"]) {
  switch (status) {
    case "MATCHED":
      return "Matched";
    case "FIELD_MISMATCH":
      return "Field mismatch";
    case "NOT_FOUND":
      return "Not found";
    case "AMBIGUOUS":
      return "Ambiguous";
    case "DUPLICATE_GOVT_LOT":
      return "Duplicate govt lot";
    case "DUPLICATE_SYSTEM_LOT":
      return "Duplicate system lot";
    case "ALREADY_MAPPED":
      return "Already mapped";
    default:
      return status;
  }
}

function summarizeGovtMatchRows(rows: GovtLotAutoMatchRow[]) {
  const counts = rows.reduce((map, row) => {
    map.set(row.matchStatus, (map.get(row.matchStatus) ?? 0) + 1);
    return map;
  }, new Map<GovtLotAutoMatchRow["matchStatus"], number>());

  const orderedStatuses: GovtLotAutoMatchRow["matchStatus"][] = [
    "MATCHED",
    "FIELD_MISMATCH",
    "NOT_FOUND",
    "AMBIGUOUS",
    "DUPLICATE_GOVT_LOT",
    "DUPLICATE_SYSTEM_LOT",
    "ALREADY_MAPPED"
  ];

  return orderedStatuses
    .filter((status) => (counts.get(status) ?? 0) > 0)
    .map((status) => `${formatMatchStatusLabel(status)}: ${counts.get(status)}`);
}

function isSavableGovtMatchRow(row: GovtLotAutoMatchRow) {
  return Boolean(row.matchedSystemLotNo) && (row.matchStatus === "MATCHED" || row.matchStatus === "FIELD_MISMATCH");
}

function parseLotWorkbook(file: File): Promise<ImportedLotRow[]> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Unable to read the selected Excel file."));
    reader.onload = () => {
      try {
        const workbook = XLSX.read(reader.result, { type: "array" });
        const firstSheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[firstSheetName];
        const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(worksheet, {
          defval: "",
          raw: false
        });

        const parsedRows = rawRows
          .map((row, index): ImportedLotRow => {
            const regCode = toText(
              getCell(row, [
                "reg code",
                "reg no",
                "registration code",
                "crop registration",
                "farmer identification code",
                "farmer code"
              ])
            ).toUpperCase();
            const lotNumber = toText(
              getCell(row, ["lot number", "lot no", "lot id", "lot", "external lot code"])
            );
            const farmerName = toText(getCell(row, ["farmer name", "name of seed grower", "seed grower"]));
            const godownName = toText(getCell(row, ["godown", "godown name", "godown name/number", "warehouse"]));
            const stackNo = toText(getCell(row, ["stack", "stack no", "stack number", "stack no/block"]));
            const bags = toNumber(getCell(row, ["no of bags", "no. of bags", "bags"]));
            const netQtyQtl = toNumber(
              getCell(row, [
                "total quantity",
                "total quantity(in qts.)",
                "total quantity in qts",
                "total quantity qtls",
                "total quantity qt",
                "net qty",
                "net quantity",
                "qty",
                "quantity"
              ])
            );
            const moisturePercent = toNumber(getCell(row, ["moisture", "moisture %", "moisture percent"]));
            const errors = [];

            if (!regCode) errors.push("Reg Code missing");
            if (!lotNumber) errors.push("Lot Number missing");
            if (!godownName) errors.push("Godown missing");
            if (!stackNo) errors.push("Stack missing");
            if (bags <= 0) errors.push("Bags missing/invalid");
            if (netQtyQtl <= 0) errors.push("Quantity missing/invalid");
            if (netQtyQtl > 200) errors.push("Lot quantity above 200 QTL");

            return {
              rowNo: index + 2,
              regCode,
              farmerName,
              lotNumber,
              godownName,
              stackNo,
              bags,
              netQtyQtl,
              moisturePercent,
              expectedYieldQtl: 0,
              regTotalQtyQtl: 0,
              status: errors.length > 0 ? "ERROR" : "READY",
              remarks: errors.join(", ") || "Ready to import"
            };
          })
          .filter((row) => row.regCode || row.lotNumber || row.farmerName);

        resolve(parsedRows);
      } catch (error) {
        reject(error instanceof Error ? error : new Error("Excel parsing failed."));
      }
    };
    reader.readAsArrayBuffer(file);
  });
}

function parseGovtLotMappingWorkbook(file: File): Promise<GovtLotMappingImportRow[]> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Unable to read the selected government lot Excel file."));
    reader.onload = () => {
      try {
        const workbook = XLSX.read(reader.result, { type: "array", cellDates: true });
        const worksheet = workbook.Sheets[workbook.SheetNames[0]];
        const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(worksheet, {
          defval: "",
          raw: true
        });
        resolve(
          rawRows
            .map((row, index) => ({
              rowNo: index + 2,
              systemLotNo: toText(
                getCell(row, ["system lot no", "system lot number", "system lot", "system lot id"])
              ),
              govtLotNo: toText(
                getCell(row, [
                  "govt lot no",
                  "government lot no",
                  "government lot number",
                  "department lot no",
                  "department lot number",
                  "lot number",
                  "lot no",
                  "lot id",
                  "lot"
                ])
              ),
              regCode: toText(
                getCell(row, [
                  "reg code",
                  "reg no",
                  "registration code",
                  "crop registration",
                  "farmer identification code",
                  "farmer code"
                ])
              ).toUpperCase(),
              farmerName: toText(getCell(row, ["farmer name", "name of seed grower", "seed grower"])),
              intakeDate: toIsoDateValue(
                getCell(row, ["date of intake", "intake date", "date", "receipt date"])
              ),
              intakeReceiptNo: toText(
                getCell(row, [
                  "intake receipt number",
                  "intake receipt number:",
                  "intake receipt no",
                  "intake receipt no.",
                  "receipt no",
                  "receipt number"
                ])
              ),
              warehouseName: toText(
                getCell(row, ["warehouse", "warehouse name", "godown", "godown name", "godown name/number"])
              ),
              stackNumber: toText(getCell(row, ["stack", "stack no", "stack number", "stack no/block"])),
              bags: toNumber(getCell(row, ["no of bags", "no. of bags", "bags"])),
              netQtyQtl: toNumber(
                getCell(row, [
                  "adjusted net qty",
                  "adjusted net qty qtl",
                  "net qty",
                  "net quantity",
                  "total quantity",
                  "total quantity(in qts.)",
                  "total quantity in qts",
                  "quantity",
                  "qty"
                ])
              ),
              moisturePercent: toNumber(getCell(row, ["moisture", "moisture %", "moisture percent"])),
              remarks: toText(getCell(row, ["remarks", "remark", "note"]))
            }))
            .filter((row) => row.systemLotNo || row.govtLotNo || row.regCode || row.farmerName)
        );
      } catch (error) {
        reject(error instanceof Error ? error : new Error("Government lot Excel parsing failed."));
      }
    };
    reader.readAsArrayBuffer(file);
  });
}

function validateLotRowsWithExpectedYield(
  rows: ImportedLotRow[],
  registrations: RegistrationMasterRow[]
): ImportedLotRow[] {
  const registrationByCode = new Map(
    registrations.map((registration) => [
      registration.cropRegistrationCode.trim().toUpperCase(),
      registration
    ])
  );
  const totalByRegCode = rows.reduce((map, row) => {
    if (row.regCode) {
      map.set(row.regCode, roundQtl((map.get(row.regCode) ?? 0) + row.netQtyQtl));
    }
    return map;
  }, new Map<string, number>());

  return rows.map((row) => {
    const registration = registrationByCode.get(row.regCode);
    const expectedYieldQtl = Number(registration?.expectedYieldQtl ?? 0);
    const regTotalQtyQtl = roundQtl(totalByRegCode.get(row.regCode) ?? 0);
    const errors = [];

    if (!row.regCode) errors.push("Reg Code missing");
    if (!row.lotNumber) errors.push("Lot Number missing");
    if (!row.godownName) errors.push("Godown missing");
    if (!row.stackNo) errors.push("Stack missing");
    if (row.bags <= 0) errors.push("Bags missing/invalid");
    if (row.netQtyQtl <= 0) errors.push("Quantity missing/invalid");
    if (row.netQtyQtl > 200) errors.push("Lot quantity above 200 QTL");
    if (row.regCode && !registration) errors.push("Reg Code not found in master");
    if (registration && regTotalQtyQtl > expectedYieldQtl) {
      errors.push(`Reg total ${regTotalQtyQtl} QTL exceeds expected yield ${expectedYieldQtl} QTL`);
    }

    const status: ImportedLotRow["status"] = errors.length > 0 ? "ERROR" : "READY";

    return {
      ...row,
      farmerName: row.farmerName || registration?.farmerName || "",
      expectedYieldQtl,
      regTotalQtyQtl,
      status,
      remarks: errors.join(", ") || "Ready to import"
    };
  });
}

export default function ProcessingPage() {
  const [activeView, setActiveView] = useState<ProcessingView>("lotImport");
  const [navigationSearch, setNavigationSearch] = useState("");
  const { sidebarOpen, setSidebarOpen, closeMobileSidebar } = usePortalSidebar();
  const [selectedFileName, setSelectedFileName] = useState("");
  const [importRows, setImportRows] = useState<ImportedLotRow[]>([]);
  const [importError, setImportError] = useState("");
  const [importMessage, setImportMessage] = useState("");
  const [isSavingImport, setIsSavingImport] = useState(false);
  const [registrations, setRegistrations] = useState<RegistrationMasterRow[]>([]);
  const [registrationLoadError, setRegistrationLoadError] = useState("");
  const [authToken, setAuthToken] = useState("");
  const [savedImports, setSavedImports] = useState<ProcessingImportBatch[]>([]);
  const [finalLotSourceRows, setFinalLotSourceRows] = useState<ProcessingFinalAdjustedLotSourceRow[]>([]);
  const [govtMappingFileName, setGovtMappingFileName] = useState("");
  const [govtMappingRows, setGovtMappingRows] = useState<GovtLotMappingImportRow[]>([]);
  const [govtMappingMessage, setGovtMappingMessage] = useState("");
  const [govtMappingProblems, setGovtMappingProblems] = useState<string[]>([]);
  const [isSavingGovtMapping, setIsSavingGovtMapping] = useState(false);
  const [govtAutoMatchRows, setGovtAutoMatchRows] = useState<GovtLotAutoMatchRow[]>([]);
  const [showLegacyLotImport, setShowLegacyLotImport] = useState(false);
  const [processingLoginId, setProcessingLoginId] = useState("admin");
  const [processingPassword, setProcessingPassword] = useState("");
  const [isProcessingLoginSubmitting, setIsProcessingLoginSubmitting] = useState(false);
  const [sourceSnapshots, setSourceSnapshots] = useState<ProcessingLotSourceSnapshot[]>([]);
  const [sourceSnapshotMessage, setSourceSnapshotMessage] = useState("");
  const [isSavingSourceSnapshot, setIsSavingSourceSnapshot] = useState(false);
  const [processingMasterRows, setProcessingMasterRows] = useState<ProcessingMasterLotRow[]>([]);
  const [processingMasterSearch, setProcessingMasterSearch] = useState("");
  const [processingMasterWarehouse, setProcessingMasterWarehouse] = useState("");
  const [processingMasterSource, setProcessingMasterSource] = useState("ALL");
  const [govtPvGodownName, setGovtPvGodownName] = useState("PIYUSH ASSOCIATES");
  const [govtPvReportDate, setGovtPvReportDate] = useState(new Date().toISOString().slice(0, 10));
  const [govtPvPreview, setGovtPvPreview] = useState<GovtPvPreview | null>(null);
  const [govtPvError, setGovtPvError] = useState("");
  const [isGovtPvLoading, setIsGovtPvLoading] = useState(false);
  const [isGovtPvDownloading, setIsGovtPvDownloading] = useState(false);

  const importSummary = useMemo(() => {
    const readyRows = importRows.filter((row) => row.status === "READY");
    const errorRows = importRows.filter((row) => row.status === "ERROR");
    const regCodes = new Set(importRows.map((row) => row.regCode).filter(Boolean));
    return {
      totalRows: importRows.length,
      readyRows: readyRows.length,
      errorRows: errorRows.length,
      regCodes: regCodes.size,
      totalBags: readyRows.reduce((sum, row) => sum + row.bags, 0),
      totalQty: Number(readyRows.reduce((sum, row) => sum + row.netQtyQtl, 0).toFixed(2))
    };
  }, [importRows]);

  const registrationSummaryRows = useMemo(() => {
    const grouped = new Map<
      string,
      {
        regCode: string;
        farmerName: string;
        lotCount: number;
        totalQtyQtl: number;
        expectedYieldQtl: number;
        balanceQtl: number;
        status: "READY" | "ERROR";
      }
    >();

    for (const row of importRows) {
      if (!row.regCode) {
        continue;
      }
      const current =
        grouped.get(row.regCode) ??
        {
          regCode: row.regCode,
          farmerName: row.farmerName,
          lotCount: 0,
          totalQtyQtl: 0,
          expectedYieldQtl: row.expectedYieldQtl,
          balanceQtl: 0,
          status: "READY" as const
        };
      current.lotCount += 1;
      current.totalQtyQtl = roundQtl(current.totalQtyQtl + row.netQtyQtl);
      current.expectedYieldQtl = row.expectedYieldQtl;
      current.balanceQtl = roundQtl(current.expectedYieldQtl - current.totalQtyQtl);
      current.status = row.status === "ERROR" || current.balanceQtl < 0 ? "ERROR" : "READY";
      grouped.set(row.regCode, current);
    }

    return Array.from(grouped.values()).sort((left, right) =>
      left.regCode.localeCompare(right.regCode, "en", { numeric: true, sensitivity: "base" })
    );
  }, [importRows]);

  const finalLotSourceSummary = useMemo(() => {
    const mappedRows = finalLotSourceRows.filter((row) => row.mappingStatus === "MAPPED");
    return {
      totalLots: finalLotSourceRows.length,
      mappedLots: mappedRows.length,
      pendingLots: finalLotSourceRows.length - mappedRows.length,
      adjustedLots: finalLotSourceRows.filter((row) => row.sourceType === "ADJUSTED").length,
      totalBags: finalLotSourceRows.reduce((sum, row) => sum + Number(row.bags ?? 0), 0),
      totalQty: roundQtl(finalLotSourceRows.reduce((sum, row) => sum + Number(row.netWeightQtl ?? 0), 0))
    };
  }, [finalLotSourceRows]);

  const processingMasterFilteredRows = useMemo(() => {
    const search = processingMasterSearch.trim().toLowerCase();
    return processingMasterRows.filter((row) => {
      if (processingMasterWarehouse && row.warehouseName !== processingMasterWarehouse) {
        return false;
      }
      if (processingMasterSource !== "ALL" && row.sourceType !== processingMasterSource) {
        return false;
      }
      if (!search) {
        return true;
      }
      return [
        row.systemLotNo,
        row.govtLotNo,
        row.regCode,
        row.farmerName,
        row.warehouseName,
        row.stackNumber
      ]
        .join(" ")
        .toLowerCase()
        .includes(search);
    });
  }, [processingMasterRows, processingMasterSearch, processingMasterSource, processingMasterWarehouse]);

  const processingMasterSummary = useMemo(() => ({
    totalLots: processingMasterFilteredRows.length,
    totalBags: processingMasterFilteredRows.reduce((sum, row) => sum + Number(row.bags ?? 0), 0),
    totalQty: roundQtl(processingMasterFilteredRows.reduce((sum, row) => sum + Number(row.netWeightQtl ?? 0), 0)),
    adjustedLots: processingMasterFilteredRows.filter((row) => row.sourceType === "ADJUSTED").length,
    warehouses: new Set(processingMasterRows.map((row) => row.warehouseName).filter(Boolean)).size
  }), [processingMasterFilteredRows, processingMasterRows]);

  const govtPvGodownOptions = useMemo(
    () =>
      ["ALL", ...Array.from(
        new Set(
          [...processingMasterRows.map((row) => row.warehouseName), ...finalLotSourceRows.map((row) => row.warehouseName)].filter(
            Boolean
          )
        )
      ).sort((left, right) => left.localeCompare(right, "en", { sensitivity: "base" }))],
    [finalLotSourceRows, processingMasterRows]
  );

  function buildGovtAutoMatches(rows: GovtLotMappingImportRow[]) {
    const govtCounts = rows.reduce((map, row) => {
      const key = normalizeLotNo(row.govtLotNo);
      if (key) {
        map.set(key, (map.get(key) ?? 0) + 1);
      }
      return map;
    }, new Map<string, number>());

    const matches = rows.map((row): GovtLotAutoMatchRow => {
      const govtKey = normalizeLotNo(row.govtLotNo);
      const buildDirectMatchResult = (direct: ProcessingFinalAdjustedLotSourceRow): GovtLotAutoMatchRow => {
        if (direct.mappingStatus === "MAPPED" && normalizeLotNo(direct.govtLotNo) !== govtKey) {
          return {
            ...row,
            matchedSystemLotNo: direct.systemLotNo,
            matchStatus: "ALREADY_MAPPED",
            problem: `System Lot ${direct.systemLotNo} is already mapped to ${direct.govtLotNo}`,
            candidateCount: 1
          };
        }

        const mismatches = [];
        if (row.regCode && normalizeMatchText(direct.regCode) !== normalizeMatchText(row.regCode)) {
          mismatches.push(`Reg Code system=${direct.regCode}, file=${row.regCode}`);
        }
        if (row.warehouseName && normalizeMatchText(direct.warehouseName) !== normalizeMatchText(row.warehouseName)) {
          mismatches.push(`Warehouse system=${direct.warehouseName}, file=${row.warehouseName}`);
        }
        if (row.stackNumber && normalizeStackNo(direct.stackNumber) !== normalizeStackNo(row.stackNumber)) {
          mismatches.push(`Stack system=${direct.stackNumber}, file=${row.stackNumber}`);
        }
        if (Number(row.bags ?? 0) > 0 && Number(direct.bags ?? 0) !== Number(row.bags ?? 0)) {
          mismatches.push(`Bags system=${direct.bags}, file=${row.bags}`);
        }
        if (Number(row.netQtyQtl ?? 0) > 0 && !isCloseNumber(direct.netWeightQtl, Number(row.netQtyQtl), 0.05)) {
          mismatches.push(`Qty system=${direct.netWeightQtl}, file=${row.netQtyQtl}`);
        }

        if (mismatches.length > 0) {
          return {
            ...row,
            matchedSystemLotNo: direct.systemLotNo,
            matchStatus: "FIELD_MISMATCH",
            problem: mismatches.join("; "),
            candidateCount: 1
          };
        }

        return {
          ...row,
          matchedSystemLotNo: direct.systemLotNo,
          matchStatus: "MATCHED",
          problem: "",
          candidateCount: 1
        };
      };

      if (!row.govtLotNo) {
        return {
          ...row,
          matchedSystemLotNo: "",
          matchStatus: "NOT_FOUND",
          problem: "Govt Lot No. missing",
          candidateCount: 0
        };
      }
      if ((govtCounts.get(govtKey) ?? 0) > 1) {
        return {
          ...row,
          matchedSystemLotNo: "",
          matchStatus: "DUPLICATE_GOVT_LOT",
          problem: `Govt Lot No. ${row.govtLotNo} appears more than once in uploaded file`,
          candidateCount: 0
        };
      }

      if (row.systemLotNo || row.govtLotNo) {
        const direct = finalLotSourceRows.find(
          (source) =>
            normalizeLotNo(source.systemLotNo) ===
            normalizeLotNo(row.systemLotNo || row.govtLotNo)
        );
        if (!direct) {
          if (row.systemLotNo) {
            return {
              ...row,
              matchedSystemLotNo: "",
              matchStatus: "NOT_FOUND",
              problem: `System Lot No. ${row.systemLotNo} not found in final adjusted source`,
              candidateCount: 0
            };
          }
        } else {
          return buildDirectMatchResult(direct);
        }
      }

      const candidates = finalLotSourceRows.filter((source) => {
        if (source.mappingStatus === "MAPPED") {
          return false;
        }
        if (row.regCode && normalizeMatchText(source.regCode) !== normalizeMatchText(row.regCode)) {
          return false;
        }
        if (row.warehouseName && normalizeMatchText(source.warehouseName) !== normalizeMatchText(row.warehouseName)) {
          return false;
        }
        if (row.stackNumber && normalizeStackNo(source.stackNumber) !== normalizeStackNo(row.stackNumber)) {
          return false;
        }
        if (Number(row.bags ?? 0) > 0 && Number(source.bags ?? 0) !== Number(row.bags ?? 0)) {
          return false;
        }
        if (Number(row.netQtyQtl ?? 0) > 0 && !isCloseNumber(source.netWeightQtl, Number(row.netQtyQtl), 0.05)) {
          return false;
        }
        if (!row.regCode && row.farmerName && normalizeMatchText(source.farmerName) !== normalizeMatchText(row.farmerName)) {
          return false;
        }
        return true;
      });

      if (candidates.length === 1) {
        return {
          ...row,
          matchedSystemLotNo: candidates[0].systemLotNo,
          matchStatus: "MATCHED",
          problem: "",
          candidateCount: 1
        };
      }
      if (candidates.length > 1) {
        return {
          ...row,
          matchedSystemLotNo: "",
          matchStatus: "AMBIGUOUS",
          problem: `Multiple possible system lots found (${candidates.length}). Add more matching fields like bags/qty/stack.`,
          candidateCount: candidates.length
        };
      }
      return {
        ...row,
        matchedSystemLotNo: "",
        matchStatus: "NOT_FOUND",
        problem: "No matching final adjusted system lot found",
        candidateCount: 0
      };
    });

    const systemCounts = matches.reduce((map, row) => {
      if (row.matchStatus === "MATCHED" && row.matchedSystemLotNo) {
        map.set(row.matchedSystemLotNo, (map.get(row.matchedSystemLotNo) ?? 0) + 1);
      }
      return map;
    }, new Map<string, number>());

    return matches.map((row) =>
      row.matchStatus === "MATCHED" && (systemCounts.get(row.matchedSystemLotNo) ?? 0) > 1
        ? {
            ...row,
            matchStatus: "DUPLICATE_SYSTEM_LOT" as const,
            problem: `System Lot ${row.matchedSystemLotNo} matched more than once in uploaded file`
          }
        : row
    );
  }

  async function handleLotFileUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    setImportError("");
    setImportRows([]);
    setSelectedFileName(file?.name ?? "");

    if (!file) {
      return;
    }

    try {
      const rows = await parseLotWorkbook(file);
      setImportRows(validateLotRowsWithExpectedYield(rows, registrations));
    } catch (error) {
      setImportError(error instanceof Error ? error.message : "Unable to import Excel file.");
    }
  }

  async function loadSavedProcessingImports(token: string) {
    const response = await fetch(`${API_BASE}/api/seed/processing/lot-imports`, {
      headers: {
        Authorization: `Bearer ${token}`
      }
    });
    if (!response.ok) {
      throw new Error("Unable to load saved processing imports.");
    }
    const data = (await response.json()) as ProcessingImportBatch[];
    setSavedImports(data ?? []);
  }

  async function loadFinalAdjustedLotSource(token: string) {
    const response = await fetch(`${API_BASE}/api/seed/processing/final-adjusted-lots`, {
      headers: {
        Authorization: `Bearer ${token}`
      }
    });
    if (!response.ok) {
      throw new Error("Unable to load final adjusted lot source.");
    }
    const data = (await response.json()) as ProcessingFinalAdjustedLotSourceRow[];
    setFinalLotSourceRows(data ?? []);
  }

  async function loadSourceSnapshots(token: string) {
    const response = await fetch(`${API_BASE}/api/seed/processing/final-adjusted-lots/snapshots`, {
      headers: {
        Authorization: `Bearer ${token}`
      }
    });
    if (!response.ok) {
      throw new Error("Unable to load saved processing source snapshots.");
    }
    const data = (await response.json()) as ProcessingLotSourceSnapshot[];
    setSourceSnapshots(data ?? []);
  }

  async function loadProcessingMasterLots(token: string) {
    const response = await fetch(`${API_BASE}/api/seed/processing/master-lots`, {
      headers: {
        Authorization: `Bearer ${token}`
      }
    });
    if (!response.ok) {
      throw new Error("Unable to load processing master.");
    }
    const data = (await response.json()) as ProcessingMasterLotRow[];
    setProcessingMasterRows(data ?? []);
  }

  async function loadProcessingWorkspace(token: string) {
    const response = await fetch(`${API_BASE}/api/seed/bootstrap/core`, {
      headers: {
        Authorization: `Bearer ${token}`
      }
    });
    if (!response.ok) {
      throw new Error("Unable to load registration master. Please login again.");
    }
    const data = (await response.json()) as { registrations: RegistrationMasterRow[] };
    setRegistrations(data.registrations ?? []);
    setRegistrationLoadError("");
    await Promise.all([
      loadSavedProcessingImports(token),
      loadFinalAdjustedLotSource(token),
      loadSourceSnapshots(token),
      loadProcessingMasterLots(token)
    ]);
  }

  async function previewGovtPvFormats() {
    setGovtPvError("");
    if (!authToken) {
      setGovtPvError("Login first, then load Govt PV formats.");
      return;
    }
    if (!govtPvGodownName.trim()) {
      setGovtPvError("Select a godown first.");
      return;
    }
    setIsGovtPvLoading(true);
    try {
      const response = await fetch(`${API_BASE}/api/seed/processing/govt-pv/preview`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${authToken}`
        },
        body: JSON.stringify({
          godownName: govtPvGodownName,
          reportDate: govtPvReportDate
        })
      });
      if (!response.ok) {
        const errorBody = await response.json().catch(() => null);
        throw new Error(errorBody?.message || "Unable to build Govt PV preview.");
      }
      const data = (await response.json()) as GovtPvPreview;
      setGovtPvPreview(data);
    } catch (error) {
      setGovtPvError(error instanceof Error ? error.message : "Unable to build Govt PV preview.");
    } finally {
      setIsGovtPvLoading(false);
    }
  }

  async function downloadGovtPvFormats() {
    setGovtPvError("");
    if (!authToken) {
      setGovtPvError("Login first, then download Govt PV formats.");
      return;
    }
    if (!govtPvGodownName.trim()) {
      setGovtPvError("Select a godown first.");
      return;
    }
    setIsGovtPvDownloading(true);
    try {
      const response = await fetch(`${API_BASE}/api/seed/processing/govt-pv/export`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${authToken}`
        },
        body: JSON.stringify({
          godownName: govtPvGodownName,
          reportDate: govtPvReportDate
        })
      });
      if (!response.ok) {
        const errorBody = await response.json().catch(() => null);
        throw new Error(errorBody?.message || "Unable to export Govt PV workbook.");
      }
      const blob = await response.blob();
      const downloadUrl = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      const disposition = response.headers.get("Content-Disposition") || "";
      const match = disposition.match(/filename=\"?([^\";]+)\"?/i);
      link.href = downloadUrl;
      link.download = match?.[1] || "govt-pv-format.xlsx";
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(downloadUrl);
    } catch (error) {
      setGovtPvError(error instanceof Error ? error.message : "Unable to export Govt PV workbook.");
    } finally {
      setIsGovtPvDownloading(false);
    }
  }

  async function savePulledPlatformLotsSnapshot() {
    setSourceSnapshotMessage("");
    setGovtMappingProblems([]);
    if (!authToken) {
      setRegistrationLoadError("Login first, then save pulled lots.");
      return;
    }
    setIsSavingSourceSnapshot(true);
    try {
      const response = await fetch(`${API_BASE}/api/seed/processing/final-adjusted-lots/snapshots`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${authToken}`
        }
      });
      if (!response.ok) {
        const errorBody = await response.json().catch(() => null);
        throw new Error(errorBody?.message || "Unable to save pulled platform lots.");
      }
      const saved = (await response.json()) as ProcessingLotSourceSnapshot;
      setSourceSnapshotMessage(`Saved ${saved.rowCount} pulled platform lot(s) into Processing database.`);
      await Promise.all([loadFinalAdjustedLotSource(authToken), loadSourceSnapshots(authToken)]);
    } catch (error) {
      setRegistrationLoadError(error instanceof Error ? error.message : "Unable to save pulled platform lots.");
    } finally {
      setIsSavingSourceSnapshot(false);
    }
  }

  async function handleProcessingLogin() {
    setRegistrationLoadError("");
    setGovtMappingProblems([]);
    setIsProcessingLoginSubmitting(true);
    try {
      const response = await fetch(`${API_BASE}/api/auth/login`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          email: processingLoginId.trim(),
          password: processingPassword
        })
      });
      if (!response.ok) {
        const errorBody = await response.json().catch(() => null);
        throw new Error(errorBody?.message || "Invalid login.");
      }
      const data = (await response.json()) as {
        token: string;
        user?: Record<string, unknown>;
        permissions?: Record<string, unknown>;
      };
      if (!data.token) {
        throw new Error("Login token was not received.");
      }
      setAuthToken(data.token);
      if (typeof window !== "undefined") {
        const previousRaw = window.localStorage.getItem(AUTH_STORAGE_KEY);
        const previous = previousRaw ? JSON.parse(previousRaw) as Record<string, unknown> : {};
        window.localStorage.setItem(
          AUTH_STORAGE_KEY,
          JSON.stringify({
            ...previous,
            user: data.user ?? previous.user,
            permissions: data.permissions ?? previous.permissions,
            token: data.token
          })
        );
      }
      await loadProcessingWorkspace(data.token);
    } catch (error) {
      setRegistrationLoadError(error instanceof Error ? error.message : "Unable to login and pull processing data.");
    } finally {
      setIsProcessingLoginSubmitting(false);
    }
  }

  async function saveProcessingImport() {
    setImportError("");
    setImportMessage("");
    if (!authToken) {
      setImportError("Login token not found. Open the main platform and login first.");
      return;
    }
    if (!selectedFileName) {
      setImportError("Select an Excel file first.");
      return;
    }
    if (importSummary.readyRows === 0) {
      setImportError("No ready rows available to save.");
      return;
    }
    if (importSummary.errorRows > 0) {
      setImportError("Resolve all import errors before saving.");
      return;
    }

    setIsSavingImport(true);
    try {
      const response = await fetch(`${API_BASE}/api/seed/processing/lot-imports`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${authToken}`
        },
        body: JSON.stringify({
          fileName: selectedFileName,
          rows: importRows
        })
      });
      if (!response.ok) {
        const errorBody = await response.json().catch(() => null);
        throw new Error(errorBody?.message || "Unable to save processing import.");
      }
      const saved = (await response.json()) as ProcessingImportBatch;
      setSavedImports((current) => [saved, ...current.filter((item) => item.id !== saved.id)].slice(0, 25));
      setImportMessage(`Saved ${saved.readyCount} lot row(s) from ${saved.fileName}.`);
    } catch (error) {
      setImportError(error instanceof Error ? error.message : "Unable to save processing import.");
    } finally {
      setIsSavingImport(false);
    }
  }

  async function handleGovtMappingFileUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    setGovtMappingMessage("");
    setGovtMappingProblems([]);
    setGovtMappingRows([]);
    setGovtAutoMatchRows([]);
    setGovtMappingFileName(file?.name ?? "");
    if (!file) {
      return;
    }
    try {
      const parsedRows = await parseGovtLotMappingWorkbook(file);
      const matchedRows = buildGovtAutoMatches(parsedRows);
      setGovtAutoMatchRows(matchedRows);
      setGovtMappingRows(
        matchedRows
          .filter((row) => isSavableGovtMatchRow(row))
          .map((row) => ({
            rowNo: row.rowNo,
            systemLotNo: row.matchedSystemLotNo,
            govtLotNo: row.govtLotNo,
            regCode: row.regCode || "",
            farmerName: row.farmerName || "",
            intakeDate: row.intakeDate || "",
            intakeReceiptNo: row.intakeReceiptNo || "",
            godownName: row.warehouseName || "",
            stackNo: row.stackNumber || "",
            bags: Number(row.bags ?? 0),
            netQtyQtl: Number(row.netQtyQtl ?? 0),
            moisturePercent: row.moisturePercent,
            remarks: row.remarks
          }))
      );
      const problemRows = matchedRows.filter((row) => row.matchStatus !== "MATCHED");
      const matchedCount = matchedRows.length - problemRows.length;
      const statusSummary = summarizeGovtMatchRows(matchedRows);
      const message =
        problemRows.length === 0
          ? `Government file read successfully: ${matchedRows.length} row(s), all matched.`
          : `Government file read: ${matchedRows.length} row(s), ${matchedCount} matched, ${problemRows.length} problem row(s). ${statusSummary.join(" | ")}`;
      if (typeof window !== "undefined") {
        window.alert(message);
      }
      setGovtMappingMessage(message);
      setGovtMappingProblems(
        problemRows.map(
          (row) => `Row ${row.rowNo} [${formatMatchStatusLabel(row.matchStatus)}]: ${row.problem}`
        )
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to import government lot mapping.";
      setGovtMappingProblems([message]);
      if (typeof window !== "undefined") {
        window.alert(message);
      }
    }
  }

  function downloadGovtLotMappingTemplate() {
    const rows = finalLotSourceRows.map((row, index) => ({
      "Sr No.": index + 1,
      "System Lot No.": row.systemLotNo,
      "Govt Lot No.": row.govtLotNo,
      "Reg Code": row.regCode,
      "Farmer Name": row.farmerName,
      "Date of Intake": row.govtIntakeDate || "",
      "Intake Receipt No.": row.govtIntakeReceiptNo || "",
      "Warehouse Name": row.warehouseName,
      "Stack Number": row.stackNumber,
      Bags: row.bags,
      "Adjusted Net Qty (QTL)": row.netWeightQtl,
      "Moisture %": row.moisturePercent || "",
      Source: row.sourceType,
      Status: row.mappingStatus
    }));
    const worksheet = XLSX.utils.json_to_sheet(rows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Govt Lot Mapping");
    XLSX.writeFile(workbook, "govt-lot-mapping-template.xlsx");
  }

  async function saveGovtLotMappings() {
    setGovtMappingMessage("");
    setGovtMappingProblems([]);
    if (!authToken) {
      setGovtMappingProblems(["Login token not found. Open the main platform and login first."]);
      return;
    }
    if (!govtMappingFileName) {
      setGovtMappingProblems(["Select a government lot mapping Excel file first."]);
      return;
    }
    if (govtMappingRows.length === 0) {
      setGovtMappingProblems(["No mapping rows were found in selected Excel file."]);
      return;
    }

    setIsSavingGovtMapping(true);
    try {
      const response = await fetch(`${API_BASE}/api/seed/processing/govt-lot-mappings`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${authToken}`
        },
        body: JSON.stringify({
          fileName: govtMappingFileName,
          rows: govtMappingRows
        })
      });
      if (!response.ok) {
        const errorBody = await response.json().catch(() => null);
        throw new Error(errorBody?.message || "Unable to save government lot mapping.");
      }
      const data = (await response.json()) as {
        success: boolean;
        savedCount: number;
        problems: string[];
      };
      if (!data.success) {
        setGovtMappingProblems(data.problems ?? ["Government lot mapping could not be saved."]);
        if (typeof window !== "undefined") {
          window.alert(`Government lot mapping not saved.\n\n${(data.problems ?? []).slice(0, 8).join("\n")}`);
        }
        return;
      }
      const message = `Saved ${data.savedCount} government lot mapping row(s). Processing Master is updated.`;
      setGovtMappingMessage(message);
      setGovtMappingRows([]);
      setGovtAutoMatchRows([]);
      setGovtMappingFileName("");
      await Promise.all([
        loadFinalAdjustedLotSource(authToken),
        loadSourceSnapshots(authToken),
        loadProcessingMasterLots(authToken)
      ]);
      if (typeof window !== "undefined") {
        window.alert(message);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to save government lot mapping.";
      setGovtMappingProblems([message]);
      if (typeof window !== "undefined") {
        window.alert(message);
      }
    } finally {
      setIsSavingGovtMapping(false);
    }
  }

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    try {
      const rawAuth = window.localStorage.getItem(AUTH_STORAGE_KEY);
      const parsedAuth = rawAuth ? (JSON.parse(rawAuth) as { token?: string }) : null;
      const token = parsedAuth?.token;
      if (!token) {
        setRegistrationLoadError("Login token not found. Login here or open the main platform and login first.");
        return;
      }
      setAuthToken(token);

      loadProcessingWorkspace(token)
        .catch((error) => {
          setRegistrationLoadError(error instanceof Error ? error.message : "Unable to load processing data.");
        });
    } catch {
      setRegistrationLoadError("Unable to read login session.");
    }
  }, []);

  useEffect(() => {
    if (importRows.length === 0 || registrations.length === 0) {
      return;
    }
    setImportRows((current) => validateLotRowsWithExpectedYield(current, registrations));
  }, [registrations]);

  useEffect(() => {
    if (typeof window === "undefined" || govtAutoMatchRows.length > 0) {
      return;
    }


    const rawPreview = window.localStorage.getItem(PROCESSING_PREVIEW_STORAGE_KEY);
    if (!rawPreview) {
      return;
    }

    try {
      const preview = JSON.parse(rawPreview) as GovtPreviewBootstrap;
      if (!Array.isArray(preview.rows) || typeof preview.message !== "string") {
        return;
      }

      setGovtMappingFileName(preview.fileName || "INTAKE REPORT (1).xlsx");
      setGovtAutoMatchRows(preview.rows);
      setGovtMappingRows(
        preview.rows
          .filter((row) => isSavableGovtMatchRow(row))
          .map((row) => ({
            rowNo: row.rowNo,
            systemLotNo: row.matchedSystemLotNo,
            govtLotNo: row.govtLotNo,
            regCode: row.regCode || "",
            farmerName: row.farmerName || "",
            godownName: row.warehouseName || "",
            stackNo: row.stackNumber || "",
            bags: Number(row.bags ?? 0),
            netQtyQtl: Number(row.netQtyQtl ?? 0),
            moisturePercent: row.moisturePercent,
            remarks: row.remarks
          }))
      );
      setGovtMappingMessage(preview.message);
      setGovtMappingProblems(preview.problems ?? []);
    } catch {
      window.localStorage.removeItem(PROCESSING_PREVIEW_STORAGE_KEY);
    }
  }, [govtAutoMatchRows.length]);

  useEffect(() => {
    if (!govtPvGodownName && govtPvGodownOptions.length > 0) {
      setGovtPvGodownName(govtPvGodownOptions[0]);
    }
  }, [govtPvGodownName, govtPvGodownOptions]);

  return (
    <main className={`appShell ${sidebarOpen ? "" : "portalSidebarClosed"}`}>
      <PortalHeader activeModule="processing" sidebarOpen={sidebarOpen} onToggleSidebar={() => setSidebarOpen((open) => !open)} />
      <PortalAnnouncement seasonLabel={ACTIVE_SEASON.label} moduleLabel="Seed Processing" />

      <div className="layout">
        <button className="portalSidebarBackdrop" type="button" aria-label="Close navigation" tabIndex={sidebarOpen ? 0 : -1} onClick={() => setSidebarOpen(false)} />
        <PortalSidebar search={navigationSearch} onSearch={setNavigationSearch} online={!!authToken}>
          <nav className="navList" aria-label="Processing navigation">
            <div className="navSection active">
              <div className="navSectionButton active"><PortalIcon name="processing" /><span>Processing</span></div>
              <div className="navSubList">
                {navItems.filter((item) => item.label.toLowerCase().includes(navigationSearch.trim().toLowerCase())).map((item) => (
                  <button
                    className={`navSubButton ${activeView === item.key ? "active" : ""}`}
                    key={item.key}
                    type="button"
                    onClick={() => { setActiveView(item.key); closeMobileSidebar(); }}
                    aria-current={activeView === item.key ? "page" : undefined}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              {navItems.every((item) => !item.label.toLowerCase().includes(navigationSearch.trim().toLowerCase())) ? <p className="portalNavEmpty">No matching menu items.</p> : null}
            </div>
          </nav>

          <div className="sidebarCard">
            <strong>Import Rule</strong>
            <p>
              Reg Code is the grouping key. One Reg Code can have many lot numbers, but total lot quantity under that
              Reg Code cannot exceed expected yield.
            </p>
          </div>
        </PortalSidebar>

        <section className="contentArea" id="workspace-content" tabIndex={-1}>
          <div className="contentHeader">
            <h2><PortalIcon name="processing" />{navItems.find((item) => item.key === activeView)?.label}</h2>
            <p>{navItems.find((item) => item.key === activeView)?.description}</p>
          </div>

          {activeView === "lotImport" && (
            <div className="contentStack">
              {registrationLoadError || !authToken ? (
                <section className="panel processingLoginPanel">
                  <div className="panelHeader">
                    <div>
                      <h3>Connect Processing Module to Backend</h3>
                      <p className="mastersIntro">
                        Login is required before pulling final adjusted lots from the Platform Module.
                      </p>
                    </div>
                  </div>
                  <div className="formGrid">
                    <label>
                      <span>User ID</span>
                      <input
                        value={processingLoginId}
                        onChange={(event) => setProcessingLoginId(event.target.value)}
                      />
                    </label>
                    <label>
                      <span>Password</span>
                      <input
                        type="password"
                        value={processingPassword}
                        onChange={(event) => setProcessingPassword(event.target.value)}
                      />
                    </label>
                    <label>
                      <span>Backend</span>
                      <input readOnly value={API_BASE || ACTIVE_SEASON.label} />
                    </label>
                  </div>
                  {registrationLoadError ? <p className="loginError">{registrationLoadError}</p> : null}
                  <div className="actionsFooter">
                    <button
                      className="primaryButton"
                      disabled={isProcessingLoginSubmitting}
                      type="button"
                      onClick={() => void handleProcessingLogin()}
                    >
                      {isProcessingLoginSubmitting ? "Connecting..." : "Login & Pull Lots"}
                    </button>
                  </div>
                </section>
              ) : null}

              <section className="metricsPanel dashboardMetricsPanel">
                <div className="metricBox">
                  <span>Final System Lots</span>
                  <strong>{finalLotSourceSummary.totalLots}</strong>
                </div>
                <div className="metricBox">
                  <span>Govt Mapped</span>
                  <strong>{finalLotSourceSummary.mappedLots}</strong>
                </div>
                <div className="metricBox">
                  <span>Pending Mapping</span>
                  <strong>{finalLotSourceSummary.pendingLots}</strong>
                </div>
                <div className="metricBox">
                  <span>Adjusted Lots</span>
                  <strong>{finalLotSourceSummary.adjustedLots}</strong>
                </div>
                <div className="metricBox">
                  <span>Processing Qty</span>
                  <strong>{finalLotSourceSummary.totalQty} QTL</strong>
                </div>
              </section>

              <section className="panel">
                <div className="panelHeader">
                  <div>
                    <h3>Pulled from Platform Module: Final Adjusted Lot Source</h3>
                    <p className="mastersIntro">
                      This is the actual processing source. It uses final adjusted stack position lot-wise. Main
                      intake, voucher, original lot and adjustment data are only read; they are not changed.
                    </p>
                  </div>
                  <div className="panelHeaderActions">
                    <button
                      className="secondaryButton"
                      type="button"
                      onClick={() => {
                        if (!authToken) {
                          setRegistrationLoadError("Login first, then refresh pulled lots.");
                          return;
                        }
                        void loadProcessingWorkspace(authToken).catch((error) => {
                          setRegistrationLoadError(
                            error instanceof Error ? error.message : "Unable to refresh pulled lots."
                          );
                        });
                      }}
                    >
                      Refresh Pulled Lots
                    </button>
                    <button
                      className="secondaryButton"
                      disabled={isSavingSourceSnapshot || finalLotSourceRows.length === 0}
                      type="button"
                      onClick={() => void savePulledPlatformLotsSnapshot()}
                    >
                      {isSavingSourceSnapshot ? "Saving..." : "Save Pulled Lots"}
                    </button>
                    <button className="secondaryButton" type="button" onClick={downloadGovtLotMappingTemplate}>
                      Download Govt Lot Template
                    </button>
                  </div>
                </div>
                {sourceSnapshotMessage ? <p className="successText">{sourceSnapshotMessage}</p> : null}
                <div className="tableWrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Sr</th>
                        <th>System Lot No.</th>
                        <th>Govt Lot No.</th>
                        <th>Status</th>
                        <th>Reg Code</th>
                        <th>Farmer</th>
                        <th>Warehouse</th>
                        <th>Stack</th>
                        <th>Bags</th>
                        <th>Adjusted Net Qty</th>
                        <th>Source</th>
                      </tr>
                    </thead>
                    <tbody>
                      {finalLotSourceRows.length === 0 ? (
                        <tr>
                          <td colSpan={11}>Final adjusted lot source is not loaded yet.</td>
                        </tr>
                      ) : (
                        finalLotSourceRows.slice(0, 80).map((row) => (
                          <tr key={`${row.systemLotNo}-${row.regCode}-${row.stackNumber}`}>
                            <td>{row.srNo}</td>
                            <td>{row.systemLotNo}</td>
                            <td>{row.govtLotNo || "-"}</td>
                            <td>
                              <span className={`statusPill ${row.mappingStatus === "MAPPED" ? "paid" : "draft"}`}>
                                {row.mappingStatus}
                              </span>
                            </td>
                            <td>{row.regCode}</td>
                            <td>{row.farmerName}</td>
                            <td>{row.warehouseName}</td>
                            <td>{row.stackNumber}</td>
                            <td>{row.bags}</td>
                            <td>{row.netWeightQtl} QTL</td>
                            <td>{row.sourceType}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
                {finalLotSourceRows.length > 80 ? (
                  <p className="mastersIntro">Showing first 80 rows. Download template for the full list.</p>
                ) : null}
              </section>

              <section className="panel">
                <div className="panelHeader">
                  <div>
                    <h3>Saved Processing Source Snapshots</h3>
                    <p className="mastersIntro">
                      These are saved copies of the pulled platform lot position inside Processing database.
                    </p>
                  </div>
                </div>
                <div className="tableWrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Rows</th>
                        <th>Mapped</th>
                        <th>Pending</th>
                        <th>Adjusted</th>
                        <th>Bags</th>
                        <th>Qty</th>
                        <th>Saved By</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sourceSnapshots.length === 0 ? (
                        <tr>
                          <td colSpan={8}>No pulled platform source snapshot saved yet.</td>
                        </tr>
                      ) : (
                        sourceSnapshots.map((snapshot) => (
                          <tr key={snapshot.id}>
                            <td>{snapshot.snapshotDate}</td>
                            <td>{snapshot.rowCount}</td>
                            <td>{snapshot.mappedCount}</td>
                            <td>{snapshot.pendingCount}</td>
                            <td>{snapshot.adjustedCount}</td>
                            <td>{snapshot.totalBags}</td>
                            <td>{snapshot.totalQtyQtl} QTL</td>
                            <td>{snapshot.savedBy || "-"}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="panel">
                <div className="panelHeader">
                  <div>
                    <h3>Government Lot Mapping Import</h3>
                    <p className="mastersIntro">
                      Upload the Excel received from the government department. Its Lot No. is treated as Govt Lot No.;
                      the app first tries to match that Govt Lot No. with the pulled final system lots, then verifies
                      Reg Code, warehouse, stack, bags and quantity. If a row still maps to a system lot, the
                      government file values are treated as final for Processing Master.
                    </p>
                  </div>
                  <div className="panelHeaderActions">
                    <label className="secondaryButton processingUploadButton">
                      Select Govt Mapping Excel
                      <input accept=".xlsx,.xls,.csv" type="file" onChange={handleGovtMappingFileUpload} />
                    </label>
                    <button
                      className="primaryButton"
                      disabled={isSavingGovtMapping || govtMappingRows.length === 0}
                      type="button"
                      onClick={() => void saveGovtLotMappings()}
                    >
                      {isSavingGovtMapping ? "Saving..." : "Save Govt Mapping"}
                    </button>
                  </div>
                </div>
                <div className="formGrid">
                  <label>
                    <span>Selected Mapping File</span>
                    <input readOnly value={govtMappingFileName || "No file selected"} />
                  </label>
                  <label>
                    <span>Rows Read</span>
                    <input readOnly value={String(govtAutoMatchRows.length)} />
                  </label>
                  <label>
                    <span>Mapping Rule</span>
                    <input readOnly value={`${govtMappingRows.length} auto-matched | Govt Lot -> System Lot`} />
                  </label>
                </div>
                {govtMappingMessage ? <p className="successText">{govtMappingMessage}</p> : null}
                {govtMappingProblems.length > 0 ? (
                  <div className="processingProblemBox">
                    <strong>Problems found</strong>
                    <ul>
                      {govtMappingProblems.slice(0, 12).map((problem) => (
                        <li key={problem}>{problem}</li>
                      ))}
                    </ul>
                    {govtMappingProblems.length > 12 ? <p>And {govtMappingProblems.length - 12} more.</p> : null}
                  </div>
                ) : null}
                <div className="tableWrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Row</th>
                        <th>Status</th>
                        <th>System Lot No.</th>
                        <th>Govt Lot No.</th>
                        <th>Reg Code</th>
                        <th>Farmer</th>
                        <th>Warehouse</th>
                        <th>Stack</th>
                        <th>Bags</th>
                        <th>Qty</th>
                        <th>Moisture %</th>
                        <th>Remarks</th>
                      </tr>
                    </thead>
                    <tbody>
                      {govtAutoMatchRows.length === 0 ? (
                        <tr>
                          <td colSpan={12}>Upload government Excel to preview auto-mapping results.</td>
                        </tr>
                      ) : (
                        govtAutoMatchRows.slice(0, 60).map((row) => (
                          <tr key={`${row.rowNo}-${row.systemLotNo}-${row.govtLotNo}`}>
                            <td>{row.rowNo}</td>
                            <td>
                              <span className={`statusPill ${row.matchStatus === "MATCHED" ? "paid" : "draft"}`}>
                                {formatMatchStatusLabel(row.matchStatus)}
                              </span>
                            </td>
                            <td>{row.matchedSystemLotNo || row.systemLotNo || "-"}</td>
                            <td>{row.govtLotNo}</td>
                            <td>{row.regCode || "-"}</td>
                            <td>{row.farmerName || "-"}</td>
                            <td>{row.warehouseName || "-"}</td>
                            <td>{row.stackNumber || "-"}</td>
                            <td>{row.bags || "-"}</td>
                            <td>{row.netQtyQtl ? `${row.netQtyQtl} QTL` : "-"}</td>
                            <td>{row.moisturePercent || "-"}</td>
                            <td>{row.problem || row.remarks || "Ready"}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="panel legacyImportPanel">
                <div className="panelHeader">
                  <div>
                    <h3>Old Direct Lot Sheet Import</h3>
                    <p className="mastersIntro">
                      This older import is hidden because processing now uses final adjusted platform lots first.
                      Open it only if you want to save an external lot sheet separately.
                    </p>
                  </div>
                  <div className="panelHeaderActions">
                    <button
                      className="secondaryButton"
                      type="button"
                      onClick={() => setShowLegacyLotImport((current) => !current)}
                    >
                      {showLegacyLotImport ? "Hide Old Import" : "Show Old Import"}
                    </button>
                    {showLegacyLotImport ? (
                      <>
                    <label className="secondaryButton processingUploadButton">
                      Select Excel
                      <input accept=".xlsx,.xls,.csv" type="file" onChange={handleLotFileUpload} />
                    </label>
                    <button
                      className="primaryButton"
                      disabled={isSavingImport || importSummary.errorRows > 0 || importSummary.readyRows === 0}
                      type="button"
                      onClick={() => void saveProcessingImport()}
                    >
                      {isSavingImport ? "Saving..." : "Save Import"}
                    </button>
                      </>
                    ) : null}
                  </div>
                </div>

                {showLegacyLotImport ? (
                  <>
                    <div className="processingRuleStrip">
                      <strong>Validation rule:</strong>
                      <span>Multiple lot rows are allowed under the same Reg Code.</span>
                      <span>Total imported quantity per Reg Code must be less than or equal to expected yield.</span>
                    </div>

                    <div className="formGrid">
                      <label>
                        <span>Selected File</span>
                        <input readOnly value={selectedFileName || "No file selected"} />
                      </label>
                      <label>
                        <span>Unique Key</span>
                        <input readOnly value="Reg Code grouping" />
                      </label>
                      <label>
                        <span>Lot Number Source</span>
                        <input readOnly value="Uploaded Excel Sheet" />
                      </label>
                    </div>

                    {importError && <p className="loginError">{importError}</p>}
                    {importMessage && <p className="successText">{importMessage}</p>}
                    {registrationLoadError && <p className="loginError">{registrationLoadError}</p>}
                  </>
                ) : null}
              </section>

              {showLegacyLotImport ? (
              <>
              <section className="panel">
                <div className="panelHeader">
                  <div>
                    <h3>Registration Wise Validation</h3>
                    <p className="mastersIntro">
                      This is the decision table. If any Reg Code exceeds expected yield or is missing from master,
                      import remains blocked.
                    </p>
                  </div>
                </div>
                <div className="tableWrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Status</th>
                        <th>Reg Code</th>
                        <th>Farmer</th>
                        <th>Lots</th>
                        <th>Total Lot Qty</th>
                        <th>Expected Yield</th>
                        <th>Balance</th>
                      </tr>
                    </thead>
                    <tbody>
                      {registrationSummaryRows.length === 0 ? (
                        <tr>
                          <td colSpan={7}>Upload an Excel sheet to see registration-wise validation.</td>
                        </tr>
                      ) : (
                        registrationSummaryRows.map((row) => (
                          <tr key={row.regCode}>
                            <td>
                              <span className={`statusPill ${row.status === "READY" ? "paid" : "draft"}`}>
                                {row.status}
                              </span>
                            </td>
                            <td>{row.regCode}</td>
                            <td>{row.farmerName || "-"}</td>
                            <td>{row.lotCount}</td>
                            <td>{row.totalQtyQtl} QTL</td>
                            <td>{row.expectedYieldQtl ? `${row.expectedYieldQtl} QTL` : "-"}</td>
                            <td className={row.balanceQtl < 0 ? "dangerText" : ""}>{row.balanceQtl} QTL</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="panel">
                <div className="panelHeader">
                  <div>
                    <h3>Required Sheet Fields</h3>
                    <p className="mastersIntro">Column names can be slightly different; the system maps common names automatically.</p>
                  </div>
                </div>
                <div className="tableWrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Required Field</th>
                        <th>Meaning</th>
                      </tr>
                    </thead>
                    <tbody>
                      {requiredFieldRows.map(([field, meaning]) => (
                        <tr key={field}>
                          <td>{field}</td>
                          <td>{meaning}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
              </>
              ) : null}

              <section className="panel">
                <div className="panelHeader">
                  <div>
                    <h3>Import Preview</h3>
                    <p className="mastersIntro">Nothing is saved until rows are ready and Save Import is used.</p>
                  </div>
                </div>
                <div className="tableWrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Row</th>
                        <th>Status</th>
                        <th>Reg Code</th>
                        <th>Farmer</th>
                        <th>Lot Number</th>
                        <th>Expected Yield</th>
                        <th>Reg Total</th>
                        <th>Godown</th>
                        <th>Stack</th>
                        <th>Bags</th>
                        <th>Net Qty</th>
                        <th>Moisture</th>
                        <th>Remarks</th>
                      </tr>
                    </thead>
                    <tbody>
                      {importRows.length === 0 ? (
                        <tr>
                          <td colSpan={13}>Upload an Excel sheet to preview lot rows.</td>
                        </tr>
                      ) : (
                        importRows.map((row) => (
                          <tr key={`${row.rowNo}-${row.regCode}-${row.lotNumber}`}>
                            <td>{row.rowNo}</td>
                            <td>
                              <span className={`statusPill ${row.status === "READY" ? "paid" : "draft"}`}>
                                {row.status}
                              </span>
                            </td>
                            <td>{row.regCode}</td>
                            <td>{row.farmerName || "-"}</td>
                            <td>{row.lotNumber}</td>
                            <td>{row.expectedYieldQtl ? `${row.expectedYieldQtl} QTL` : "-"}</td>
                            <td>{row.regTotalQtyQtl ? `${row.regTotalQtyQtl} QTL` : "-"}</td>
                            <td>{row.godownName}</td>
                            <td>{row.stackNo}</td>
                            <td>{row.bags}</td>
                            <td>{row.netQtyQtl} QTL</td>
                            <td>{row.moisturePercent || "-"}%</td>
                            <td>{row.remarks}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="panel">
                <div className="panelHeader">
                  <div>
                    <h3>Saved Processing Imports</h3>
                    <p className="mastersIntro">
                      Saved Excel uploads are stored in MongoDB separately from the existing intake and finance data.
                    </p>
                  </div>
                </div>
                <div className="tableWrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>File</th>
                        <th>Rows</th>
                        <th>Reg Codes</th>
                        <th>Bags</th>
                        <th>Qty</th>
                        <th>Saved By</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {savedImports.length === 0 ? (
                        <tr>
                          <td colSpan={8}>No processing import has been saved yet.</td>
                        </tr>
                      ) : (
                        savedImports.map((batch) => (
                          <tr key={batch.id}>
                            <td>{batch.importDate}</td>
                            <td>{batch.fileName}</td>
                            <td>{batch.rowCount}</td>
                            <td>{batch.regCodeCount}</td>
                            <td>{batch.totalBags}</td>
                            <td>{batch.totalQtyQtl} QTL</td>
                            <td>{batch.importedBy || "-"}</td>
                            <td>
                              <span className="statusPill paid">{batch.status}</span>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}

          {activeView === "processingMaster" && (
            <div className="contentStack">
              {registrationLoadError || !authToken ? (
                <section className="panel processingLoginPanel">
                  <div className="panelHeader">
                    <div>
                      <h3>Connect Processing Master</h3>
                      <p className="mastersIntro">Login first to load mapped government lots.</p>
                    </div>
                  </div>
                  <div className="formGrid">
                    <label>
                      <span>User ID</span>
                      <input
                        value={processingLoginId}
                        onChange={(event) => setProcessingLoginId(event.target.value)}
                      />
                    </label>
                    <label>
                      <span>Password</span>
                      <input
                        type="password"
                        value={processingPassword}
                        onChange={(event) => setProcessingPassword(event.target.value)}
                      />
                    </label>
                    <label>
                      <span>Backend</span>
                      <input readOnly value={API_BASE || ACTIVE_SEASON.label} />
                    </label>
                  </div>
                  {registrationLoadError ? <p className="loginError">{registrationLoadError}</p> : null}
                  <div className="actionsFooter">
                    <button
                      className="primaryButton"
                      disabled={isProcessingLoginSubmitting}
                      type="button"
                      onClick={() => void handleProcessingLogin()}
                    >
                      {isProcessingLoginSubmitting ? "Connecting..." : "Login & Load Master"}
                    </button>
                  </div>
                </section>
              ) : null}

              <section className="metricsPanel dashboardMetricsPanel">
                <div className="metricBox">
                  <span>Mapped Lots</span>
                  <strong>{processingMasterSummary.totalLots}</strong>
                </div>
                <div className="metricBox">
                  <span>Total Bags</span>
                  <strong>{processingMasterSummary.totalBags}</strong>
                </div>
                <div className="metricBox">
                  <span>Total Qty</span>
                  <strong>{processingMasterSummary.totalQty} QTL</strong>
                </div>
                <div className="metricBox">
                  <span>Adjusted Source</span>
                  <strong>{processingMasterSummary.adjustedLots}</strong>
                </div>
                <div className="metricBox">
                  <span>Warehouses</span>
                  <strong>{processingMasterSummary.warehouses}</strong>
                </div>
              </section>

              <section className="panel">
                <div className="panelHeader">
                  <div>
                    <h3>Processing Master</h3>
                    <p className="mastersIntro">
                      This master shows only mapped lots. It is the base list for future processing entries,
                      department reports, and traceability.
                    </p>
                  </div>
                  <div className="panelHeaderActions">
                    <button
                      className="secondaryButton"
                      type="button"
                      onClick={() => {
                        if (!authToken) {
                          setRegistrationLoadError("Login first, then refresh processing master.");
                          return;
                        }
                        void loadProcessingMasterLots(authToken).catch((error) => {
                          setRegistrationLoadError(
                            error instanceof Error ? error.message : "Unable to refresh processing master."
                          );
                        });
                      }}
                    >
                      Refresh Master
                    </button>
                  </div>
                </div>

                <div className="formGrid">
                  <label>
                    <span>Search</span>
                    <input
                      placeholder="Govt lot, system lot, farmer, reg code..."
                      value={processingMasterSearch}
                      onChange={(event) => setProcessingMasterSearch(event.target.value)}
                    />
                  </label>
                  <label>
                    <span>Warehouse</span>
                    <select
                      value={processingMasterWarehouse}
                      onChange={(event) => setProcessingMasterWarehouse(event.target.value)}
                    >
                      <option value="">All Warehouses</option>
                      {Array.from(new Set(processingMasterRows.map((row) => row.warehouseName).filter(Boolean)))
                        .sort()
                        .map((warehouse) => (
                          <option key={warehouse} value={warehouse}>
                            {warehouse}
                          </option>
                        ))}
                    </select>
                  </label>
                  <label>
                    <span>Source</span>
                    <select
                      value={processingMasterSource}
                      onChange={(event) => setProcessingMasterSource(event.target.value)}
                    >
                      <option value="ALL">All Source</option>
                      <option value="ORIGINAL">Original</option>
                      <option value="ADJUSTED">Adjusted</option>
                    </select>
                  </label>
                </div>

                <div className="tableWrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Sr</th>
                        <th>Govt Lot No.</th>
                        <th>System Lot No.</th>
                        <th>Reg Code</th>
                        <th>Farmer</th>
                        <th>Warehouse</th>
                        <th>Stack</th>
                        <th>Bags</th>
                        <th>Net Qty</th>
                        <th>Moisture</th>
                        <th>Source</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {processingMasterFilteredRows.length === 0 ? (
                        <tr>
                          <td colSpan={12}>
                            No mapped lots found. First map govt lot numbers in Lot Import, then return here.
                          </td>
                        </tr>
                      ) : (
                        processingMasterFilteredRows.map((row, index) => (
                          <tr key={`${row.govtLotNo}-${row.systemLotNo}`}>
                            <td>{index + 1}</td>
                            <td>{row.govtLotNo}</td>
                            <td>{row.systemLotNo}</td>
                            <td>{row.regCode}</td>
                            <td>{row.farmerName}</td>
                            <td>{row.warehouseName}</td>
                            <td>{row.stackNumber}</td>
                            <td>{row.bags}</td>
                            <td>{row.netWeightQtl} QTL</td>
                            <td>{row.moisturePercent || "-"}%</td>
                            <td>{row.sourceType}</td>
                            <td>
                              <span className="statusPill paid">READY</span>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}

          {activeView === "govtPvFormats" && (
            <div className="contentStack">
              {registrationLoadError || !authToken ? (
                <section className="panel processingLoginPanel">
                  <div className="panelHeader">
                    <div>
                      <h3>Connect Govt PV Formats</h3>
                      <p className="mastersIntro">Login first to load mapped lots and generate department sheets.</p>
                    </div>
                  </div>
                  <div className="formGrid">
                    <label>
                      <span>User ID</span>
                      <input value={processingLoginId} onChange={(event) => setProcessingLoginId(event.target.value)} />
                    </label>
                    <label>
                      <span>Password</span>
                      <input
                        type="password"
                        value={processingPassword}
                        onChange={(event) => setProcessingPassword(event.target.value)}
                      />
                    </label>
                    <label>
                      <span>Backend</span>
                      <input readOnly value={API_BASE || ACTIVE_SEASON.label} />
                    </label>
                  </div>
                  {registrationLoadError ? <p className="loginError">{registrationLoadError}</p> : null}
                  <div className="actionsFooter">
                    <button
                      className="primaryButton"
                      disabled={isProcessingLoginSubmitting}
                      type="button"
                      onClick={() => void handleProcessingLogin()}
                    >
                      {isProcessingLoginSubmitting ? "Connecting..." : "Login & Open Formats"}
                    </button>
                  </div>
                </section>
              ) : null}

              <section className="metricsPanel dashboardMetricsPanel">
                <div className="metricBox">
                  <span>Mapped Lots</span>
                  <strong>{processingMasterRows.length}</strong>
                </div>
                <div className="metricBox">
                  <span>Godowns Ready</span>
                  <strong>{govtPvGodownOptions.length}</strong>
                </div>
                <div className="metricBox">
                  <span>Sheets in Pack</span>
                  <strong>3</strong>
                </div>
                <div className="metricBox">
                  <span>Season</span>
                  <strong>{ACTIVE_SEASON.label}</strong>
                </div>
                <div className="metricBox">
                  <span>Area Rule</span>
                  <strong>Certified Area</strong>
                </div>
              </section>

              <section className="panel">
                <div className="panelHeader">
                  <div>
                    <h3>Govt PV Format Builder</h3>
                    <p className="mastersIntro">
                      This module uses final mapped processing lots, platform registrations, and platform intake data
                      to prepare the 3 department sheets for one selected godown.
                    </p>
                  </div>
                  <div className="panelHeaderActions">
                    <button
                      className="secondaryButton"
                      type="button"
                      disabled={isGovtPvLoading}
                      onClick={() => void previewGovtPvFormats()}
                    >
                      {isGovtPvLoading ? "Building..." : "Preview Sheets"}
                    </button>
                    <button
                      className="primaryButton"
                      type="button"
                      disabled={isGovtPvDownloading}
                      onClick={() => void downloadGovtPvFormats()}
                    >
                      {isGovtPvDownloading ? "Preparing..." : "Download Excel Pack"}
                    </button>
                  </div>
                </div>
                <div className="formGrid">
                  <label>
                    <span>Godown</span>
                    <select value={govtPvGodownName} onChange={(event) => setGovtPvGodownName(event.target.value)}>
                      {govtPvGodownOptions.map((godown) => (
                        <option key={godown} value={godown}>
                          {godown}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span>Report Date</span>
                    <input
                      type="date"
                      value={govtPvReportDate}
                      onChange={(event) => setGovtPvReportDate(event.target.value)}
                    />
                  </label>
                  <label>
                    <span>Header Rule</span>
                    <input readOnly value="Agency, registration no., season, unit and godown address auto-filled" />
                  </label>
                </div>
                {govtPvError ? <p className="loginError">{govtPvError}</p> : null}
                {govtPvPreview ? (
                  <div className="infoCard">
                    <h3>{govtPvPreview.header.agencyName}</h3>
                    <p>
                      {govtPvPreview.header.unitName} | {govtPvPreview.header.godownName} |{" "}
                      {govtPvPreview.header.godownAddress}
                    </p>
                    <p>
                      Season: {govtPvPreview.header.season} | Report Date: {govtPvPreview.header.reportDate} |
                      Registration No.: {govtPvPreview.header.registrationNo}
                    </p>
                  </div>
                ) : null}
              </section>

              {govtPvPreview?.sheets.map((sheet) => (
                <section className="panel" key={sheet.title}>
                  <div className="panelHeader">
                    <div>
                      <h3>{sheet.title}</h3>
                      <p className="mastersIntro">
                        Preview from processing module. First 25 rows are shown here; full sheet comes in the Excel
                        download.
                      </p>
                    </div>
                  </div>
                  <div className="tableWrap">
                    <table>
                      <thead>
                        <tr>
                          {sheet.columns.map((column) => (
                            <th key={column}>{column}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {sheet.rows.length === 0 ? (
                          <tr>
                            <td colSpan={sheet.columns.length || 1}>No rows found for this godown.</td>
                          </tr>
                        ) : (
                          sheet.rows.slice(0, 25).map((row, index) => (
                            <tr key={`${sheet.title}-${index}`}>
                              {sheet.columns.map((column) => (
                                <td key={`${sheet.title}-${index}-${column}`}>{String(row[column] ?? "") || "-"}</td>
                              ))}
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                  <div className="processingRuleStrip">
                    {Object.entries(sheet.totals).map(([label, value]) => (
                      <span key={`${sheet.title}-${label}`}>
                        <strong>{label}:</strong> {String(value)}
                      </span>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          )}

          {activeView !== "lotImport" && activeView !== "processingMaster" && activeView !== "govtPvFormats" && (
            <section className="panel">
              <div className="panelHeader">
                <div>
                  <h3>{navItems.find((item) => item.key === activeView)?.label}</h3>
                  <p className="mastersIntro">
                    This section is intentionally separated from the main intake platform. We will connect it after
                    the lot import flow is approved.
                  </p>
                </div>
              </div>
              <div className="infoCard">
                <h3>Planned Flow</h3>
                <ul>
                  <li>Use imported lot sheet as source.</li>
                  <li>Allow multiple lots under one Reg Code.</li>
                  <li>Validate total lot quantity against expected yield before saving.</li>
                  <li>Generate department formats from approved imported lots.</li>
                  <li>Maintain import history and audit trail.</li>
                </ul>
              </div>
            </section>
          )}
        </section>
      </div>
    </main>
  );
}
