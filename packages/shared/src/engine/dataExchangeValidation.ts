/**
 * Data Exchange Center — deterministic validation, reference resolution and
 * row classification.
 *
 * This is the one place row state is decided for every template. It never
 * calls an LLM: every rule here is a plain, reproducible function of the
 * column definition and the cell text, so the same file always classifies
 * the same way. An AI may explain a validation error to a user elsewhere in
 * the product; it never produces the error itself.
 *
 * Deliberately generic over `Record<string, string>` rows keyed by column
 * `key` — this file knows nothing about `materials`, `formulations` or any
 * other persisted collection shape. The desktop-side commit layer
 * (`apps/desktop/src/lib/dataExchangeCommit.ts`) is what turns a
 * `valid_create`/`valid_update` row into an actual write, using its own
 * per-template field mapping. That separation is what keeps this file a
 * single shared pipeline instead of 24 bespoke ones.
 */
import { parseCsv, desanitizeCell } from "./importer";
import { parseHumanDecimal } from "./decimal";
import { normalizeCasIdentifier, normalizeEcIdentifier } from "../schemas/chemicalIdentifiers";
import type { ApprovalRole } from "../schemas/status";
import type { DataExchangeRowState } from "../schemas/dataExchange";
import { getDataExchangeTemplate, type DataExchangeColumnDefinition, type DataExchangeTemplateDefinition } from "./dataExchangeRegistry";

export const DATA_EXCHANGE_MAX_ROWS = 20_000;
export const DATA_EXCHANGE_MAX_FILE_BYTES = 25 * 1024 * 1024;

export interface DataExchangeRowResult {
  rowNumber: number;
  naturalKey: string;
  state: DataExchangeRowState;
  messages: string[];
  /** Values coerced to their column data type, keyed by column key. Decimal/
   *  currency/percentage/integer values are normalized decimal strings so a
   *  commit handler never re-parses human-formatted text. */
  record: Record<string, string>;
  /** Connector-provided source record identity, when this row came from a connector bridge. */
  sourceRecordId?: string;
}

export interface DataExchangePreview {
  templateCode: string;
  templateSchemaVersion: string;
  totalRows: number;
  validRows: number;
  invalidRows: number;
  newRecords: number;
  updates: number;
  unchanged: number;
  duplicates: number;
  warnings: number;
  referenceErrors: number;
  requiresReview: number;
  headers: string[];
  unmappedHeaders: string[];
  missingRequiredHeaders: string[];
  rows: DataExchangeRowResult[];
  /** Set when the whole job could not proceed (authorization, empty file,
   *  duplicate/oversized headers, oversized row count) — every row is
   *  reported `unsupported`/`authorization_required` and nothing may be
   *  committed. */
  fatalError?: string;
  /** True only when `fatalError` is an authorization refusal. Callers must
   *  never persist an import-job record (or any other audit trace) for this
   *  case — an unauthorized attempt leaves no trace, by design. Any other
   *  `fatalError` (empty file, bad headers, oversized upload) is a normal,
   *  recordable `validation_failed` outcome. */
  authorizationDenied?: boolean;
}

