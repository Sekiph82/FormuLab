/**
 * Leaf-level primitives shared across schema modules that would otherwise
 * form an import cycle (formulation.ts <-> regulatory.ts <-> ruleConditions/
 * compatibility/testDefinitions.ts). This module imports nothing but zod,
 * so anything can depend on it without risk of a circular initialization
 * order.
 */
import { z } from "zod";

/** A decimal number as an exact string, e.g. "12.5000". */
export const decimalString = z
  .string()
  .regex(/^-?\d+(\.\d+)?$/, "must be a plain decimal string");

/** An ISO 4217-style currency code: three letters, stored upper-case ("kes" -> "KES").
 *  Free text ("Ksh", "Shillings") would never match an exchange rate and silently leave a
 *  cost uncomputed, so it is refused at entry. */
export const currencyCode = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/, "must be a three-letter currency code such as KES or USD");

/** Functional roles a material can play. Constraints are expressed over these. */
export const MATERIAL_FUNCTIONS = [
  "anionic_surfactant",
  "nonionic_surfactant",
  "amphoteric_surfactant",
  "cationic_surfactant",
  "builder",
  "chelating_agent",
  "preservative",
  "fragrance",
  "colorant",
  "enzyme",
  "bleaching_agent",
  "oxygen_donor",
  "abrasive",
  "humectant",
  "emollient",
  "conditioning_agent",
  "rheology_modifier",
  "ph_adjuster",
  "solvent",
  "disinfectant_active",
  "qac_active",
  "chlorhexidine_active",
  "fluoride_active",
  "antioxidant",
  "anti_redeposition_agent",
  "optical_brightener",
  "foam_controller",
  "opacifier",
  "filler",
  "water",
] as const;
export type MaterialFunction = (typeof MATERIAL_FUNCTIONS)[number];
