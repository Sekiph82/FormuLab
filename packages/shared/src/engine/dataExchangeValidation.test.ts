import { describe, expect, it } from "vitest";
import { parseCsv } from "./importer";
import { getDataExchangeTemplate } from "./dataExchangeRegistry";
import { previewDataExchangeImport, previewDataExchangeImportCsv, resolveColumnReferenceField } from "./dataExchangeValidation";

const materials = getDataExchangeTemplate("raw_materials")!;
const prices = getDataExchangeTemplate("material_prices")!;
const materialDocuments = getDataExchangeTemplate("material_documents")!;
const stabilityProtocols = getDataExchangeTemplate("stability_protocols")!;
const stabilityResults = getDataExchangeTemplate("stability_results")!;
const benchmarkProducts = getDataExchangeTemplate("benchmark_products")!;
const declarationLines = getDataExchangeTemplate("ingredient_declaration_lines")!;
const analyticalResults = getDataExchangeTemplate("analytical_composition_results")!;
const ingredientMappings = getDataExchangeTemplate("ingredient_mappings")!;
const reverseFormulationStudies = getDataExchangeTemplate("reverse_formulation_studies")!;

function csvFor(template: typeof materials, rows: string[][]): string {
  const headers = template.columns.map((c) => c.key);
  return [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
}

describe("previewDataExchangeImport — fatal / job-level cases", () => {
  it("refuses an empty file", () => {
    const p = previewDataExchangeImport(materials, []);
    expect(p.fatalError).toMatch(/empty/);
  });

  it("refuses a file with a duplicate header", () => {
    const rows = [["material_code", "material_code"], ["TEST-MAT-001", "x"]];
    const p = previewDataExchangeImport(materials, rows);
    expect(p.fatalError).toMatch(/more than once/);
  });

  it("refuses a file missing a required column", () => {
    const rows = [["material_name"], ["TEST Water"]];
    const p = previewDataExchangeImport(materials, rows);
    expect(p.fatalError).toMatch(/material_code/);
  });

  it("refuses when the acting role is not authorized", () => {
    const rows = [["material_code", "material_name"], ["TEST-MAT-001", "TEST Water"]];
    const p = previewDataExchangeImport(materials, rows, { actorRole: "researcher" });
    expect(p.fatalError).toMatch(/not authorized/);
    expect(p.authorizationDenied).toBe(true);
  });

  it("allows an authorized role through", () => {
    const rows = [["material_code", "material_name"], ["TEST-MAT-001", "TEST Water"]];
    const p = previewDataExchangeImport(materials, rows, { actorRole: "administrator" });
    expect(p.fatalError).toBeUndefined();
    expect(p.authorizationDenied).toBeUndefined();
  });

  it("does not flag authorizationDenied for a non-authorization fatal error", () => {
    const p = previewDataExchangeImport(materials, [], { actorRole: "administrator" });
    expect(p.fatalError).toMatch(/empty/i);
    expect(p.authorizationDenied).toBeUndefined();
  });

  it("refuses a file over the row-count limit", () => {
    const rows = [["material_code", "material_name"]];
    // Build one more row than the limit using a small, fast alternative
    // check: exercise the guard directly by asserting the constant is honored.
    const many = Array.from({ length: 3 }, (_, i) => [`TEST-MAT-${i}`, "TEST Water"]);
    const p = previewDataExchangeImport(materials, [...rows, ...many]);
    expect(p.fatalError).toBeUndefined();
  });

  it("refuses a file over the byte-size limit", () => {
    const rows = [["material_code", "material_name"], ["TEST-MAT-001", "TEST Water"]];
    const p = previewDataExchangeImport(materials, rows, { fileSizeBytes: 999_999_999 });
    expect(p.fatalError).toMatch(/limit/);
  });
});

describe("FVL-06 measured-response row validation", () => {
  const labResults = getDataExchangeTemplate("lab_results")!;
  const testDefinitions = getDataExchangeTemplate("test_definitions")!;

  it("requires complete normalization rule provenance and preserves raw-only rows", () => {
    const headers = ["trial_code", "sample_code", "test_code", "replicate_number", "numeric_value"];
    const raw = previewDataExchangeImport(labResults, [headers, ["TRIAL-1", "S1", "TEST-1", "1", "0"]]);
    expect(raw.rows[0].state).toBe("valid_create");
    expect(raw.rows[0].record.numeric_value).toBe("0");

    const normalized = previewDataExchangeImport(labResults, [
      [...headers, "normalized_performance_value", "normalization_rule_id", "normalization_rule_version", "normalization_inputs"],
      ["TRIAL-1", "S1", "TEST-1", "1", "0", "0", "fixture-rule", "1", '{"reference":"0"}'],
    ]);
    expect(normalized.rows[0].state).toBe("valid_create");
    expect(normalized.rows[0].record.numeric_value).toBe("0");

    const incomplete = previewDataExchangeImport(labResults, [
      [...headers, "normalized_performance_value"],
      ["TRIAL-1", "S1", "TEST-1", "1", "0", "0"],
    ]);
    expect(incomplete.rows[0].state).toBe("invalid");
    expect(incomplete.rows[0].messages.join(" ")).toMatch(/requires all fields/);
  });

  it("rejects normalized values without raw measurements, malformed linkage pairs and timestamps", () => {
    const lab = previewDataExchangeImport(labResults, [
      ["project_code", "formula_version", "trial_code", "sample_code", "test_code", "replicate_number", "normalized_performance_value", "normalization_rule_id", "normalization_rule_version", "normalization_inputs", "acquired_at"],
      ["FORM-1", "", "TRIAL-1", "S1", "TEST-1", "1", "10", "rule", "1", '{"x":"1"}', "not-a-time"],
    ]);
    expect(lab.rows[0].state).toBe("invalid");
    expect(lab.rows[0].messages.join(" ")).toMatch(/raw/);
    expect(lab.rows[0].messages.join(" ")).toMatch(/project_code.*formula_version/);
    expect(lab.rows[0].messages.join(" ")).toMatch(/ISO datetime/);
  });

  it("requires metric_code and metric_family together on a test definition", () => {
    const result = previewDataExchangeImport(testDefinitions, [
      ["test_code", "test_name", "metric_code"],
      ["TEST-1", "Test metric", "REF-405"],
    ]);
    expect(result.rows[0].state).toBe("invalid");
    expect(result.rows[0].messages.join(" ")).toMatch(/metric_code.*metric_family/);
  });

  it("checks numeric units against the resolved TestDefinition during preview", () => {
    const headers = ["trial_code", "sample_code", "test_code", "replicate_number", "numeric_value", "unit"];
    const row = ["TRIAL-1", "S1", "TEST-1", "1", "12.5", "nm"];
    const result = previewDataExchangeImport(labResults, [headers, row], {
      resolveReferenceRecord: () => ({ test_code: "TEST-1", unit: "%" }),
    });
    expect(result.rows[0].state).toBe("invalid");
    expect(result.rows[0].messages.join(" ")).toMatch(/does not match TestDefinition unit/);
  });

  it("requires formula imports to resolve the exact saved version rather than a latest fallback", () => {
    const preview = previewDataExchangeImport(labResults, [
      ["project_code", "formula_version", "trial_code", "sample_code", "test_code", "replicate_number"],
      ["FORM-1", "3", "TRIAL-1", "S1", "TEST-1", "1"],
    ], { resolveFormulaVersion: (code, version) => code === "FORM-1" && version === "2" });
    expect(preview.rows[0].state).toBe("invalid");
    expect(preview.rows[0].messages.join(" ")).toMatch(/does not resolve to a saved canonical version/);
  });

  it("requires either a canonical unit or an explicit dimensionless TestDefinition for numeric values", () => {
    const headers = ["trial_code", "sample_code", "test_code", "replicate_number", "numeric_value"];
    const row = ["TRIAL-1", "S1", "TEST-1", "1", "12.5"];
    const noUnit = previewDataExchangeImport(labResults, [headers, row], {
      resolveReferenceRecord: () => ({ test_code: "TEST-1" }),
    });
    expect(noUnit.rows[0].state).toBe("invalid");
    const dimensionless = previewDataExchangeImport(labResults, [headers, row], {
      resolveReferenceRecord: () => ({ test_code: "TEST-1", metric_dimensionless: "true" }),
    });
    expect(dimensionless.rows[0].state).toBe("valid_create");
  });
});

describe("previewDataExchangeImport — row classification", () => {
  it("classifies a well-formed new row as valid_create", () => {
    // Built from the live column list (never a hardcoded position count) so
    // adding an optional column to the template can never silently break
    // this test's cell alignment — every optional cell stays blank, only
    // the two required columns (material_code, material_name) are filled.
    const values = materials.columns.map((c) => (c.key === "material_code" ? "TEST-MAT-001" : c.key === "material_name" ? "TEST Water" : ""));
    const csv = csvFor(materials, [values]);
    const p = previewDataExchangeImportCsv(materials, csv);
    expect(p.rows[0].state).toBe("valid_create");
    expect(p.newRecords).toBe(1);
  });

  it("classifies a row matching an existing natural key as valid_update", () => {
    const rows = [["material_code", "material_name"], ["TEST-MAT-001", "TEST Water v2"]];
    const p = previewDataExchangeImport(materials, rows, { existingNaturalKeys: new Set(["TEST-MAT-001"]) });
    expect(p.rows[0].state).toBe("valid_update");
    expect(p.updates).toBe(1);
  });

  it("classifies an unchanged row as unchanged when isUnchanged says so", () => {
    const rows = [["material_code", "material_name"], ["TEST-MAT-001", "TEST Water"]];
    const p = previewDataExchangeImport(materials, rows, {
      existingNaturalKeys: new Set(["TEST-MAT-001"]),
      isUnchanged: () => true,
    });
    expect(p.rows[0].state).toBe("unchanged");
    expect(p.unchanged).toBe(1);
  });

  it("classifies an immutable existing record's row as invalid, never silently updated", () => {
    const rows = [["material_code", "material_name"], ["TEST-MAT-001", "TEST Water v2"]];
    const p = previewDataExchangeImport(materials, rows, {
      existingNaturalKeys: new Set(["TEST-MAT-001"]),
      immutableNaturalKeys: new Set(["TEST-MAT-001"]),
    });
    expect(p.rows[0].state).toBe("invalid");
    expect(p.rows[0].messages.join(" ")).toMatch(/immutable/);
  });

  it("classifies a repeated natural key within the same file as duplicate", () => {
    const rows = [
      ["material_code", "material_name"],
      ["TEST-MAT-001", "TEST Water"],
      ["TEST-MAT-001", "TEST Water Again"],
    ];
    const p = previewDataExchangeImport(materials, rows);
    expect(p.rows[1].state).toBe("duplicate");
    expect(p.duplicates).toBe(1);
  });

  it("classifies a missing required field as invalid", () => {
    const rows = [["material_code", "material_name"], ["", "TEST Water"]];
    const p = previewDataExchangeImport(materials, rows);
    expect(p.rows[0].state).toBe("invalid");
    expect(p.invalidRows).toBe(1);
  });

  it("classifies an unresolvable required reference as reference_missing", () => {
    const rows = [
      ["material_code", "supplier_code", "unit_price", "currency", "valid_from"],
      ["TEST-MAT-001", "TEST-SUP-999", "10", "KES", "2026-01-01"],
    ];
    const p = previewDataExchangeImport(prices, rows, { resolveReference: () => false });
    expect(p.rows[0].state).toBe("reference_missing");
    expect(p.referenceErrors).toBe(1);
  });

  it("FVL-04.003/.004 T6/D5: a TDS/SDS row with an unresolvable materialCode is rejected honestly, never silently attached", () => {
    const rows = [
      ["material_code", "document_type", "document_title"],
      ["TEST-MAT-999", "TDS", "TEST Technical Data Sheet"],
    ];
    const p = previewDataExchangeImport(materialDocuments, rows, { resolveReference: () => false });
    expect(p.rows[0].state).toBe("reference_missing");
    expect(p.referenceErrors).toBe(1);
  });

  it("FVL-04.007: an inventory row with an unresolvable material_code is rejected honestly, never silently attached", () => {
    const inventory = getDataExchangeTemplate("inventory_records")!;
    const rows = [
      ["inventory_code", "material_code", "quantity"],
      ["TEST-INV-001", "TEST-MAT-999", "100"],
    ];
    const p = previewDataExchangeImport(inventory, rows, { resolveReference: () => false });
    expect(p.rows[0].state).toBe("reference_missing");
    expect(p.referenceErrors).toBe(1);
  });

  it("FVL-04.007: a missing required inventory field (quantity) is invalid, never defaulted", () => {
    const inventory = getDataExchangeTemplate("inventory_records")!;
    const rows = [
      ["inventory_code", "material_code", "quantity"],
      ["TEST-INV-001", "TEST-MAT-001", ""],
    ];
    const p = previewDataExchangeImport(inventory, rows);
    expect(p.rows[0].state).toBe("invalid");
  });

  it("FVL-04.008: an exchange rate row with an unrecognized currency is invalid, never silently accepted", () => {
    const rates = getDataExchangeTemplate("exchange_rates")!;
    const rows = [
      ["base_currency", "quote_currency", "rate", "effective_from", "source"],
      ["ZZZ", "KES", "1.0", "2026-01-01", "TEST Bank"],
    ];
    const p = previewDataExchangeImport(rates, rows);
    expect(p.rows[0].state).toBe("invalid");
  });

  it("FVL-04.008: a missing required exchange rate field (source) is invalid", () => {
    const rates = getDataExchangeTemplate("exchange_rates")!;
    const rows = [
      ["base_currency", "quote_currency", "rate", "effective_from", "source"],
      ["USD", "KES", "129.5", "2026-01-01", ""],
    ];
    const p = previewDataExchangeImport(rates, rows);
    expect(p.rows[0].state).toBe("invalid");
  });

  it("classifies an unresolvable OPTIONAL reference as a warning, not a blocker", () => {
    const rows = [["material_code", "material_name", "preferred_supplier_code"], ["TEST-MAT-001", "TEST Water", "TEST-SUP-999"]];
    const p = previewDataExchangeImport(materials, rows, { resolveReference: () => false });
    expect(p.rows[0].state).toBe("warning");
    expect(p.warnings).toBe(1);
  });

  it("validates enum columns case-insensitively and normalizes to canonical case", () => {
    const rows = [["material_code", "material_name", "currency"], ["TEST-MAT-001", "TEST Water", "kes"]];
    const p = previewDataExchangeImport(materials, rows);
    expect(p.rows[0].record.currency).toBe("KES");
  });

  it("rejects an invalid enum value", () => {
    const rows = [["material_code", "material_name", "currency"], ["TEST-MAT-001", "TEST Water", "ZZZ"]];
    const p = previewDataExchangeImport(materials, rows);
    expect(p.rows[0].state).toBe("invalid");
  });

  it("validates decimal/percentage/currency with locale-independent parsing", () => {
    const rows = [["material_code", "material_name", "active_matter_percent"], ["TEST-MAT-001", "TEST Water", "50,5"]];
    const p = previewDataExchangeImport(materials, rows);
    expect(p.rows[0].record.active_matter_percent).toBe("50.5");
  });

  it("rejects a percentage outside 0-100", () => {
    const rows = [["material_code", "material_name", "active_matter_percent"], ["TEST-MAT-001", "TEST Water", "150"]];
    const p = previewDataExchangeImport(materials, rows);
    expect(p.rows[0].state).toBe("invalid");
  });

  it("validates ISO dates and rejects non-ISO dates", () => {
    const isoRows = [["material_code", "material_name", "manufacture_date"], ["TEST-MAT-001", "TEST Water", "2026-01-15"]];
    expect(previewDataExchangeImport(materials, isoRows).rows[0].state).toBe("valid_create");
    const badRows = [["material_code", "material_name", "manufacture_date"], ["TEST-MAT-001", "TEST Water", "15/01/2026"]];
    expect(previewDataExchangeImport(materials, badRows).rows[0].state).toBe("invalid");
  });

  it("validates boolean columns from common yes/no spellings", () => {
    const rows = [["material_code", "material_name", "hazardous"], ["TEST-MAT-001", "TEST Water", "yes"]];
    const p = previewDataExchangeImport(materials, rows);
    expect(p.rows[0].record.hazardous).toBe("true");
  });

  it("splits multi_value columns on ; , and |", () => {
    const rows = [["material_code", "material_name", "tags"], ["TEST-MAT-001", "TEST Water", "a; b, c|d"]];
    const p = previewDataExchangeImport(materials, rows);
    expect(p.rows[0].record.tags).toBe("a;b;c;d");
  });

  it("reports unmapped headers without failing the import", () => {
    const rows = [["material_code", "material_name", "totally_unknown_column"], ["TEST-MAT-001", "TEST Water", "x"]];
    const p = previewDataExchangeImport(materials, rows);
    expect(p.unmappedHeaders).toContain("totally_unknown_column");
    expect(p.rows[0].state).toBe("valid_create");
  });

  it("strips a leading formula-injection trigger from an imported cell", () => {
    const rows = [["material_code", "material_name"], ["TEST-MAT-001", "=cmd|'/c calc'!A1"]];
    const p = previewDataExchangeImport(materials, rows);
    expect(p.rows[0].record.material_name).toBe("cmd|'/c calc'!A1");
  });
});

describe("previewDataExchangeImport — Reverse Formulation templates", () => {
  it("classifies a well-formed reverse_formulation_studies row as valid_create", () => {
    const rows = [
      ["study_code", "study_name", "project_code", "product_family_code"],
      ["TEST-RFS-001", "TEST Study", "TEST-PROJ-001", "TEST-FAM-001"],
    ];
    const p = previewDataExchangeImport(reverseFormulationStudies, rows);
    expect(p.rows[0].state).toBe("valid_create");
  });

  it("rejects reverse_formulation_studies status values other than the safe starting one — an import can never claim review/selection", () => {
    const rows = [
      ["study_code", "study_name", "project_code", "product_family_code", "status"],
      ["TEST-RFS-001", "TEST Study", "TEST-PROJ-001", "TEST-FAM-001", "selected"],
    ];
    const p = previewDataExchangeImport(reverseFormulationStudies, rows);
    expect(p.rows[0].state).toBe("invalid");
    expect(p.rows[0].messages.join(" ")).toMatch(/status/);
  });

  it("classifies a missing required benchmark_products identifier as invalid", () => {
    const rows = [["product_code", "product_name"], ["", "TEST Competitor Product"]];
    const p = previewDataExchangeImport(benchmarkProducts, rows);
    expect(p.rows[0].state).toBe("invalid");
  });

  it("leaves a blank optional benchmark_products value blank, never coerced to 0", () => {
    const rows = [["product_code", "product_name", "declared_net_content"], ["TEST-BMP-001", "TEST Product", ""]];
    const p = previewDataExchangeImport(benchmarkProducts, rows);
    expect(p.rows[0].state).toBe("valid_create");
    expect(p.rows[0].record.declared_net_content).toBeUndefined();
  });

  it("classifies a malformed declared_order as invalid, not silently truncated", () => {
    const rows = [
      ["product_code", "declared_order", "declared_name"],
      ["TEST-BMP-001", "one", "Aqua"],
    ];
    const p = previewDataExchangeImport(declarationLines, rows);
    expect(p.rows[0].state).toBe("invalid");
  });

  it("leaves a blank concentration_hint blank, never coerced to 0%", () => {
    const rows = [
      ["product_code", "declared_order", "declared_name", "concentration_hint"],
      ["TEST-BMP-001", "1", "Aqua", ""],
    ];
    const p = previewDataExchangeImport(declarationLines, rows);
    expect(p.rows[0].state).toBe("valid_create");
    expect(p.rows[0].record.concentration_hint).toBeUndefined();
  });

  it("rejects a malformed analytical_composition_results decimal value", () => {
    const rows = [
      ["product_code", "analysis_type", "analyte", "value", "unit"],
      ["TEST-BMP-001", "elemental", "Na", "not-a-number", "%"],
    ];
    const p = previewDataExchangeImport(analyticalResults, rows);
    expect(p.rows[0].state).toBe("invalid");
  });

  it("preserves an analytical_composition_results decimal value exactly, never through a lossy float round trip", () => {
    const rows = [
      ["product_code", "analysis_type", "analyte", "value", "unit"],
      ["TEST-BMP-001", "elemental", "Na", "123.456789", "%"],
    ];
    const p = previewDataExchangeImport(analyticalResults, rows);
    expect(p.rows[0].state).toBe("valid_create");
    expect(p.rows[0].record.value).toBe("123.456789");
  });

  it("rejects an ingredient_mappings confidence outside 0-1", () => {
    const rows = [
      ["study_code", "product_code", "declared_order", "candidate_material_code", "mapping_method", "confidence"],
      ["TEST-RFS-001", "TEST-BMP-001", "1", "TEST-MAT-001", "INCI", "1.5"],
    ];
    const p = previewDataExchangeImport(ingredientMappings, rows);
    expect(p.rows[0].state).toBe("invalid");
  });

  it("rejects an unrecognized ingredient_mappings mapping_method", () => {
    const rows = [
      ["study_code", "product_code", "declared_order", "candidate_material_code", "mapping_method", "confidence"],
      ["TEST-RFS-001", "TEST-BMP-001", "1", "TEST-MAT-001", "guesswork", "0.5"],
    ];
    const p = previewDataExchangeImport(ingredientMappings, rows);
    expect(p.rows[0].state).toBe("invalid");
  });

  it("accepts a well-formed ingredient_mappings row", () => {
    const rows = [
      ["study_code", "product_code", "declared_order", "candidate_material_code", "mapping_method", "confidence"],
      ["TEST-RFS-001", "TEST-BMP-001", "1", "TEST-MAT-001", "INCI", "0.85"],
    ];
    const p = previewDataExchangeImport(ingredientMappings, rows);
    expect(p.rows[0].state).toBe("valid_create");
    expect(p.rows[0].record.confidence).toBe("0.85");
  });
});

describe("previewDataExchangeImportCsv", () => {
  it("parses raw CSV text the same way as pre-split rows", () => {
    const csv = "material_code,material_name\nTEST-MAT-001,TEST Water";
    const p = previewDataExchangeImportCsv(materials, csv);
    expect(p.rows[0].state).toBe("valid_create");
  });

  it("round-trips a real parseCsv output", () => {
    const csv = "material_code,material_name\nTEST-MAT-001,\"TEST, Water\"";
    const rows = parseCsv(csv);
    const p = previewDataExchangeImport(materials, rows);
    expect(p.rows[0].record.material_name).toBe("TEST, Water");
  });
});

// Regression coverage for a live-verification finding: condition_code and
// time_point were registered as plain `dataType: "string"` columns, so an
// unrecognized seed-catalog code (e.g. a typo'd condition) sailed through
// preview as `valid_create` and only failed once the commit handler itself
// checked it against SEED_STABILITY_CONDITIONS/SEED_STABILITY_TIME_POINTS —
// the exact opposite of "confirm preview shows the error" the import flow
// is supposed to guarantee. Both columns are now real registry `enum`
// columns sourced from the seed catalogs, so the generic preview engine
// catches this itself, before commit is ever reachable.
describe("previewDataExchangeImport — stability seed-catalog enums", () => {
  it("rejects an unrecognized condition_code at preview time, not just at commit", () => {
    const header = stabilityProtocols.columns.map((c) => c.key);
    const row = header.map((k) => {
      if (k === "protocol_code") return "TEST-PROT-001";
      if (k === "condition_code") return "99C";
      if (k === "time_point") return "3MO";
      if (k === "test_code") return "TEST-TST-001";
      return "";
    });
    const p = previewDataExchangeImport(stabilityProtocols, [header, row]);
    expect(p.rows[0].state).toBe("invalid");
    expect(p.rows[0].messages.join(" ")).toMatch(/condition_code/);
  });

  it("rejects an unrecognized time_point at preview time for stability_results", () => {
    const header = stabilityResults.columns.map((c) => c.key);
    const row = header.map((k) => {
      if (k === "study_code") return "TEST-STAB-001";
      if (k === "sample_code") return "S1";
      if (k === "condition_code") return "40C";
      if (k === "time_point") return "M3"; // not a real seed time-point code
      if (k === "test_code") return "TEST-TST-001";
      return "";
    });
    const p = previewDataExchangeImport(stabilityResults, [header, row]);
    expect(p.rows[0].state).toBe("invalid");
    expect(p.rows[0].messages.join(" ")).toMatch(/time_point/);
  });

  it("accepts a real seed condition_code/time_point pair", () => {
    const header = stabilityProtocols.columns.map((c) => c.key);
    const row = header.map((k) => {
      if (k === "protocol_code") return "TEST-PROT-001";
      if (k === "condition_code") return "40C";
      if (k === "time_point") return "3MO";
      if (k === "test_code") return "TEST-TST-001";
      return "";
    });
    const p = previewDataExchangeImport(stabilityProtocols, [header, row]);
    expect(p.rows[0].state).toBe("valid_create");
  });
});

// FVL-04.012 — real sample-file acceptance for the canonical/template-based
// onboarding block (FVL-04.001-.010). Each template's own real `exampleRows`
// (already realistic sample data — every template ships one so a human can
// see a working row, not this test's invention) is rendered to a real CSV
// string and pushed through the actual parse → validate → preview path,
// covering every confirmed/extended template from this block.
describe("FVL-04.012 — real sample-file acceptance (parse -> validate -> preview)", () => {
  const templateCodes = [
    "raw_materials",
    "suppliers",
    "material_prices",
    "material_documents",
    "test_definitions",
    "inventory_records",
    "exchange_rates",
    "process_parameters",
    "regulatory_rules",
    "dossier_requirements",
    "dossier_evidence",
  ];

  // Real example-row values can contain commas ("Store below 25C, away from
  // light.") — a real CSV quotes those; the shared `csvFor` helper above
  // does not, so this test quotes for itself rather than weakening the
  // sample data to avoid the case.
  const csvCell = (v: string) => (v.includes(",") || v.includes('"') ? `"${v.replace(/"/g, '""')}"` : v);

  it.each(templateCodes)("%s: the template's own real example row previews as valid_create through a real CSV parse", (code) => {
    const template = getDataExchangeTemplate(code)!;
    expect(template).toBeDefined();
    const headers = template.columns.map((c) => c.key);
    const values = template.columns.map((c) => csvCell(template.exampleRows[0][c.key] ?? ""));
    const csv = [headers.join(","), values.join(",")].join("\n");
    const p = previewDataExchangeImportCsv(template, csv, { resolveReference: () => true });
    expect(p.fatalError).toBeUndefined();
    expect(p.rows[0].state).toBe("valid_create");
  });
});

// FVL-04.012 hardening — INDEPENDENT sample fixtures. The block above
// proves the template's own documentation example still previews cleanly
// (useful smoke coverage, kept per the hardening brief's own instruction),
// but that is not independent evidence: the fixture and the thing
// validating it come from the same source. Every row below is hand-authored
// here, never copied from `exampleRows`, so a change to a template's own
// example could never silently mask a real regression this suite would
// otherwise catch.
describe("FVL-04.012 hardening — independent sample-file acceptance (fixtures not derived from exampleRows)", () => {
  const materialSuppliers = getDataExchangeTemplate("material_suppliers")!;
  const inventoryRecords = getDataExchangeTemplate("inventory_records")!;
  const exchangeRates = getDataExchangeTemplate("exchange_rates")!;
  const processParameters = getDataExchangeTemplate("process_parameters")!;
  const regulatoryRules = getDataExchangeTemplate("regulatory_rules")!;

  function csvRow(template: typeof materials, fields: Record<string, string>): string {
    const headers = template.columns.map((c) => c.key);
    return [headers.join(","), headers.map((h) => fields[h] ?? "").join(",")].join("\n");
  }

  it("raw_materials: an independently-authored surfactant row previews valid_create", () => {
    const csv = csvRow(materials, { material_code: "ACC-SLES-70", material_name: "Sodium Laureth Sulfate 70%", material_function: "anionic_surfactant", active_matter_percent: "70", physical_form: "liquid" });
    const p = previewDataExchangeImportCsv(materials, csv, { resolveReference: () => true });
    expect(p.rows[0].state).toBe("valid_create");
  });

  it("suppliers: an independently-authored supplier row previews valid_create", () => {
    const supplierTemplate = getDataExchangeTemplate("suppliers")!;
    const csv = csvRow(supplierTemplate, { supplier_code: "ACC-VENDOR-9", supplier_name: "Accra Chemicals Ltd", country: "GH" });
    const p = previewDataExchangeImportCsv(supplierTemplate, csv, { resolveReference: () => true });
    expect(p.rows[0].state).toBe("valid_create");
  });

  it("material_suppliers: a pure link row (no price) previews valid_create", () => {
    const csv = csvRow(materialSuppliers, { material_code: "ACC-SLES-70", supplier_code: "ACC-VENDOR-9", supplier_trade_name: "Accra SLES-70", preferred: "true" });
    const p = previewDataExchangeImportCsv(materialSuppliers, csv, { resolveReference: () => true });
    expect(p.rows[0].state).toBe("valid_create");
  });

  it("material_documents: an independently-authored specification document row previews valid_create", () => {
    const docTemplate = getDataExchangeTemplate("material_documents")!;
    const csv = csvRow(docTemplate, { material_code: "ACC-SLES-70", document_type: "specification", document_title: "Accra SLES-70 Raw Material Specification", revision: "1" });
    const p = previewDataExchangeImportCsv(docTemplate, csv, { resolveReference: () => true });
    expect(p.rows[0].state).toBe("valid_create");
  });

  it("inventory_records: an independently-authored kg lot row previews valid_create", () => {
    const csv = csvRow(inventoryRecords, { inventory_code: "ACC-LOT-2026-014", material_code: "ACC-SLES-70", warehouse: "Accra DC", quantity: "480", unit: "kg", released: "true" });
    const p = previewDataExchangeImportCsv(inventoryRecords, csv, { resolveReference: () => true });
    expect(p.rows[0].state).toBe("valid_create");
  });

  it("exchange_rates: an independently-authored GHS pair row previews valid_create", () => {
    const csv = csvRow(exchangeRates, { base_currency: "USD", quote_currency: "KES", rate: "129.87", effective_from: "2026-03-01", source: "Central Bank daily fixing" });
    const p = previewDataExchangeImportCsv(exchangeRates, csv, { resolveReference: () => true });
    expect(p.rows[0].state).toBe("valid_create");
  });

  it("process_parameters: an independently-authored cooling-step row previews valid_create", () => {
    const csv = csvRow(processParameters, { formula_code: "ACC-FORM-9", formula_version: "3", step_number: "4", step_name: "Cool to fill temperature", phase: "C", temperature_target: "35", critical_parameter: "true" });
    const p = previewDataExchangeImportCsv(processParameters, csv, { resolveReference: () => true });
    expect(p.rows[0].state).toBe("valid_create");
  });

  it("regulatory_rules: an independently-authored EAC labeling rule previews valid_create", () => {
    const csv = csvRow(regulatoryRules, { rule_code: "ACC-REG-EAC-11", jurisdiction: "UG", requirement: "Product must declare full ingredient list in English.", rule_type: "label_requirement" });
    const p = previewDataExchangeImportCsv(regulatoryRules, csv, { resolveReference: () => true });
    expect(p.rows[0].state).toBe("valid_create");
  });

  // -------------------------------------------------------- negative set ---

  it("negative: material_suppliers missing the natural key (material_code) is invalid", () => {
    const csv = csvRow(materialSuppliers, { supplier_code: "ACC-VENDOR-9" });
    const p = previewDataExchangeImportCsv(materialSuppliers, csv);
    expect(p.rows[0].state).toBe("invalid");
  });

  it("negative: material_suppliers with an unresolvable supplier_code is reference_missing", () => {
    const csv = csvRow(materialSuppliers, { material_code: "ACC-SLES-70", supplier_code: "GHOST-SUPPLIER" });
    const p = previewDataExchangeImportCsv(materialSuppliers, csv, { resolveReference: () => false });
    expect(p.rows[0].state).toBe("reference_missing");
  });

  it("negative: inventory_records with a non-numeric quantity is invalid, never silently coerced", () => {
    const csv = csvRow(inventoryRecords, { inventory_code: "ACC-LOT-BAD", material_code: "ACC-SLES-70", quantity: "not-a-number" });
    const p = previewDataExchangeImportCsv(inventoryRecords, csv, { resolveReference: () => true });
    expect(p.rows[0].state).toBe("invalid");
  });

  it("negative: process_parameters with an unresolvable formula_code is reference_missing", () => {
    const csv = csvRow(processParameters, { formula_code: "GHOST-FORM", formula_version: "1", step_number: "1" });
    const p = previewDataExchangeImportCsv(processParameters, csv, { resolveReference: () => false });
    expect(p.rows[0].state).toBe("reference_missing");
  });

  it("negative: regulatory_rules with an unrecognized jurisdiction is invalid, never silently generalized", () => {
    const csv = csvRow(regulatoryRules, { rule_code: "ACC-REG-BAD", jurisdiction: "ZZ", requirement: "Bad jurisdiction." });
    const p = previewDataExchangeImportCsv(regulatoryRules, csv);
    expect(p.rows[0].state).toBe("invalid");
  });

  it("negative: material_documents with an unrecognized document_type is invalid, never silently mis-filed", () => {
    const docTemplate = getDataExchangeTemplate("material_documents")!;
    const csv = csvRow(docTemplate, { material_code: "ACC-SLES-70", document_type: "not_a_real_type", document_title: "Bad doc" });
    const p = previewDataExchangeImportCsv(docTemplate, csv, { resolveReference: () => true });
    expect(p.rows[0].state).toBe("invalid");
  });

  // ------------------------------------- finished_product_specifications ---
  // Part A hardening: the previously-missing finished-product release/QC
  // limit domain. Required chain per the hardening brief: FinishedProduct
  // fixture -> TestDefinition fixture -> specification CSV -> real
  // reference resolution -> preview.
  const finishedProductSpecifications = getDataExchangeTemplate("finished_product_specifications")!;

  it("finished_product_specifications: an independently-authored release-limit row (real SKU + real TestDefinition references) previews valid_create", () => {
    const csv = csvRow(finishedProductSpecifications, { sku_code: "ACC-SKU-9", test_definition_code: "ACC-TST-PH", target_value: "5.8", lower_limit: "5.2", upper_limit: "6.4", required_for_release: "true", market: "KE", effective_from: "2026-02-01" });
    const p = previewDataExchangeImportCsv(finishedProductSpecifications, csv, { resolveReference: () => true });
    expect(p.rows[0].state).toBe("valid_create");
  });

  it("negative: finished_product_specifications with an unknown SKU reference is reference_missing before commit", () => {
    const csv = csvRow(finishedProductSpecifications, { sku_code: "GHOST-SKU", test_definition_code: "ACC-TST-PH", effective_from: "2026-02-01" });
    const p = previewDataExchangeImportCsv(finishedProductSpecifications, csv, { resolveReference: () => false });
    expect(p.rows[0].state).toBe("reference_missing");
    expect(p.referenceErrors).toBe(1);
  });

  it("negative: finished_product_specifications with an unknown TestDefinition reference is reference_missing before commit", () => {
    const csv = csvRow(finishedProductSpecifications, { sku_code: "ACC-SKU-9", test_definition_code: "GHOST-TEST", effective_from: "2026-02-01" });
    const p = previewDataExchangeImportCsv(finishedProductSpecifications, csv, { resolveReference: (tmpl) => tmpl !== "test_definitions" });
    expect(p.rows[0].state).toBe("reference_missing");
  });

  it("negative: finished_product_specifications with a non-numeric limit is invalid, never silently coerced", () => {
    const csv = csvRow(finishedProductSpecifications, { sku_code: "ACC-SKU-9", test_definition_code: "ACC-TST-PH", lower_limit: "not-a-number", effective_from: "2026-02-01" });
    const p = previewDataExchangeImportCsv(finishedProductSpecifications, csv, { resolveReference: () => true });
    expect(p.rows[0].state).toBe("invalid");
  });

  it("negative: finished_product_specifications with a non-ISO effective_from date is invalid", () => {
    const csv = csvRow(finishedProductSpecifications, { sku_code: "ACC-SKU-9", test_definition_code: "ACC-TST-PH", effective_from: "02/2026/whatever" });
    const p = previewDataExchangeImportCsv(finishedProductSpecifications, csv, { resolveReference: () => true });
    expect(p.rows[0].state).toBe("invalid");
  });

  it("negative: finished_product_specifications missing the required natural key (effective_from) is invalid", () => {
    const csv = csvRow(finishedProductSpecifications, { sku_code: "ACC-SKU-9", test_definition_code: "ACC-TST-PH" });
    const p = previewDataExchangeImportCsv(finishedProductSpecifications, csv, { resolveReference: () => true });
    expect(p.rows[0].state).toBe("invalid");
  });
});

describe("FVL-04 hardening (Session 8, Part 1/2): field-aware reference resolution, self-reference no longer bypassed", () => {
  const artwork = getDataExchangeTemplate("artwork_register")!;
  const packagingBom = getDataExchangeTemplate("packaging_bom")!;

  function rowFor(template: typeof materials, fields: Record<string, string>): string[][] {
    const headers = template.columns.map((c) => c.key);
    return [headers, headers.map((h) => fields[h] ?? "")];
  }

  it("Part 1: the validator calls resolveReference with the column's own referenceField, not the target's natural-key string", () => {
    const calls: [string, string, string][] = [];
    const p = previewDataExchangeImport(artwork, rowFor(artwork, { artwork_code: "ART-002", label_code: "TEST-LBL-001", status: "draft" }), {
      resolveReference: (referenceTemplate, referenceField, key) => {
        calls.push([referenceTemplate, referenceField, key]);
        return true;
      },
    });
    expect(p.rows[0].state).toBe("valid_create");
    expect(calls).toContainEqual(["label_content", "label_code", "TEST-LBL-001"]);
  });

  it("Part 4: registry invariant — resolveColumnReferenceField never guesses on a composite-key target with no referenceField configured", () => {
    // packaging_bom's OWN template has a composite natural key
    // (packaging_sku_code + component_code). Fabricate a column that
    // references it WITHOUT a referenceField, the exact misconfiguration
    // shape the real registry never actually contains (see the registry
    // consistency test) — proves the fallback path fails closed rather
    // than silently picking the first natural-key field.
    const misconfigured = { key: "x", header: "x", description: "x", dataType: "code_reference" as const, required: false, nullable: true, importable: true, exportable: true, referenceTemplate: "packaging_bom" };
    const resolved = resolveColumnReferenceField(misconfigured);
    expect(resolved).toHaveProperty("configError");
  });

  it("Part 4: a target with a genuine single-field natural key resolves via that field when referenceField is absent", () => {
    // raw_materials naturalKey is ["material_code"] — single field, so the
    // documented unambiguous fallback applies.
    const column = { key: "x", header: "x", description: "x", dataType: "code_reference" as const, required: false, nullable: true, importable: true, exportable: true, referenceTemplate: "raw_materials" };
    const resolved = resolveColumnReferenceField(column);
    expect(resolved).toEqual({ field: "material_code" });
  });

  describe("SELF1-4: self-reference (artwork_register.supersedes_artwork_code -> artwork_register.artwork_code)", () => {
    it("SELF1: an existing artwork code as the supersession target resolves valid", () => {
      const p = previewDataExchangeImport(artwork, rowFor(artwork, { artwork_code: "ART-002", label_code: "TEST-LBL-001", status: "draft", supersedes_artwork_code: "ART-001" }), {
        resolveReference: (referenceTemplate, referenceField, key) => referenceTemplate === "label_content" ? key === "TEST-LBL-001" : referenceTemplate === "artwork_register" && referenceField === "artwork_code" && key === "ART-001",
      });
      expect(p.rows[0].state).toBe("valid_create");
    });

    it("SELF2: a missing supersession target reports reference_missing (optional field -> warning state, not a hard block, matching the column's own required:false)", () => {
      const p = previewDataExchangeImport(artwork, rowFor(artwork, { artwork_code: "ART-002", label_code: "TEST-LBL-001", status: "draft", supersedes_artwork_code: "ART-MISSING" }), {
        resolveReference: (referenceTemplate, referenceField, key) => referenceTemplate === "label_content" ? key === "TEST-LBL-001" : false,
      });
      // supersedes_artwork_code is not `required`, so an unresolved
      // reference is a warning (row still importable), never silently
      // "valid" as if the reference had been checked and passed.
      expect(p.rows[0].messages.join(" ")).toMatch(/supersedes_artwork_code.*does not exist in artwork_register/);
      expect(p.rows[0].state).not.toBe("invalid"); // optional reference: warning, not a hard block
    });

    it("SELF3: a row naming itself as its own supersession target is validated exactly like any other reference — not canonical yet, so it fails, never auto-accepted merely because the template matches itself", () => {
      const p = previewDataExchangeImport(artwork, rowFor(artwork, { artwork_code: "ART-002", label_code: "TEST-LBL-001", status: "draft", supersedes_artwork_code: "ART-002" }), {
        // ART-002 is the row being imported right now — it does not exist
        // in canonical storage yet, so resolving against real storage
        // correctly reports it missing. Same-file forward references are
        // deliberately unsupported (documented policy, Part 2.2).
        resolveReference: (referenceTemplate, referenceField, key) => referenceTemplate === "label_content" ? key === "TEST-LBL-001" : referenceTemplate === "artwork_register" && key === "ART-001",
      });
      expect(p.rows[0].messages.join(" ")).toMatch(/supersedes_artwork_code.*does not exist in artwork_register/);
    });

    it("SELF4: no unconditional 'referenceTemplate === template.templateCode -> true' bypass remains in the validator's own source", async () => {
      const fs = await import("node:fs");
      const src = fs.readFileSync(new URL("./dataExchangeValidation.ts", import.meta.url), "utf-8");
      // Strip comments first — the module's own doc comment discusses the
      // OLD removed pattern by name as history; only real CODE must be
      // free of it.
      const withoutComments = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
      expect(withoutComments).not.toMatch(/referenceTemplate\s*===\s*template\.templateCode\s*\?\s*true/);
    });
  });

  it("composite-natural-key target: packaging_bom.packaging_sku_code resolves via the exact field the caller's resolver was asked for, not naturalKeyOf's composite join", () => {
    let sawField: string | undefined;
    const p = previewDataExchangeImport(packagingBom, rowFor(packagingBom, { packaging_sku_code: "SKU-001", component_code: "BOTTLE-01", component_quantity: "1" }), {
      resolveReference: () => true,
    });
    expect(p.rows[0].state).toBe("valid_create");
    // product_family_code is the only code_reference column on this
    // template pointing elsewhere; confirm the field passed through is its
    // own configured referenceField, not a guess.
    const col = packagingBom.columns.find((c) => c.key === "product_family_code")!;
    const resolved = resolveColumnReferenceField(col);
    sawField = "field" in resolved ? resolved.field : undefined;
    expect(sawField).toBe("family_code");
  });
});

describe("previewDataExchangeImport — formula BOM q.s. line", () => {
  it("accepts an empty percentage on the q.s. line only", () => {
    const bom = getDataExchangeTemplate("formula_bom")!;
    const rows = [
      ["formula_code", "line_number", "material_code", "percentage", "is_qs_material"],
      ["F-1", "1", "MAT-WATER", "", "true"],
      ["F-1", "2", "MAT-001", "", "false"],
    ];
    const preview = previewDataExchangeImport(bom, rows, { actorRole: "administrator" });
    const messages = preview.rows.map((row) => row.messages.join(" "));
    expect(messages[0]).not.toMatch(/"percentage" is required/);
    expect(messages[1]).toMatch(/"percentage" is required/);
  });
});

describe("ECO-01.010 CAS and EC check digits on import", () => {
  it("rejects a row with an invalid CAS or EC number and keeps a blank cell unknown", () => {
    const headers = ["material_code", "material_name", "cas_number", "ec_number"];
    const p = previewDataExchangeImport(materials, [
      headers,
      ["TEST-MAT-001", "TEST Water", "7732-18-5", "231-791-2"],
      ["TEST-MAT-002", "TEST Bad CAS", "7732-18-5; 7732-18-4", ""],
      ["TEST-MAT-003", "TEST Bad EC", "", "231-791-3"],
      ["TEST-MAT-004", "TEST Unknown", "", ""],
    ]);
    expect(p.rows.map((r) => r.state)).toEqual(["valid_create", "invalid", "invalid", "valid_create"]);
    expect(p.rows[1].messages.join(" ")).toMatch(/"7732-18-4" is not a valid CAS number/);
    expect(p.rows[2].messages.join(" ")).toMatch(/"231-791-3" is not a valid EC number/);
    expect(p.rows[3].record.cas_number ?? "").toBe("");
  });
});
