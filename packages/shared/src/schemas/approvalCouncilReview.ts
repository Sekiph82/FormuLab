import { z } from "zod";

/**
 * COUNCIL-01.001 (owner decision D-COUNCIL-01-1): one advisory review by one member of the AI
 * approval council on one approval decision of one formulation version. Advisory only: it never
 * approves, rejects or verifies anything, and the reviewer is always an "ai:" identity, so a
 * council record can never carry a person's name.
 */
export const APPROVAL_COUNCIL_MEMBERS = [
  "formulation_chemistry",
  "safety_regulatory",
  "quality_laboratory",
  "cost_supply",
] as const;

export const approvalCouncilReviewSchema = z.object({
  schemaVersion: z.literal("1.0"),
  id: z.string().trim().min(1),
  code: z.string().trim().min(1),
  formulationId: z.string().trim().min(1),
  versionId: z.string().trim().min(1),
  targetStatus: z.enum(["pilot_approved", "production_approved"]),
  member: z.enum(APPROVAL_COUNCIL_MEMBERS),
  verdict: z.enum(["recommend_approve", "recommend_reject", "insufficient_evidence"]),
  reasons: z.array(z.string().trim().min(1).max(2_000)).min(1).max(20),
  evidence: z.array(z.string().trim().min(1).max(500)).max(50),
  reviewer: z.object({
    userId: z.string().trim().regex(/^ai:/, "Council reviewers are AI identities only.").max(160),
    displayName: z.string().trim().regex(/advisory/i, "Council reviewers are labelled advisory.").max(160),
  }).strict(),
  reviewedAt: z.string().datetime({ offset: true }),
}).strict();

export type ApprovalCouncilReview = z.infer<typeof approvalCouncilReviewSchema>;
export type ApprovalCouncilMember = (typeof APPROVAL_COUNCIL_MEMBERS)[number];
export type ApprovalCouncilVerdict = ApprovalCouncilReview["verdict"];