export interface DataExchangeValidationOptions {
  /** Natural keys already present in the target collection, so a row can be
   *  classified create vs. update. */
  existingNaturalKeys?: ReadonlySet<string>;
  /** Natural keys whose existing record must not be edited in place (a
   *  saved formula version, a frozen dossier requirement, ...). An update
   *  to one of these is reported `invalid`, never silently applied. */
  immutableNaturalKeys?: ReadonlySet<string>;
  /**
   * FVL-04 hardening (Session 8, Part 1) — given a referenced template's
   * code, the EXACT target field a `code_reference` column points at, and
   * the key value to look up, report whether it resolves. Absent entirely,
   * reference columns are only checked for non-emptiness.
   *
   * The prior two-argument signature `(referenceTemplate, key)` checked
   * the referenced template's own composite NATURAL KEY string
   * (`"SKU-001::BOTTLE-01"`), never the single field a `referenceField`
   * column actually points at (`"SKU-001"`) — a real false-negative bug
   * for every reference into a template with a composite natural key
   * (`packaging_bom`, `label_content`, `doe_factors_responses`, ...). This
   * three-argument contract is field-aware: `referenceField` is always the
   * column's own configured `referenceField` (or, absent that, the
   * target's single natural-key field when unambiguous — see
   * `resolveColumnReferenceField()` below).
   */
  resolveReference?: (referenceTemplate: string, referenceField: string, key: string) => boolean;
  /** Resolved target row when cross-field validation needs canonical fields
   *  such as the linked test's declared unit. */
  resolveReferenceRecord?: (referenceTemplate: string, referenceField: string, key: string) => Record<string, string> | undefined;
  /** Exact formula_code/version crosswalk for instrument results. */
  resolveFormulaVersion?: (formulaCode: string, versionNumber: string) => boolean;
  /** Deep-compares a proposed row's mapped record against the existing
   *  one for the same natural key, to tell `unchanged` apart from
   *  `valid_update`. Optional — without it, every match against
   *  `existingNaturalKeys` is reported as an update. */
  isUnchanged?: (naturalKey: string, record: Record<string, string>) => boolean;
  /** The acting human's role. If the template does not authorize it, the
   *  whole job is refused before a single row is parsed. */
  actorRole?: ApprovalRole;
  fileSizeBytes?: number;
}

/**
 * FVL-04 hardening (Session 8, Part 1.2/Part 4) — determines the EXACT
 * target field a `code_reference` column resolves against. Preferred:
 * the column's own explicit `referenceField` (every real registry column
 * with a `referenceTemplate` today has one — see
 * `dataExchangeRegistry.consistency.test.ts` for the invariant that keeps
 * it that way). Fallback, only when `referenceField` is genuinely absent:
 * the target template's own natural key, but ONLY when that natural key
 * is a single field — an unambiguous case. A composite target natural key
 * with no explicit `referenceField` is a registry MISCONFIGURATION, never
 * silently guessed at (e.g. never "use the first natural-key field") —
 * reported as a structured configuration error instead.
 */
export function resolveColumnReferenceField(column: DataExchangeColumnDefinition): { field: string } | { configError: string } {
  if (column.referenceField) return { field: column.referenceField };
  const target = getDataExchangeTemplate(column.referenceTemplate!);
  if (!target) return { configError: `references unknown template "${column.referenceTemplate}".` };
  if (target.naturalKey.length === 1) return { field: target.naturalKey[0] };
  return {
    configError: `references "${column.referenceTemplate}", whose natural key is composite (${target.naturalKey.join("+")}) — an explicit referenceField is required on this column and none is configured.`,
  };
}

const BOOLEAN_TRUE = /^(y|yes|true|1|evet|ja|oui)$/i;
const BOOLEAN_FALSE = /^(n|no|false|0|hayir|hayır|nein|non)$/i;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?$/;
const SHA256 = /^[a-f0-9]{64}$/i;
const URL_LIKE = /^https?:\/\/\S+$/i;

const norm = (s: string) => s.trim().toLowerCase().replace(/[\s_\-.]+/g, "");

function splitMultiValue(cell: string): string[] {
  return cell
    .split(/[;,|]/)
    .map((v) => v.trim())
    .filter(Boolean);
}

/**
 * Validate one cell against its column definition. Returns the normalized
 * value to store, or an error message. Never throws — a malformed cell is
 * data to report, not a program error.
 */
function validateCell(column: DataExchangeColumnDefinition, raw: string): { value: string } | { error: string } {
  const result = validateCellType(column, raw);
  // ECO-01.010: CAS/EC columns verify each identifier's check digit.
  if ("value" in result && (column.format === "cas" || column.format === "ec")) {
    const check = column.format === "cas" ? normalizeCasIdentifier : normalizeEcIdentifier;
    const bad = splitMultiValue(result.value).filter((v) => !check(v).ok);
    if (bad.length) return { error: `${bad.map((v) => `"${v}"`).join(", ")} is not a valid ${column.format.toUpperCase()} number (format or check digit). Leave the cell blank if it is unknown.` };
  }
  return result;
}

