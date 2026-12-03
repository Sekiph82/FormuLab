import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Server } from "lucide-react";
import {
  serverClientConfigure,
  serverClientFlush,
  serverClientMigrate,
  serverClientMigrationRollback,
  serverClientReadErp,
  serverClientSignIn,
  serverClientSignInCompany,
  serverClientSignOut,
  serverClientStatus,
  type FlushReport,
  type MigrationReport,
  type ErpSyncStatus,
  type ServerClientStatus,
} from "@/lib/serverClient";
import { isTauri } from "@/lib/tauri";
import { Section } from "./Section";

const inputClass = "w-full rounded-input border border-border bg-bg px-2 py-1.5 text-[13px] text-text";
const buttonClass = "rounded-input bg-accent px-3 py-1.5 text-xs font-medium text-accent-fg hover:opacity-90 disabled:opacity-40";
const secondaryClass = "rounded-input border border-border px-3 py-1.5 text-xs text-text hover:bg-surface disabled:opacity-40";

/** ECO-02.006: connect this desktop to FormuLab Server. Submissions are queued here first and sent
 *  when the server can be reached; nothing queued is lost while offline. */
export function ServerConnectionCard() {
  const { t } = useTranslation("settings");
  const [status, setStatus] = useState<ServerClientStatus | null>(null);
  const [url, setUrl] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [report, setReport] = useState<FlushReport | null>(null);
  const [erp, setErp] = useState<{ status: ErpSyncStatus; source: "server" | "cache"; fetchedAt: number } | null>(null);
  const [migration, setMigration] = useState<{ report: MigrationReport; batchId?: string; undone?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void serverClientStatus()
      .then((s) => {
        setStatus(s);
        setUrl(s.serverUrl ?? "");
      })
      .catch(() => setStatus(null));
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

  useEffect(() => {
    if (!status?.signedIn) return;
    void Promise.resolve()
      .then(() => serverClientReadErp<ErpSyncStatus>("status"))
      .then((r) => setErp({ status: r.records, source: r.source, fetchedAt: r.fetchedAt }))
      .catch(() => setErp(null));
  }, [status?.signedIn]);

  if (!isTauri || !status) return null;
  const pending = status.outbox.filter((i) => i.state === "pending").length;

  return (
    <Section title={t("serverClient.title")} hint={t("serverClient.hint")}>
      <div className="space-y-3 text-[12px]">
        <label className="block space-y-1">
          <span className="text-muted">{t("serverClient.address")}</span>
          <div className="flex gap-2">
            <input className={inputClass} value={url} disabled={status.serverUrlLocked} placeholder="https://formulab.example.com" onChange={(e) => setUrl(e.target.value)} />
            <button type="button" className={secondaryClass} disabled={busy || status.serverUrlLocked || url === (status.serverUrl ?? "")}
              onClick={() => void run(async () => setStatus(await serverClientConfigure(url.trim() || null)))}>
              {t("serverClient.save")}
            </button>
          </div>
        </label>
        {status.serverUrlLocked && <p className="text-[11px] text-muted">{t("serverClient.locked")}</p>}
        <p className="text-[11px] text-muted">
          {t("serverClient.device", { id: status.deviceId, version: status.clientVersion })}
        </p>

        {status.serverUrl && status.signedIn && status.user && (
          <p className="flex items-center gap-2 text-text">
            <Server size={14} className="text-success" />
            {t("serverClient.signedInAs", { name: status.user.displayName, role: status.user.role, company: status.user.companyId })}
            <button type="button" className={secondaryClass} disabled={busy} onClick={() => void run(async () => setStatus(await serverClientSignOut()))}>
              {t("serverClient.signOut")}
            </button>
          </p>
        )}

        {status.serverUrl && !status.signedIn && (
          <form className="space-y-2" onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              setStatus(await serverClientSignIn(username, password));
              setPassword("");
            });
          }}>
            {status.user && <p className="text-warning">{t("serverClient.signInAgain")}</p>}
            <button type="button" className={buttonClass} disabled={busy} onClick={() => void run(async () => setStatus(await serverClientSignInCompany()))}>
              {t("serverClient.signInCompany")}
            </button>
            <p className="text-[11px] text-muted">{t("serverClient.orServerAccount")}</p>
            <input className={inputClass} autoComplete="username" placeholder={t("serverClient.username")} value={username} onChange={(e) => setUsername(e.target.value)} />
            <input className={inputClass} type="password" autoComplete="current-password" placeholder={t("serverClient.password")} value={password} onChange={(e) => setPassword(e.target.value)} />
            <button type="submit" className={buttonClass} disabled={busy || !username || !password}>{t("serverClient.signIn")}</button>
          </form>
        )}

        {status.outbox.length > 0 && (
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-muted">{t("serverClient.outbox", { pending })}</span>
              <button type="button" className={secondaryClass} disabled={busy || pending === 0 || !status.signedIn}
                onClick={() => void run(async () => {
                  setReport(await serverClientFlush());
                  setStatus(await serverClientStatus());
                })}>
                {t("serverClient.sendNow")}
              </button>
            </div>
            <ul className="max-h-48 space-y-1 overflow-auto">
              {status.outbox.slice(0, 20).map((item) => (
                <li key={item.id} className="rounded-input border border-border px-2 py-1">
                  <span className="font-mono">{item.kind}</span> · {t(`serverClient.state.${item.state}`)}
                  {item.attempts > 0 && item.state === "pending" && <> · {t("serverClient.attempts", { count: item.attempts })}</>}
                  {item.lastError && <p className={item.state === "rejected" ? "text-danger" : item.state === "conflict" ? "text-warning" : "text-muted"}>{item.lastError}</p>}
                </li>
              ))}
            </ul>
          </div>
        )}
        {status.signedIn && erp && (
          <div className="space-y-1 border-t border-border pt-3">
            <p className="font-medium text-text">{t("serverClient.erp.title")}</p>
            {!erp.status.configured && <p className="text-muted">{t("serverClient.erp.notConfigured")}</p>}
            {erp.status.configured && (
              <>
                <p className="text-muted">
                  {erp.status.state?.last_success_at
                    ? t("serverClient.erp.lastSync", { at: new Date(erp.status.state.last_success_at).toLocaleString() })
                    : t("serverClient.erp.never")}
                </p>
                {(erp.status.entities ?? []).length > 0 && (
                  <p className="text-text">{(erp.status.entities ?? []).map((e) => `${e.entity}: ${e.active}`).join(" · ")}</p>
                )}
                {erp.status.state?.last_error && <p className="text-danger">{t("serverClient.erp.error", { error: erp.status.state.last_error })}</p>}
              </>
            )}
            {erp.source === "cache" && <p className="text-warning">{t("serverClient.erp.offline", { at: new Date(erp.fetchedAt * 1000).toLocaleString() })}</p>}
          </div>
        )}

        {status.serverUrl && status.signedIn && (
          <div className="space-y-2 border-t border-border pt-3">
            <p className="font-medium text-text">{t("serverClient.migrate.title")}</p>
            <p className="text-muted">{t("serverClient.migrate.hint")}</p>
            <div className="flex gap-2">
              <button type="button" className={secondaryClass} disabled={busy}
                onClick={() => void run(async () => setMigration({ report: (await serverClientMigrate(true)).report }))}>
                {t("serverClient.migrate.check")}
              </button>
              <button type="button" className={buttonClass}
                disabled={busy || !migration || migration.batchId !== undefined || migration.report.invalid.length > 0 || migration.report.create + migration.report.users.create.length === 0}
                onClick={() => void run(async () => {
                  const done = await serverClientMigrate(false);
                  setMigration({ report: done.report, batchId: done.batchId });
                })}>
                {t("serverClient.migrate.move")}
              </button>
              {migration?.batchId && !migration.undone && (
                <button type="button" className={secondaryClass} disabled={busy}
                  onClick={() => void run(async () => {
                    const r = await serverClientMigrationRollback(migration.batchId!);
                    setMigration({ ...migration, undone: t("serverClient.migrate.undone", { removed: r.removed, kept: r.keptChanged.length, users: r.deactivatedUsers }) });
                  })}>
                  {t("serverClient.migrate.undo")}
                </button>
              )}
            </div>
            {migration && (
              <div className="space-y-1">
                <p className="text-text">
                  {t("serverClient.migrate.summary", {
                    create: migration.report.create, unchanged: migration.report.unchanged, conflicts: migration.report.conflicts.length,
                    invalid: migration.report.invalid.length, usersCreate: migration.report.users.create.length, usersExisting: migration.report.users.existing.length,
                  })}
                </p>
                {migration.report.invalid.slice(0, 10).map((i) => <p key={`${i.kind}-${i.index}`} className="text-danger">{i.reason}</p>)}
                {migration.report.conflicts.length > 0 && (
                  <p className="text-warning">{t("serverClient.migrate.conflicts", { list: migration.report.conflicts.slice(0, 10).map((c) => `${c.collection}/${c.key}`).join(", ") })}</p>
                )}
                {migration.batchId && <p className="text-success">{t("serverClient.migrate.done", { id: migration.batchId })}</p>}
                {migration.undone && <p className="text-muted">{migration.undone}</p>}
              </div>
            )}
          </div>
        )}
        {report && <p className="text-muted">{t("serverClient.flushResult", { ...report })}</p>}
        {error && <p role="alert" className="text-danger">{error}</p>}
      </div>
    </Section>
  );
}
