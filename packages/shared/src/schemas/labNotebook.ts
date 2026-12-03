/**
 * ECO-01.016 — electronic lab notebook (ELN). Distinct from the Jupyter "Notebook" feature.
 *
 * Every save is a new revision row (append-only). The desktop backend assigns the revision number,
 * author, time and content digest; only the author may revise; once a revision is locked nothing may
 * follow it, and a correction is a new entry that amends the locked one. A review is bound by the
 * backend to the stored locked revision and its digest, and the reviewer cannot be the author.
 */
import { z } from "zod";
import { attachmentReferenceSchema } from "./testDefinitions";

export const labNotebookEntrySchema = z.object({
  schemaVersion: z.literal("1.0"),
  id: z.string().min(1),
  entryId: z.string().min(1),
  revision: z.number().int().positive().optional(),
  title: z.string().min(1),
  body: z.string(),
  status: z.enum(["draft", "locked"]),
  formulationId: z.string().optional(),
  versionId: z.string().optional(),
  trialId: z.string().optional(),
  sampleCode: z.string().optional(),
  attachments: z.array(attachmentReferenceSchema).optional(),
  amendsEntryId: z.string().optional(),
  authorId: z.string().optional(),
  createdAt: z.string().optional(),
  lockedAt: z.string().optional(),
  contentDigest: z.string().optional(),
});
export type LabNotebookEntry = z.infer<typeof labNotebookEntrySchema>;

export const labNotebookReviewSchema = z.object({
  schemaVersion: z.literal("1.0"),
  id: z.string().min(1),
  entryId: z.string().min(1),
  revision: z.number().int().positive().optional(),
  contentDigest: z.string().optional(),
  decision: z.enum(["approved", "returned"]),
  comment: z.string().min(1),
  reviewerId: z.string().optional(),
  reviewerRole: z.string().optional(),
  reviewedAt: z.string().optional(),
});
export type LabNotebookReview = z.infer<typeof labNotebookReviewSchema>;
