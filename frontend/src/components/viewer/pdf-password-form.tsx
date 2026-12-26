"use client";

import { useState } from "react";
import { Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { useTranslation } from "@/lib/i18n/client";

interface PdfPasswordFormProps {
  wrongPassword: boolean;
  /// Whether the text will be read as well, which the user should know
  /// before handing over the password.
  willAnalyse: boolean;
  downloadUrl: string;
  onSubmit: (password: string) => void;
}

export function PdfPasswordForm({ wrongPassword, willAnalyse, downloadUrl, onSubmit }: PdfPasswordFormProps) {
  const { t } = useTranslation();
  const [password, setPassword] = useState("");

  return (
    <div className="flex h-full flex-col items-center justify-center p-6">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit(password);
        }}
        className="flex w-full max-w-xs flex-col gap-3"
      >
        <div className="flex flex-col items-center gap-2 text-center">
          <Lock className="h-6 w-6 text-muted" strokeWidth={1.75} />
          <p className="text-sm font-medium text-foreground">{t("pdfPassword.title")}</p>
          <p className="text-xs text-muted">{t(willAnalyse ? "pdfPassword.hintAnalyse" : "pdfPassword.hintView")}</p>
        </div>
        <div>
          <Label htmlFor="pdf-password">{t("pdfPassword.label")}</Label>
          <Input
            id="pdf-password"
            type="password"
            required
            maxLength={200}
            // Keeps the browser from offering the password for this site.
            autoComplete="off"
            aria-invalid={wrongPassword}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {wrongPassword && (
            <p role="alert" className="mt-1.5 text-xs text-danger">
              {t("pdfPassword.wrong")}
            </p>
          )}
        </div>
        <Button type="submit">{t("pdfPassword.submit")}</Button>
        <a href={downloadUrl} className="text-center text-xs font-medium text-accent hover:underline">
          {t("pdfViewer.downloadOriginal")}
        </a>
      </form>
    </div>
  );
}
