/**
 * Phase 13 Session 4A — Rust/TypeScript masterdata-policy-area parity.
 *
 * `masterdata.rs`'s `area_for_collection()` (Rust) has no hand-typed
 * mapping of its own — it reads `masterdataCollectionAreas.generated.json`
 * via `include_str!`. This test is the TypeScript-side half of the parity
 * mechanism, identical in shape to `rolePolicy.matrixParity.test.ts`: the
 * checked-in fixture must equal a fresh read of
 * `MASTERDATA_COLLECTION_POLICY_AREAS` right now.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { SERVER_REFUSED_GENERIC_WRITES } from "./serverWritePolicy";
import { describe, expect, it } from "vitest";
import { POLICY_AREAS } from "./rolePolicy";
import {
  MASTERDATA_APPEND_ONLY_COLLECTIONS,
  MASTERDATA_COLLECTIONS,
  MASTERDATA_COLLECTION_POLICY_AREAS,
  isKnownPolicyArea,
} from "./masterdataPolicyAreas";

const FIXTURE_PATH = fileURLToPath(new URL("./masterdataCollectionAreas.generated.json", import.meta.url));

interface MasterdataAreasFixture {
  collections: string[];
  areas: Record<string, string>;
}

function loadFixture(): MasterdataAreasFixture {
  return JSON.parse(readFileSync(FIXTURE_PATH, "utf-8")) as MasterdataAreasFixture;
}

describe("masterdataPolicyAreas — Rust/TypeScript parity", () => {
  it("the fixture's collection list matches MASTERDATA_COLLECTIONS exactly, including order", () => {
    const fixture = loadFixture();
    expect(fixture.collections).toEqual([...MASTERDATA_COLLECTIONS]);
  });

  it("has exactly 118 collections", () => {
    expect(MASTERDATA_COLLECTIONS.length).toBe(118);
  });

  it("the fixture's area map is exactly MASTERDATA_COLLECTION_POLICY_AREAS right now (fails on drift)", () => {
    const fixture = loadFixture();
    for (const collection of MASTERDATA_COLLECTIONS) {
      expect(
        fixture.areas[collection],
        `fixture.areas.${collection} — run 'pnpm --filter @formulab/shared generate:role-policy-matrix' if the mapping changed`,
      ).toBe(MASTERDATA_COLLECTION_POLICY_AREAS[collection]);
    }
  });

  it("every collection has exactly one mapping — none missing, none extra", () => {
    const fixture = loadFixture();
    const fixtureKeys = Object.keys(fixture.areas).sort();
    const collectionKeys = [...MASTERDATA_COLLECTIONS].sort();
    expect(fixtureKeys).toEqual(collectionKeys);
  });

  it("every mapped area is a real, recognized PolicyArea", () => {
    for (const collection of MASTERDATA_COLLECTIONS) {
      const area = MASTERDATA_COLLECTION_POLICY_AREAS[collection];
      expect(isKnownPolicyArea(area), `${collection} -> ${area} is not a real PolicyArea`).toBe(true);
      expect(POLICY_AREAS).toContain(area);
    }
  });
});

describe("append-only flags — Rust/TypeScript parity (ECO-02.003)", () => {
  it("MASTERDATA_APPEND_ONLY_COLLECTIONS equals the `true` flags of masterdata.rs COLLECTIONS", () => {
    const rs = readFileSync(fileURLToPath(new URL("../../../../apps/desktop/src-tauri/src/masterdata.rs", import.meta.url)), "utf-8");
    const start = rs.indexOf("const COLLECTIONS:");
    const block = rs.slice(start, rs.indexOf("];", start));
    const pairs = [...block.matchAll(/\("([a-z0-9_]+)",\s*(true|false)\)/g)];
    // Same members; the two lists are ordered differently.
    expect(pairs.map((m) => m[1]).sort()).toEqual([...MASTERDATA_COLLECTIONS].sort());
    expect(pairs.filter((m) => m[2] === "true").map((m) => m[1]).sort()).toEqual([...MASTERDATA_APPEND_ONLY_COLLECTIONS].sort());
  });
});

describe("server generic-write refusals — Rust/TypeScript parity (ECO-02.007)", () => {
  it("SERVER_REFUSED_GENERIC_WRITES lists exactly the collections masterdata.rs writes through a dedicated path", () => {
    const rs = readFileSync(fileURLToPath(new URL("../../../../apps/desktop/src-tauri/src/masterdata.rs", import.meta.url)), "utf-8");
    const between = (from: string, to: string) => {
      const start = rs.indexOf(from);
      expect(start, from).toBeGreaterThan(-1);
      return rs.slice(start, rs.indexOf(to, start));
    };
    const quoted = (s: string) => [...s.matchAll(/"([a-z0-9_]+)"/g)].map((m) => m[1]);
    const evidence = quoted(between("fn ensure_generic_collection_write_allowed", "return Err"));
    const stamped = [...between("pub async fn upsert_master_records", "apply_upsert(").matchAll(/name == "([a-z0-9_]+)"/g)].map((m) => m[1]);
    const verified = quoted(between("fn validate_verified_rule_writes", "return Ok"));
    expect([...new Set([...evidence, ...stamped, ...verified])].sort()).toEqual([...SERVER_REFUSED_GENERIC_WRITES].sort());
  });
});
