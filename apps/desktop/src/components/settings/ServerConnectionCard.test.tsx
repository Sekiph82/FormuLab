import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ServerClientStatus } from "@/lib/serverClient";

const bridge = {
  status: vi.fn<() => Promise<ServerClientStatus>>(),
  configure: vi.fn<(url: string | null) => Promise<ServerClientStatus>>(),
  signIn: vi.fn<(u: string, p: string) => Promise<ServerClientStatus>>(),
  flush: vi.fn(),
  migrate: vi.fn(),
  rollback: vi.fn(),
  erp: vi.fn(),
  company: vi.fn(),
};

vi.mock("@/lib/tauri", () => ({ isTauri: true }));
vi.mock("@/lib/serverClient", () => ({
  serverClientStatus: () => bridge.status(),
  serverClientConfigure: (url: string | null) => bridge.configure(url),
  serverClientSignIn: (u: string, p: string) => bridge.signIn(u, p),
  serverClientSignOut: vi.fn(),
  serverClientFlush: () => bridge.flush(),
  serverClientMigrate: (dryRun: boolean) => bridge.migrate(dryRun),
  serverClientMigrationRollback: (id: string) => bridge.rollback(id),
  serverClientReadErp: (entity: string) => bridge.erp(entity),
  serverClientSignInCompany: () => bridge.company(),
}));

import { ServerConnectionCard } from "./ServerConnectionCard";

const base: ServerClientStatus = { serverUrl: null, deviceId: "dev_abc", clientVersion: "formulab/0.1.0", user: null, signedIn: false, outbox: [] };
const user = { id: "usr_1", companyId: "co-a", username: "ana", displayName: "Ana", role: "researcher" };

beforeEach(() => {
  for (const f of Object.values(bridge)) f.mockReset();
});

