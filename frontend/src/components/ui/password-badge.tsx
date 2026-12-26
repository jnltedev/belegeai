"use client";

import { Lock } from "lucide-react";
import { useTranslation } from "@/lib/i18n/client";

export function PasswordBadge() {
  const { t } = useTranslation();
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded border border-border bg-surface-2 px-1.5 py-0.5 text-[10px] font-medium text-muted">
      <Lock className="h-2.5 w-2.5" strokeWidth={2} />
      {t("passwordBadge.label")}
    </span>
  );
}
