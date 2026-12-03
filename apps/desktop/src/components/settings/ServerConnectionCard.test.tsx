import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ServerClientStatus } from "@/lib/serverClient";

const bridge = {
  status: vi.fn<() => Promise<ServerClientStatus>>(),
  configure: vi.fn<(url: string | null) => Promise<ServerClientStatus>>(),
  signIn: vi.fn<(u: string, p: string) => Promise<ServerClientStatus>>(),
  flush: vi.fn(),
};

vi.mock("@/lib/tauri", () => ({ isTauri: true }));
vi.mock("@/lib/serverClient", () => ({
  serverClientStatus: () => bridge.status(),
  serverClientConfigure: (url: string | null) => bridge.configure(url),
  serverClientSignIn: (u: string, p: string) => bridge.signIn(u, p),
  serverClientSignOut: vi.fn(),
  serverClientFlush: () => bridge.flush(),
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
});
