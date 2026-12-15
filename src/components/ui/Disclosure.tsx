import type { ReactNode } from "react";
import { t } from "../../lib/i18n";
export function Disclosure({
  children,
  label = t("uxMore"),
  className = "",
  open = false,
}: {
  children: ReactNode;
  label?: string;
  className?: string;
  open?: boolean;
}) {
  return (
    <details
      className={`progressive-details ${className}`}
      open={open || undefined}
    >
      <summary>{label}</summary>
      <div className="disclosure-content">{children}</div>
    </details>
  );
}
