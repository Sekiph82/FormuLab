import {
  APPROVAL_COUNCIL_MEMBERS,
  approvalCouncilReviewSchema,
  type ApprovalCouncilReview,
  type ApprovalCouncilMember,
  type ApprovalCouncilVerdict,
} from "@formulab/shared";
import { listRecords } from "./masterdata";

export type CouncilRecommendation = {
  verdict: ApprovalCouncilVerdict;
  /** Latest review per member, in council order. */
  members: ApprovalCouncilReview[];
  /** Members who have not reviewed this decision (missing stays missing). */
  missing: ApprovalCouncilMember[];
  reviewedAt: string;
};

/**
 * COUNCIL-01.001 (D-COUNCIL-01-1): the council's combined advisory recommendation for one decision.
 * Any member recommending rejection wins; a missing member or insufficient evidence means the
 * council cannot recommend approval. Advisory only — this never approves anything.
 */
export function councilRecommendation(
  reviews: ApprovalCouncilReview[],
  versionId: string,
  targetStatus: string,
): CouncilRecommendation | null {
  const latest = new Map<string, ApprovalCouncilReview>();
  for (const review of reviews) {
    if (review.versionId !== versionId || review.targetStatus !== targetStatus || !review.reviewer.userId.startsWith("ai:")) continue;
    const seen = latest.get(review.member);
    if (!seen || seen.reviewedAt < review.reviewedAt) latest.set(review.member, review);
  }
  if (latest.size === 0) return null;
  const members = APPROVAL_COUNCIL_MEMBERS.flatMap((member) => latest.get(member) ?? []);
  const missing = APPROVAL_COUNCIL_MEMBERS.filter((member) => !latest.has(member));
  const verdict: ApprovalCouncilVerdict = members.some((r) => r.verdict === "recommend_reject")
    ? "recommend_reject"
    : missing.length > 0 || members.some((r) => r.verdict === "insufficient_evidence")
      ? "insufficient_evidence"
      : "recommend_approve";
  const reviewedAt = members.map((r) => r.reviewedAt).sort().pop() ?? "";
  return { verdict, members, missing, reviewedAt };
}

export async function listApprovalCouncilReviews(formulationId: string): Promise<ApprovalCouncilReview[]> {
  const rows = await listRecords("approval_council_reviews");
  return rows.flatMap((row) => {
    const parsed = approvalCouncilReviewSchema.safeParse(row);
    return parsed.success && parsed.data.formulationId === formulationId ? [parsed.data] : [];
  });
}
