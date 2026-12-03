/**
 * COUNCIL-01.001 (D-COUNCIL-01-1): the AI approval council's advisory recommendation for the
 * decision on screen. Read-only. It never approves, rejects or fills in the decision form.
 */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ApprovalCouncilReview } from "@formulab/shared";
import { councilRecommendation, listApprovalCouncilReviews } from "@/lib/approvalCouncil";
import { cn } from "@/lib/cn";

const VERDICT_TONE = {
  recommend_approve: "bg-success/10 text-success",
  recommend_reject: "bg-error/10 text-error",
  insufficient_evidence: "bg-warning/10 text-warning",
} as const;

export function CouncilRecommendationCard({ formulationId, versionId, targetStatus }: {
  formulationId: string;
  versionId: string | undefined;
  targetStatus: string;
}) {
  const { t } = useTranslation("session");
  const [reviews, setReviews] = useState<ApprovalCouncilReview[]>([]);

  useEffect(() => {
    let live = true;
    listApprovalCouncilReviews(formulationId).then((rows) => { if (live) setReviews(rows); }).catch(() => { if (live) setReviews([]); });
    return () => { live = false; };
  }, [formulationId]);

  const rec = versionId ? councilRecommendation(reviews, versionId, targetStatus) : null;

  return (
    <div className="mb-3 rounded-card border border-dashed border-border p-2.5" data-testid="council-recommendation">
      <h5 className="mb-1 text-[11px] font-medium text-text">{t("approval.council.heading")}</h5>
      <p className="mb-2 text-[10px] text-muted">{t("approval.council.notice")}</p>
      {!rec ? (
        <p className="text-[11px] text-muted">{t("approval.council.none")}</p>
      ) : (
        <>
          <p className={cn("mb-2 inline-block rounded px-1.5 py-0.5 text-[11px] font-medium", VERDICT_TONE[rec.verdict])} data-testid="council-verdict">
            {t(`approval.council.verdict.${rec.verdict}`)}
          </p>
          <ul className="space-y-1.5">
            {rec.members.map((m) => (
              <li key={m.id} className="text-[11px]">
                <span className="font-medium text-text">{t(`approval.council.member.${m.member}`)}</span>
                {" — "}
                <span className="text-muted">{t(`approval.council.verdict.${m.verdict}`)}</span>
                <ul className="ml-3 list-disc text-[10px] text-muted">
                  {m.reasons.map((r, i) => <li key={i}>{r}</li>)}
                </ul>
                {m.evidence.length > 0 && (
                  <p className="ml-3 text-[10px] text-muted">{t("approval.council.evidence")}: {m.evidence.join(", ")}</p>
                )}
              </li>
            ))}
          </ul>
          {rec.missing.length > 0 && (
            <p className="mt-1 text-[10px] text-warning">
              {t("approval.council.missing", { members: rec.missing.map((m) => t(`approval.council.member.${m}`)).join(", ") })}
            </p>
          )}
          <p className="mt-1 text-[10px] text-muted">{t("approval.council.reviewedAt", { time: rec.reviewedAt })}</p>
        </>
      )}
    </div>
  );
}