function validateCellType(column: DataExchangeColumnDefinition, raw: string): { value: string } | { error: string } {
  const cell = raw.trim();
  switch (column.dataType) {
    case "string":
    case "file_name":
      return { value: cell };
    case "url":
      if (!URL_LIKE.test(cell)) return { error: `"${cell}" is not a valid http(s) URL.` };
      return { value: cell };
    case "sha256":
      if (!SHA256.test(cell)) return { error: `"${cell}" is not a 64-character SHA-256 hex hash.` };
      return { value: cell.toLowerCase() };
    case "json":
      try {
        JSON.parse(cell);
        return { value: cell };
      } catch {
        return { error: `"${cell}" is not valid JSON.` };
      }
    case "integer": {
      if (!/^-?\d+$/.test(cell)) return { error: `"${cell}" is not a whole number.` };
      const n = Number.parseInt(cell, 10);
      if (column.minimum !== undefined && n < column.minimum) return { error: `${n} is below the minimum of ${column.minimum}.` };
      if (column.maximum !== undefined && n > column.maximum) return { error: `${n} is above the maximum of ${column.maximum}.` };
      return { value: String(n) };
    }
    case "decimal":
    case "currency":
    case "percentage": {
      const d = parseHumanDecimal(cell);
      if (!d) return { error: `"${cell}" is not a number.` };
      const n = d.toNumber();
      if (column.minimum !== undefined && n < column.minimum) return { error: `${n} is below the minimum of ${column.minimum}.` };
      if (column.maximum !== undefined && n > column.maximum) return { error: `${n} is above the maximum of ${column.maximum}.` };
      if (column.dataType === "percentage" && (n < 0 || n > 100)) return { error: `"${cell}" is not a valid percentage (0-100).` };
      return { value: d.toString() };
    }
    case "boolean":
      if (BOOLEAN_TRUE.test(cell)) return { value: "true" };
      if (BOOLEAN_FALSE.test(cell)) return { value: "false" };
      return { error: `"${cell}" is not a recognized yes/no value.` };
    case "date":
      if (!ISO_DATE.test(cell) || Number.isNaN(Date.parse(cell))) return { error: `"${cell}" is not an ISO date (YYYY-MM-DD).` };
      return { value: cell };
    case "datetime":
      if (!ISO_DATETIME.test(cell) || Number.isNaN(Date.parse(cell))) return { error: `"${cell}" is not an ISO datetime.` };
      return { value: cell };
    case "enum": {
      const values = column.enumValues ?? [];
      const match = values.find((v) => v.toLowerCase() === cell.toLowerCase());
      if (!match) return { error: `"${cell}" is not one of: ${values.join(", ")}.` };
      return { value: match };
    }
    case "multi_value":
      return { value: splitMultiValue(cell).join(";") };
    case "code_reference":
      return { value: cell };
    default:
      return { value: cell };
  }
}

/** Exported for `dataExchangeExisting.ts` (desktop) to index a live
 *  canonical record by the SAME natural-key convention preview
 *  classification itself uses — never a second natural-key join. */
export function naturalKeyOf(template: DataExchangeTemplateDefinition, record: Record<string, string>): string {
  return template.naturalKey.map((k) => record[k] ?? "").join("::");
}

/**
 * Parse, validate, resolve references and classify every row of an already
 * split spreadsheet (`string[][]`, from `parseCsv` or a `.xlsx` reader —
 * both feed this identically). Never writes anything; that is the whole
 * point of a preview.
 */
