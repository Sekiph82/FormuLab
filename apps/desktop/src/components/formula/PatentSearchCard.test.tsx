/** ECO-01.014 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { PatentSearchCard } from "./PatentSearchCard";

const searchPatents = vi.fn();
vi.mock("@/lib/patents", () => ({ searchPatents: (q: string) => searchPatents(q) }));
vi.mock("@/lib/tauri", () => ({ openExternal: vi.fn() }));

describe("PatentSearchCard", () => {
  it("searches, lists hits with the legal notice, and adds a hit once", async () => {
    searchPatents.mockResolvedValue([
      { id: "WO2011117023", title: "SHAMPOO", inventors: "MURRAY A", publicationDate: "2011-02-14", url: "https://europepmc.org/article/PAT/WO2011117023" },
      { id: "KR20090099163", title: "BLACK MUD SHAMPOO", url: "https://europepmc.org/article/PAT/KR20090099163" },
    ]);
    const onAdd = vi.fn().mockResolvedValue(undefined);
    render(<PatentSearchCard onAdd={onAdd} addedIds={["KR20090099163"]} />);
    const user = userEvent.setup();
    await user.click(screen.getByText(/Patent search/));
    await user.type(screen.getByLabelText(/Ingredients, function or product type/), "shampoo");
    await user.click(screen.getByRole("button", { name: "Search" }));
    expect(searchPatents).toHaveBeenCalledWith("shampoo");
    expect(await screen.findByText("SHAMPOO")).toBeInTheDocument();
    expect(screen.getByText(/Not a freedom-to-operate, validity or infringement opinion/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Added" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Add as evidence" }));
    expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ id: "WO2011117023" }), "shampoo");
  });
});
