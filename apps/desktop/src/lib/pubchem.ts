/** ECO-01.010 — optional, read-only PubChem lookup of one CAS number (see src-tauri/src/pubchem.rs). */
import { isTauri } from "./tauri";
import { currentSessionToken } from "./sessionToken";

export interface PubchemCompound {
  cid: number;
  title?: string;
  iupacName?: string;
  molecularFormula?: string;
  url: string;
}

export async function pubchemLookupCas(cas: string): Promise<PubchemCompound[]> {
  if (!isTauri) throw new Error("not-desktop");
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<PubchemCompound[]>("pubchem_lookup_cas", { token: currentSessionToken(), cas });
}
