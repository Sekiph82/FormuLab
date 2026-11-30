/** ECO-01.014 — public patent search (Europe PMC, src-tauri/src/patents.rs). */
import type { PatentHit } from "@formulab/shared";
import { isTauri } from "./tauri";
import { currentSessionToken } from "./sessionToken";

export async function searchPatents(query: string): Promise<PatentHit[]> {
  if (!isTauri) throw new Error("not-desktop");
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<PatentHit[]>("europepmc_patent_search", { token: currentSessionToken(), query });
}