describe("ServerConnectionCard (ECO-02.006)", () => {
  it("saves the server address, then signs in without keeping the password in the form", async () => {
    bridge.status.mockResolvedValue(base);
    bridge.configure.mockResolvedValue({ ...base, serverUrl: "https://fl.example.com" });
    bridge.signIn.mockResolvedValue({ ...base, serverUrl: "https://fl.example.com", user, signedIn: true });
    render(<ServerConnectionCard />);
    expect(await screen.findByText(/dev_abc/)).toBeInTheDocument();
    await userEvent.type(screen.getByPlaceholderText("https://formulab.example.com"), "https://fl.example.com");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(bridge.configure).toHaveBeenCalledWith("https://fl.example.com");
    await userEvent.type(await screen.findByPlaceholderText("Server username"), "ana");
    await userEvent.type(screen.getByPlaceholderText("Server password"), "pw-1234567890");
    await userEvent.click(screen.getByRole("button", { name: "Sign in to the server" }));
    expect(bridge.signIn).toHaveBeenCalledWith("ana", "pw-1234567890");
    expect(await screen.findByText(/Signed in as Ana/)).toBeInTheDocument();
  });

  it("shows queued items, a server refusal with its reason, and asks to sign in again after expiry", async () => {
    bridge.status.mockResolvedValue({
      ...base,
      serverUrl: "https://fl.example.com",
      user,
      signedIn: false,
      outbox: [
        { id: 2, idempotencyKey: "ob_2", owner: "o", kind: "optimize.advanced", state: "rejected", attempts: 0, nextAttemptAt: 0, lastError: "The job input does not match its contract.", response: null, createdAt: 0 },
        { id: 1, idempotencyKey: "ob_1", owner: "o", kind: "optimize.advanced", state: "pending", attempts: 2, nextAttemptAt: 0, lastError: "the server could not be reached", response: null, createdAt: 0 },
      ],
    });
    render(<ServerConnectionCard />);
    expect(await screen.findByText("Queued for the server: 1 waiting")).toBeInTheDocument();
    expect(screen.getByText("The job input does not match its contract.")).toBeInTheDocument();
    expect(screen.getByText(/2 attempts/)).toBeInTheDocument();
    expect(screen.getByText(/sign-in has ended/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "Send now" })).toBeDisabled());
  });

  it("checks before moving local data, then moves and can undo (ECO-02.008)", async () => {
    bridge.status.mockResolvedValue({ ...base, serverUrl: "https://fl.example.com", user, signedIn: true });
    const report = { create: 2, unchanged: 1, conflicts: [{ collection: "materials", key: "M-3" }], invalid: [], byCollection: {}, users: { create: ["lab1"], existing: [] } };
    bridge.migrate.mockImplementation(async (dryRun: boolean) => (dryRun ? { dryRun, report } : { dryRun, report, batchId: "11111111-2222-4333-8444-555555555555" }));
    bridge.rollback.mockResolvedValue({ removed: 2, keptChanged: [], deactivatedUsers: 1 });
    render(<ServerConnectionCard />);
    const move = await screen.findByRole("button", { name: "Move to server" });
    expect(move).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Check" }));
    expect(bridge.migrate).toHaveBeenCalledWith(true);
    expect(await screen.findByText(/2 new records, 1 already on the server, 1 different/)).toBeInTheDocument();
    expect(screen.getByText(/not overwritten: materials\/M-3/)).toBeInTheDocument();
    await userEvent.click(move);
    expect(bridge.migrate).toHaveBeenLastCalledWith(false);
    expect(await screen.findByText(/This computer's data was not changed/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Undo the move" }));
    expect(bridge.rollback).toHaveBeenCalledWith("11111111-2222-4333-8444-555555555555");
    expect(await screen.findByText(/Undone: 2 records removed, 0 kept/)).toBeInTheDocument();
  });

  it("does not offer to move a batch the server reported as invalid", async () => {
    bridge.status.mockResolvedValue({ ...base, serverUrl: "https://fl.example.com", user, signedIn: true });
    bridge.migrate.mockResolvedValue({ dryRun: true, report: { create: 1, unchanged: 0, conflicts: [], invalid: [{ index: 0, kind: "record", reason: "a materials record has no code or id" }], byCollection: {}, users: { create: [], existing: [] } } });
    render(<ServerConnectionCard />);
    await userEvent.click(await screen.findByRole("button", { name: "Check" }));
    expect(await screen.findByText("a materials record has no code or id")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Move to server" })).toBeDisabled();
  });

  it("shows the ERP synchronization state and labels an offline copy (ECO-03.003)", async () => {
    bridge.status.mockResolvedValue({ ...base, serverUrl: "https://fl.example.com", user, signedIn: true });
    bridge.erp.mockResolvedValue({
      source: "cache", fetchedAt: 1_700_000_000,
      records: { configured: true, state: { erp_company_id: "x", last_sequence: 7, last_success_at: "2026-12-03T09:00:00Z", last_error: "change feed: ERP answered 503", last_error_at: null }, entities: [{ entity: "material", active: 2, tombstoned: 1 }, { entity: "supplier_price", active: 1, tombstoned: 0 }] },
    });
    render(<ServerConnectionCard />);
    expect(await screen.findByText("material: 2 · supplier_price: 1")).toBeInTheDocument();
    expect(bridge.erp).toHaveBeenCalledWith("status");
    expect(screen.getByText(/Last ERP synchronization error: change feed: ERP answered 503/)).toBeInTheDocument();
    expect(screen.getByText(/Offline copy from/)).toBeInTheDocument();
  });

  it("offers company sign-in and shows its refusal (ECO-03.002)", async () => {
    bridge.status.mockResolvedValue({ ...base, serverUrl: "https://fl.example.com" });
    bridge.company.mockRejectedValue(new Error("Your company account is not linked to a FormuLab account on this server. Ask an administrator to link it."));
    render(<ServerConnectionCard />);
    await userEvent.click(await screen.findByRole("button", { name: "Sign in with your company account" }));
    expect(bridge.company).toHaveBeenCalled();
    expect(await screen.findByRole("alert")).toHaveTextContent(/not linked to a FormuLab account/);
  });
});
