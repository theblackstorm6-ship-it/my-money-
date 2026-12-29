import { t as tr } from "../i18n";
export function creditError(
  message: string,
  code?: string,
): string | undefined {
  if (/fetch|network|timeout|connection/i.test(message))
    return tr("ccUnconfirmed");
  const keys: Record<string, string> = {
    RS_OVERLAP: "rsOverlap",
    RS_STALE: "rsStale",
    RS_INVALID: "rsInvalid",
    RS_PROTECTED: "rsNoEligible",
    RS_UNAVAILABLE: "rsNoEligible",
    RS_NO_CHANGES: "rsNoChanges",
    RS_CARD: "ccUnavailable",
    PA_PAYMENT_CORRECTION: "paPaymentCorrection",
    PA_BEFORE_PURCHASE: "paBeforePurchase",
    CW_STALE: "ccStale",
    CW_UNAVAILABLE: "ccUnavailable",
    CW_FUTURE: "ccFuture",
    CW_AMOUNT: "ccAmountError",
    CW_ACCOUNT: "ccAccountError",
    CW_OPENING_AMOUNT: "ccOpeningAmount",
    CW_TITLE: "ccTitleError",
    CW_PERIODS: "ccPeriodsError",
    CW_DUE: "ccDueError",
    CW_FEES: "ccFeesError",
    CW_REFUND: "ccRefundError",
    CW_STATEMENT: "ccStatementError",
    CW_OVERLAP: "ccOverlapError",
    CW_CLOSED_DATE: "ccClosedDateError",
    CW_AUDIT_EVENT: "ccAuditError",
    CW_CONFIRM: "ccConfirmError",
    CW_ALREADY_SETTLED: "ccSettledError",
    CW_ALLOCATION: "ccAllocationError",
    CW_NOTES: "ccNotesError",
    CW_CATEGORY: "ccCategoryError",
    CW_INVALID: "ccInvalidError",
  };
  for (const [token, key] of Object.entries(keys))
    if (message.includes(token)) return tr(key as Parameters<typeof tr>[0]);
  if (/Insufficient.*credit/i.test(message)) return tr("ccCreditError");
  if (message.includes("Invalid installment schedule"))
    return tr("ccScheduleAmountError");
  if (message.includes("Payment exceeds outstanding"))
    return tr("ccOverpayError");
  if (message.includes("dependent refunds"))
    return tr("ccDependentRefundError");
  if (message.includes("paid or prior overdue")) return tr("ccHistoryError");
  if (code === "23505") return tr("ccDuplicateError");
  if (code?.startsWith("22") || code?.startsWith("23"))
    return tr("ccInvalidError");
  return undefined;
}
