/**
 * ECO-01.007 — optional two-step verification (TOTP) for the signed-in user.
 * Seeds stay in the OS credential store behind the native boundary; the renderer only ever sees
 * the one-time enrollment secret it must show the person.
 */
import { isTauri } from "./tauri";
import { currentSessionToken } from "./sessionToken";

export interface MfaStatus {
  enabled: boolean;
  enrollmentPending: boolean;
}

export interface MfaEnrollment {
  /** Base32 seed to type into an authenticator app. */
  secret: string;
  /** The same seed as an otpauth:// link an authenticator app can open. */
  otpauthUri: string;
}

async function call<T>(cmd: string, args: Record<string, unknown> = {}): Promise<T> {
  if (!isTauri) throw new Error("not-desktop");
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, { token: currentSessionToken(), ...args });
}

export async function mfaStatus(): Promise<MfaStatus> {
  if (!isTauri) return { enabled: false, enrollmentPending: false };
  return call<MfaStatus>("mfa_status");
}

export const mfaBeginEnrollment = () => call<MfaEnrollment>("mfa_begin_enrollment");
export const mfaConfirmEnrollment = (code: string) => call<MfaStatus>("mfa_confirm_enrollment", { code });
export const mfaDisable = (password: string, code: string) => call<MfaStatus>("mfa_disable", { password, code });
