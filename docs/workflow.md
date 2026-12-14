# Transition matrix

The server selects the next state. Clients submit version, confirmation and action-specific fields. Every mutation locks the application row, checks scope and version, writes related records and appends history in one transaction. A stale version or incompatible same-role action returns 409. A role mismatch returns 403. A failed prerequisite returns 422.

| From | Actor and action | Gate | To |
|---|---|---|---|
| DOCUMENT_VERIFICATION | Taluka confirm-verification | All configured document checks verified, holding/category/area pass, explicit manual review | PRE_SANCTION_PENDING |
| PRE_SANCTION_PENDING | Taluka pre-sanction | Nonempty remarks, snapshot and deadline | AWAITING_INSTALLATION |
| AWAITING_INSTALLATION | Taluka simulates submit-installation | Demo enabled | INVOICE_VERIFICATION |
| INVOICE_VERIFICATION | Taluka verify-invoice | Invoice document verified, positive amount within estimate, date in window, dealer, number, matching area and active local field officer | FIELD_INSPECTION_PENDING |
| FIELD_INSPECTION_PENDING | Assigned field officer start | Current assignment | FIELD_INSPECTION_IN_PROGRESS |
| FIELD_INSPECTION_IN_PROGRESS | Field draft or upload | Valid question keys or image | Same |
| FIELD_INSPECTION_IN_PROGRESS | Field submit | Complete answers including explicitly unknown, visit date between invoice and today, confirmed report | RECOMMENDATION_PENDING |
| RECOMMENDATION_PENDING | Taluka recommend | Completed clear inspection, verified invoice and checks, calculation | FINAL_REVIEW |
| FINAL_REVIEW | District approve | Recheck prerequisites and recommendation amount | APPROVED |
| FINAL_REVIEW | District reject | Reason | REJECTED |
| Document, pre-sanction, invoice or recommendation | Taluka return | Reason and available target | RETURNED |
| FINAL_REVIEW | District return | Reason and target | RETURNED |
| RETURNED | Taluka simulates resubmit | Demo enabled | Selected correction stage |

Targets are document review, invoice review, inspection pending or recommendation, limited to previously reached stages. Corrections invalidate downstream current records. Prior events remain. For a late invoice return to document review to restart the illustrative process. A negative inspection must be resolved by returning for inspection. These are demo policies. Approved and rejected cases have no mutation actions. No AI transition exists.

## API

FastAPI exposes the interactive contract at /docs. Browser calls use /api/v1 with a same-origin proxy. Core endpoints are /auth/login, /auth/refresh, /auth/me, /auth/logout, /dashboard/summary, /dashboard/priority-queue, /dashboard/recent-activity, /applications and /applications/{ref}. Use GET subpaths available-actions, history, documents and inspection. POST the action in the table to /applications/{ref}/{action}. For the two simulated events prepend /demo to that path. Assignment is atomic with invoice verification. Decisions use separate approve, reject and return actions. PATCH /documents/{uuid}/verification updates the human review. Multipart document and inspection/photos uploads use query parameter version. Authorized previews are served directly with no-store. Document changes invalidate cached suggestions through the application version.

Priority is an internal work queue. Only actionable records appear. Days since last stage change contribute one point each. Installation due within five days or overdue adds 100, a return adds 60, an assigned pending inspection adds five. Ten days waiting, an imminent deadline or return flags attention. Dashboard counts cover all scoped records. None of these scores determine selection or entitlement.

## Configuration and intake

Migration 003 adds location availability, account preferences, and version checks for updates. Location availability controls new applications and account placement. Existing cases and assignments remain accessible under their existing jurisdiction rules. Administrators can publish scheme versions with a source URL, subsidy parameters, evidence checklists, stage labels, and priority thresholds. Rule values in seed data remain illustrative. Existing cases retain their original rule version. Taluka Officers choose a scheme version when recording a new case in their taluka and can upload the required documents from the case screen.

The case API supplies progress and permitted actions. The server still enforces the transition table above. Officers can save a language and opt in or out of urgent work reminders on their dashboard. Reminders reflect current actionable cases and scheme thresholds.