export function previewDataExchangeImport(
  template: DataExchangeTemplateDefinition,
  rawRows: string[][],
  opts: DataExchangeValidationOptions = {},
): DataExchangePreview {
  const empty = (): DataExchangePreview => ({
    templateCode: template.templateCode,
    templateSchemaVersion: template.schemaVersion,
    totalRows: 0,
    validRows: 0,
    invalidRows: 0,
    newRecords: 0,
    updates: 0,
    unchanged: 0,
    duplicates: 0,
    warnings: 0,
    referenceErrors: 0,
    requiresReview: 0,
    headers: [],
    unmappedHeaders: [],
    missingRequiredHeaders: [],
    rows: [],
  });

  if (!template.enabled) {
    return { ...empty(), fatalError: template.disabledReason ?? `Template "${template.templateCode}" is disabled.` };
  }
  if (opts.actorRole && !template.authorization.includes(opts.actorRole)) {
    return { ...empty(), fatalError: `Role "${opts.actorRole}" is not authorized to import "${template.title}".`, authorizationDenied: true };
  }
  if (opts.fileSizeBytes !== undefined && opts.fileSizeBytes > DATA_EXCHANGE_MAX_FILE_BYTES) {
    return { ...empty(), fatalError: `File is larger than the ${Math.round(DATA_EXCHANGE_MAX_FILE_BYTES / (1024 * 1024))} MB limit.` };
  }
  if (rawRows.length === 0) {
    return { ...empty(), fatalError: "The file is empty." };
  }
  if (rawRows.length - 1 > DATA_EXCHANGE_MAX_ROWS) {
    return { ...empty(), fatalError: `The file has ${rawRows.length - 1} data rows, more than the ${DATA_EXCHANGE_MAX_ROWS} limit.` };
  }

  const headers = rawRows[0].map((h) => desanitizeCell(h).trim());
  const normalizedHeaders = headers.map(norm);
  const dupHeader = normalizedHeaders.find((h, i) => h && normalizedHeaders.indexOf(h) !== i);
  if (dupHeader) {
    return { ...empty(), headers, fatalError: `Column "${headers[normalizedHeaders.indexOf(dupHeader)]}" appears more than once in the header row.` };
  }

  const indexByColumnKey = new Map<string, number>();
  const unmappedHeaders: string[] = [];
  headers.forEach((h, i) => {
    const c = template.columns.find((col) => norm(col.key) === norm(h) || norm(col.header) === norm(h));
    if (c) indexByColumnKey.set(c.key, i);
    else if (h) unmappedHeaders.push(h);
  });

  const missingRequiredHeaders = template.columns
    .filter((c) => c.required && !indexByColumnKey.has(c.key))
    .map((c) => c.key);
  if (missingRequiredHeaders.length > 0) {
    return {
      ...empty(),
      headers,
      unmappedHeaders,
      missingRequiredHeaders,
      fatalError: `Required column(s) missing: ${missingRequiredHeaders.join(", ")}.`,
    };
  }

  const seenInFile = new Set<string>();
  const rows: DataExchangeRowResult[] = [];

  for (let r = 1; r < rawRows.length; r++) {
    const rowNumber = r + 1; // 1-based, header counted as row 1
    const record: Record<string, string> = {};
    const messages: string[] = [];
    let hasError = false;
    let hasReferenceError = false;
    let hasWarning = false;

    for (const column of template.columns) {
      const idx = indexByColumnKey.get(column.key);
      const rawCell = idx !== undefined ? desanitizeCell(rawRows[r][idx] ?? "").trim() : "";
      if (rawCell === "") {
        const waiver = column.optionalWhenTrue ? indexByColumnKey.get(column.optionalWhenTrue) : undefined;
        const waived = waiver !== undefined && /^(true|yes|1|y)$/i.test(desanitizeCell(rawRows[r][waiver] ?? "").trim());
        if (column.required && !waived) {
          messages.push(`"${column.key}" is required and is empty.`);
          hasError = true;
        } else if (column.defaultValue !== undefined) {
          record[column.key] = column.defaultValue;
        }
        continue;
      }
      const result = validateCell(column, rawCell);
      if ("error" in result) {
        messages.push(`"${column.key}": ${result.error}`);
        hasError = true;
        continue;
      }
      record[column.key] = result.value;

      if (column.dataType === "code_reference" && column.referenceTemplate && opts.resolveReference) {
        // FVL-04 hardening (Session 8, Part 2) — the previous blanket
        // `column.referenceTemplate === template.templateCode ? true : ...`
        // exempted EVERY self-reference (e.g. `artwork_register.supersedes_artwork_code`
        // pointing back at `artwork_register` itself) from validation
        // entirely, regardless of whether the target actually existed. A
        // self-reference is still a reference — it goes through the exact
        // same field-aware resolution as any other. Same-file forward
        // references (a row referencing another row in the SAME import
        // batch that hasn't been committed yet) are deliberately NOT
        // supported here — a reference must already exist in canonical
        // storage at preview time; building a same-file dependency graph
        // is out of this task's scope.
        const fieldResolution = resolveColumnReferenceField(column);
        if ("configError" in fieldResolution) {
          messages.push(`"${column.key}" ${fieldResolution.configError}`);
          hasError = true;
        } else {
          const referenced = opts.resolveReference(column.referenceTemplate, fieldResolution.field, result.value);
          // A LIMS result may carry a new trial that is not yet in FormuLab.
          // The existing commit handler can create it safely only from an
          // exact, already-saved formula version; allow that explicit case.
          const exactTrialCanBeCreated = template.templateCode === "lab_results"
            && column.referenceTemplate === "laboratory_trials"
            && !!record.project_code
            && !!record.formula_version
            && !!opts.resolveFormulaVersion?.(record.project_code, record.formula_version);
          if (!referenced && !exactTrialCanBeCreated) {
            const msg = `"${column.key}" references "${result.value}", which does not exist in ${column.referenceTemplate}.`;
            if (column.required) {
              messages.push(msg);
              hasReferenceError = true;
            } else {
              // An optional reference that does not resolve yet is a soft
              // warning, not a blocker — the row can still be committed and
              // the reference filled in later.
              messages.push(`${msg} (optional — the row can still be imported.)`);
              hasWarning = true;
            }
          }
        }
      }
    }

    // FVL-06 measured-response contracts span related columns and cannot be
    // validated one cell at a time. Keep these checks in the shared preview
    // pipeline so malformed rows never reach the canonical commit handler.
    const addRowError = (message: string) => {
      messages.push(message);
      hasError = true;
    };
    if (template.templateCode === "test_definitions") {
      if (!!record.metric_code !== !!record.metric_family) {
        addRowError('"metric_code" and "metric_family" must be supplied together.');
      }
    }
    if (template.templateCode === "lab_results") {
      const normalizationFields = ["normalized_performance_value", "normalization_rule_id", "normalization_rule_version", "normalization_inputs"];
      const suppliedNormalizationFields = normalizationFields.filter((key) => record[key] !== undefined);
      if (suppliedNormalizationFields.length > 0 && suppliedNormalizationFields.length !== normalizationFields.length) {
        addRowError(`Normalized performance requires all fields: ${normalizationFields.join(", ")}.`);
      }
      if (record.normalized_performance_value !== undefined && record.numeric_value === undefined) {
        addRowError('"normalized_performance_value" requires the raw "numeric_value" to remain present.');
      }
      if (record.normalization_inputs !== undefined) {
        try {
          const inputs: unknown = JSON.parse(record.normalization_inputs);
          if (!inputs || typeof inputs !== "object" || Array.isArray(inputs) || Object.keys(inputs).length === 0 || Object.values(inputs).some((value) => typeof value !== "string" || !value.trim())) {
            addRowError('"normalization_inputs" must be a non-empty JSON object whose values are non-empty strings.');
          }
        } catch {
          // validateCell already reports invalid JSON; this guards values
          // that were inserted by a non-CSV caller as well.
          addRowError('"normalization_inputs" must be valid JSON.');
        }
      }
      if ((record.project_code === undefined) !== (record.formula_version === undefined)) {
        addRowError('"project_code" and "formula_version" must be supplied together for exact formula linkage.');
      } else if (record.project_code && record.formula_version && opts.resolveFormulaVersion && !opts.resolveFormulaVersion(record.project_code, record.formula_version)) {
        addRowError(`Formula version "${record.project_code}" version "${record.formula_version}" does not resolve to a saved canonical version.`);
      }
      const testDefinition = opts.resolveReferenceRecord?.("test_definitions", "test_code", record.test_code ?? "");
      if (testDefinition && record.numeric_value !== undefined) {
        const declaredUnit = testDefinition.unit;
        const isDimensionless = testDefinition.metric_dimensionless === "true";
        if (isDimensionless && record.unit !== undefined) {
          addRowError('"unit" must be blank when the TestDefinition explicitly marks this metric dimensionless.');
        } else if (declaredUnit && record.unit !== undefined && declaredUnit !== record.unit) {
          addRowError(`"unit" "${record.unit}" does not match TestDefinition unit "${declaredUnit}".`);
        } else if (!declaredUnit && !isDimensionless && record.unit !== undefined) {
          addRowError('Unit compatibility cannot be verified because the linked TestDefinition has no declared unit.');
        } else if (!declaredUnit && !isDimensionless && record.unit === undefined) {
          addRowError('A numeric measurement requires a declared unit or an explicitly dimensionless TestDefinition.');
        }
      }
    }

    const naturalKey = naturalKeyOf(template, record);
    if (!naturalKey.replace(/:/g, "")) {
      messages.push("Natural key is empty — this row cannot be matched safely.");
      hasError = true;
    } else if (seenInFile.has(naturalKey)) {
      rows.push({ rowNumber, naturalKey, state: "duplicate", messages: [...messages, `Natural key "${naturalKey}" appears more than once in this file.`], record });
      continue;
    }
    seenInFile.add(naturalKey);

    if (hasError) {
      rows.push({ rowNumber, naturalKey, state: "invalid", messages, record });
      continue;
    }
    if (hasReferenceError) {
      rows.push({ rowNumber, naturalKey, state: "reference_missing", messages, record });
      continue;
    }

    const exists = opts.existingNaturalKeys?.has(naturalKey) ?? false;
    if (exists && opts.immutableNaturalKeys?.has(naturalKey)) {
      rows.push({
        rowNumber,
        naturalKey,
        state: "invalid",
        messages: [...messages, `"${naturalKey}" already exists and is immutable under this template's update policy (${template.updatePolicy}).`],
        record,
      });
      continue;
    }
    if (exists && opts.isUnchanged?.(naturalKey, record)) {
      rows.push({ rowNumber, naturalKey, state: "unchanged", messages, record });
      continue;
    }
    if (hasWarning || messages.length > 0) {
      rows.push({ rowNumber, naturalKey, state: "warning", messages, record });
      continue;
    }
    rows.push({ rowNumber, naturalKey, state: exists ? "valid_update" : "valid_create", messages, record });
  }

  const count = (s: DataExchangeRowState) => rows.filter((r) => r.state === s).length;
  const validStates: DataExchangeRowState[] = ["valid_create", "valid_update", "unchanged", "warning"];

  return {
    templateCode: template.templateCode,
    templateSchemaVersion: template.schemaVersion,
    totalRows: rows.length,
    validRows: rows.filter((r) => validStates.includes(r.state)).length,
    invalidRows: count("invalid"),
    newRecords: count("valid_create"),
    updates: count("valid_update"),
    unchanged: count("unchanged"),
    duplicates: count("duplicate"),
    warnings: count("warning"),
    referenceErrors: count("reference_missing"),
    requiresReview: count("authorization_required"),
    headers,
    unmappedHeaders,
    missingRequiredHeaders: [],
    rows,
  };
}

/** Also accepts raw CSV text, for callers that have not already split it. */
export function previewDataExchangeImportCsv(
  template: DataExchangeTemplateDefinition,
  text: string,
  opts: DataExchangeValidationOptions = {},
): DataExchangePreview {
  return previewDataExchangeImport(template, parseCsv(text), opts);
}
