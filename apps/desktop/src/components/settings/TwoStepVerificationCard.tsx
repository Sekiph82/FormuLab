import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ShieldCheck } from "lucide-react";
import { mfaBeginEnrollment, mfaConfirmEnrollment, mfaDisable, mfaStatus, type MfaEnrollment, type MfaStatus } from "@/lib/mfa";
import { isTauri } from "@/lib/tauri";
import { Section } from "./Section";

const digitsOnly = (value: string) => value.replace(/\D/g, "").slice(0, 6);
const inputClass = "w-full rounded-input border border-border bg-bg px-2 py-1.5 text-[13px] text-text";

/** ECO-01.007: optional two-step verification (an authenticator app code) for the signed-in
 *  user. Required at sign-in and when confirming approvals once turned on. */
export function TwoStepVerificationCard() {
  const { t } = useTranslation("settings");
  const [status, setStatus] = useState<MfaStatus | null>(null);
  const [enrollment, setEnrollment] = useState<MfaEnrollment | null>(null);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void mfaStatus().then(setStatus).catch(() => setStatus({ enabled: false, enrollmentPending: false }));
  }, []);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (cause) {
      setError(String(cause instanceof Error ? cause.message : cause));
    } finally {
      setBusy(false);
    }
  };

  if (!isTauri || !status) return null;

  return (
    <Section title={t("twoStep.title")} hint={t("twoStep.hint")}>
      <div className="space-y-3 text-[12px]">
        <p className="flex items-center gap-2 text-text">
          <ShieldCheck size={14} className={status.enabled ? "text-success" : "text-muted"} />
          {status.enabled ? t("twoStep.on") : t("twoStep.off")}
        </p>

        {!status.enabled && !enrollment && (
          <button type="button" disabled={busy} onClick={() => void run(async () => { setEnrollment(await mfaBeginEnrollment()); setCode(""); })}
            className="rounded-input bg-accent px-3 py-1.5 text-xs font-medium text-accent-fg hover:opacity-90 disabled:opacity-40">
            {t("twoStep.turnOn")}
          </button>
        )}

        {enrollment && !status.enabled && (
          <div className="space-y-2">
            <p className="text-muted">{t("twoStep.addToApp")}</p>
            <code className="block select-all break-all rounded-input border border-border bg-bg px-2 py-1.5 font-mono text-[12px] text-text">{enrollment.secret}</code>
            <p className="text-[11px] text-muted">{t("twoStep.uriLabel")}</p>
            <code className="block select-all break-all rounded-input border border-border bg-bg px-2 py-1.5 font-mono text-[10px] text-muted">{enrollment.otpauthUri}</code>
            <label className="block">
              <span className="mb-1 block text-[11px] text-muted">{t("twoStep.codeLabel")}</span>
              <input value={code} onChange={(e) => setCode(digitsOnly(e.target.value))} inputMode="numeric" autoComplete="one-time-code" className={inputClass} />
            </label>
            <button type="button" disabled={busy || code.length !== 6}
              onClick={() => void run(async () => { setStatus(await mfaConfirmEnrollment(code)); setEnrollment(null); setCode(""); })}
              className="rounded-input bg-accent px-3 py-1.5 text-xs font-medium text-accent-fg hover:opacity-90 disabled:opacity-40">
              {t("twoStep.confirm")}
            </button>
          </div>
        )}

        {status.enabled && (
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-[11px] text-muted">{t("twoStep.passwordLabel")}</span>
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" className={inputClass} />
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] text-muted">{t("twoStep.codeLabel")}</span>
              <input value={code} onChange={(e) => setCode(digitsOnly(e.target.value))} inputMode="numeric" autoComplete="one-time-code" className={inputClass} />
            </label>
            <button type="button" disabled={busy || !password || code.length !== 6}
              onClick={() => void run(async () => { setStatus(await mfaDisable(password, code)); setPassword(""); setCode(""); })}
              className="w-fit rounded-input border border-border px-3 py-1.5 text-xs text-text hover:bg-surface-2 disabled:opacity-40">
              {t("twoStep.turnOff")}
            </button>
          </div>
        )}

        {error && <p role="alert" className="text-[11px] text-error">{error}</p>}
      </div>
    </Section>
  );
}
