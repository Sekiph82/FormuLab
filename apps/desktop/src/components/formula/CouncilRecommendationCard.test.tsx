/** COUNCIL-01.001 — the AI council's recommendation is advisory: shown, combined, never an approval. */
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ApprovalCouncilReview } from "@formulab/shared";
import { councilRecommendation } from "@/lib/approvalCouncil";
import { CouncilRecommendationCard } from "./CouncilRecommendationCard";

const rows: { current: unknown[] } = { current: [] };
vi.mock("@/lib/masterdata", () => ({ listRecords: async () => rows.current }));

function review(member: ApprovalCouncilReview["member"], verdict: ApprovalCouncilReview["verdict"], extra: Partial<ApprovalCouncilReview> = {}): ApprovalCouncilReview {
  return {
    schemaVersion: "1.0", id: `r-${member}-${verdict}`, code: `r-${member}-${verdict}`, formulationId: "f1", versionId: "v1",
    targetStatus: "pilot_approved", member, verdict, reasons: [`${member} reason`], evidence: [],
    reviewer: { userId: `ai:claude-council/${member}`, displayName: "Claude council (AI review, advisory)" },
    reviewedAt: "2026-12-04T10:00:00Z", ...extra,
  };
}
const ALL = ["formulation_chemistry", "safety_regulatory", "quality_laboratory", "cost_supply"] as const;

describe("councilRecommendation", () => {
  it("recommends approval only when every member does", () => {
    expect(councilRecommendation(ALL.map((m) => review(m, "recommend_approve")), "v1", "pilot_approved")?.verdict).toBe("recommend_approve");
  });
  it("a missing member means not enough evidence; any rejection wins", () => {
    const three = ALL.slice(0, 3).map((m) => review(m, "recommend_approve"));
    expect(councilRecommendation(three, "v1", "pilot_approved")).toMatchObject({ verdict: "insufficient_evidence", missing: ["cost_supply"] });
    expect(councilRecommendation([...three, review("cost_supply", "recommend_reject")], "v1", "pilot_approved")?.verdict).toBe("recommend_reject");
  });
  it("uses each member's latest review and ignores other versions, statuses and non-AI reviewers", () => {
    const reviews = [
      ...ALL.map((m) => review(m, "recommend_approve")),
      review("cost_supply", "recommend_reject", { reviewedAt: "2026-12-04T09:00:00Z" }),
      review("safety_regulatory", "recommend_reject", { versionId: "v2" }),
      review("safety_regulatory", "recommend_reject", { targetStatus: "production_approved" }),
      review("quality_laboratory", "recommend_reject", { reviewer: { userId: "owner", displayName: "advisory" }, reviewedAt: "2026-12-05T00:00:00Z" }),
    ];
    expect(councilRecommendation(reviews, "v1", "pilot_approved")?.verdict).toBe("recommend_approve");
    expect(councilRecommendation(reviews, "v3", "pilot_approved")).toBeNull();
  });
});

describe("CouncilRecommendationCard", () => {
  it("shows the combined verdict, each member's reasons and the advisory notice", async () => {
    rows.current = [review("formulation_chemistry", "recommend_approve"), review("safety_regulatory", "recommend_reject"), { junk: true }];
    render(<CouncilRecommendationCard formulationId="f1" versionId="v1" targetStatus="pilot_approved" />);
    expect(await screen.findByTestId("council-verdict")).toHaveTextContent("Recommends rejection");
    expect(screen.getByText("safety_regulatory reason")).toBeInTheDocument();
    expect(screen.getByText(/Advisory only/)).toBeInTheDocument();
    expect(screen.getByText(/Not reviewed: Quality and laboratory, Cost and supply/)).toBeInTheDocument();
  });
  it("says so when the council has not reviewed the decision", async () => {
    rows.current = [];
    render(<CouncilRecommendationCard formulationId="f1" versionId="v1" targetStatus="production_approved" />);
    expect(await screen.findByText(/has not reviewed this version/)).toBeInTheDocument();
  });
});
