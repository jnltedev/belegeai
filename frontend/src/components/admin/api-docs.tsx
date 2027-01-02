import { Fragment } from "react";
import Link from "next/link";
import { Card } from "@/components/ui/card";
import { translate } from "@/lib/i18n/dictionaries";
import type { Locale } from "@/lib/i18n/locale";

function CodeBlock({ children }: { children: string }) {
  return (
    <pre className="mt-2 overflow-x-auto rounded-lg border border-border bg-surface-2 px-3 py-2.5 font-mono text-xs text-foreground">
      {children}
    </pre>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card className="p-5">
      <h2 className="text-sm font-semibold text-foreground">{title}</h2>
      <div className="mt-3 flex flex-col gap-3 text-sm text-muted">{children}</div>
    </Card>
  );
}

const CURL_EXAMPLE = `curl -X POST https://<deine-domain>/api/v1/documents \\
  -H "Authorization: Bearer <dein-api-key>" \\
  -F "file=@rechnung.pdf"`;

const RESPONSE_EXAMPLE = `{
  "document": {
    "id": "5f2c...",
    "title": "Telekom Deutschland GmbH, 03.08.2026, 49,94 EUR",
    "reviewStatus": "pending",
    "passwordProtected": false,
    "duplicateOf": null
  },
  "attachments": []
}`;

const SEARCH_EXAMPLE = `curl -G https://<deine-domain>/api/v1/documents \\
  -H "Authorization: Bearer <dein-api-key>" \\
  --data-urlencode "q=telekom rechnung" \\
  --data-urlencode "addedFrom=2026-01-01"`;

const SEARCH_RESPONSE_EXAMPLE = `{
  "documents": [
    {
      "id": "5f2c...",
      "title": "Telekom August",
      "documentType": "Rechnung",
      "tags": ["Internet"],
      "metadata": { "sender": "Telekom", "date": "2026-08-03" },
      "mimetype": "application/pdf",
      "fileSizeBytes": 84213,
      "passwordProtected": false,
      "reviewStatus": "confirmed",
      "duplicateOf": null,
      "source": "manual",
      "unread": true,
      "createdAt": "2026-08-04T09:12:00.000Z"
    }
  ],
  "total": 1,
  "page": 1,
  "pageSize": 20
}`;

const UNREAD_EXAMPLE = `curl -G https://<deine-domain>/api/v1/documents \\
  -H "Authorization: Bearer <dein-api-key>" \\
  --data-urlencode "unread=true" \\
  --data-urlencode "status=all" \\
  --data-urlencode "sort=added"`;

const MARK_READ_EXAMPLE = `curl -X POST https://<deine-domain>/api/v1/documents/read \\
  -H "Authorization: Bearer <dein-api-key>" \\
  -H "Content-Type: application/json" \\
  -d '{"ids": ["<id>"]}'`;

const MARK_ALL_READ_EXAMPLE = `curl -X POST https://<deine-domain>/api/v1/documents/read \\
  -H "Authorization: Bearer <dein-api-key>" \\
  -H "Content-Type: application/json" \\
  -d '{"all": true}'

{ "marked": 1482 }`;

const QUEUE_EXAMPLE = `curl -G https://<deine-domain>/api/v1/documents \\
  -H "Authorization: Bearer <dein-api-key>" \\
  --data-urlencode "status=all" \\
  --data-urlencode "sha256=$(shasum -a 256 rechnung.pdf | cut -c1-64)"`;

const CONFIRM_EXAMPLE = `curl -X POST https://<deine-domain>/api/v1/documents/<id>/confirm \\
  -H "Authorization: Bearer <dein-api-key>"`;

const CONFIRM_RESPONSE_EXAMPLE = `{
  "document": {
    "id": "5f2c...",
    "title": "Telekom August",
    "reviewStatus": "confirmed"
  },
  "alreadyConfirmed": false
}`;

const DOWNLOAD_EXAMPLE = `curl -OJ https://<deine-domain>/api/v1/documents/<id>/file \\
  -H "Authorization: Bearer <dein-api-key>"`;

const SEARCH_PARAMS = ["q", "type", "tag", "sender", "addedFrom", "addedTo", "source", "unread", "status", "sha256", "sort", "page", "pageSize"];

function Endpoint({ method, path }: { method: string; path: string }) {
  return (
    <p>
      <span className="rounded-md bg-surface-2 px-1.5 py-0.5 font-mono text-xs text-foreground">{method}</span>{" "}
      <code className="text-foreground">{path}</code>
    </p>
  );
}

export function ApiDocs({ locale }: { locale: Locale }) {
  const t = (key: string, vars?: Record<string, string | number>) => translate(locale, key, vars);
  return (
    <div className="flex flex-col gap-6">
      <Section title={t("apiDocs.overview.title")}>
        <p>{t("apiDocs.overview.p1")}</p>
        <p>
          {t("apiDocs.overview.p2Before")}{" "}
          <Link href="/import-queue" className="text-accent hover:underline">
            {t("apiDocs.overview.importQueueLink")}
          </Link>
          {t("apiDocs.overview.p2After")}
        </p>
      </Section>

      <Section title={t("apiDocs.auth.title")}>
        <p>
          {t("apiDocs.auth.p1Before")} <code className="text-foreground">Authorization</code>
          {t("apiDocs.auth.p1After")}
        </p>
        <CodeBlock>{`Authorization: Bearer <dein-api-key>`}</CodeBlock>
        <p>{t("apiDocs.auth.scopes")}</p>
      </Section>

      <Section title={t("apiDocs.upload.title")}>
        <Endpoint method="POST" path="/api/v1/documents" />
        <p>
          {t("apiDocs.upload.p1Before")} <code className="text-foreground">multipart/form-data</code>{" "}
          {t("apiDocs.upload.p1Mid")} <code className="text-foreground">file</code>. {t("apiDocs.upload.p1After")}
        </p>
        <CodeBlock>{CURL_EXAMPLE}</CodeBlock>
        <p className="mt-1">{t("apiDocs.upload.successResponse")}</p>
        <CodeBlock>{RESPONSE_EXAMPLE}</CodeBlock>
        <p className="mt-1">{t("apiDocs.upload.duplicate")}</p>
      </Section>

      <Section title={t("apiDocs.search.title")}>
        <Endpoint method="GET" path="/api/v1/documents" />
        <p>{t("apiDocs.search.p1")}</p>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-xs">
          {SEARCH_PARAMS.map((param) => (
            <Fragment key={param}>
              <dt className="font-mono text-foreground">{param}</dt>
              <dd>{t(`apiDocs.search.param.${param}`)}</dd>
            </Fragment>
          ))}
        </dl>
        <CodeBlock>{SEARCH_EXAMPLE}</CodeBlock>
        <CodeBlock>{SEARCH_RESPONSE_EXAMPLE}</CodeBlock>
      </Section>

      <Section title={t("apiDocs.read.title")}>
        <Endpoint method="POST" path="/api/v1/documents/read" />
        <p>{t("apiDocs.read.p1")}</p>
        <CodeBlock>{UNREAD_EXAMPLE}</CodeBlock>
        <p>{t("apiDocs.read.p2")}</p>
        <CodeBlock>{MARK_READ_EXAMPLE}</CodeBlock>
        <p>{t("apiDocs.read.p3")}</p>
        <CodeBlock>{MARK_ALL_READ_EXAMPLE}</CodeBlock>
        <p>{t("apiDocs.read.p4")}</p>
      </Section>

      <Section title={t("apiDocs.queue.title")}>
        <Endpoint method="GET" path="/api/v1/documents?status=pending" />
        <p>{t("apiDocs.queue.p1")}</p>
        <p>{t("apiDocs.queue.p2")}</p>
        <CodeBlock>{QUEUE_EXAMPLE}</CodeBlock>
      </Section>

      <Section title={t("apiDocs.confirm.title")}>
        <Endpoint method="POST" path="/api/v1/documents/<id>/confirm" />
        <p>{t("apiDocs.confirm.p1")}</p>
        <CodeBlock>{CONFIRM_EXAMPLE}</CodeBlock>
        <CodeBlock>{CONFIRM_RESPONSE_EXAMPLE}</CodeBlock>
      </Section>

      <Section title={t("apiDocs.detail.title")}>
        <Endpoint method="GET" path="/api/v1/documents/<id>" />
        <p>{t("apiDocs.detail.p1")}</p>
      </Section>

      <Section title={t("apiDocs.download.title")}>
        <Endpoint method="GET" path="/api/v1/documents/<id>/file" />
        <p>{t("apiDocs.download.p1")}</p>
        <CodeBlock>{DOWNLOAD_EXAMPLE}</CodeBlock>
      </Section>

      <Section title={t("apiDocs.errors.title")}>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-muted">
              <tr className="border-b border-border">
                <th className="py-1.5 pr-4 font-medium">{t("apiDocs.errors.status")}</th>
                <th className="py-1.5 font-medium">{t("apiDocs.errors.meaning")}</th>
              </tr>
            </thead>
            <tbody className="text-foreground">
              <tr className="border-b border-border">
                <td className="py-1.5 pr-4 font-mono">400</td>
                <td className="py-1.5">{t("apiDocs.errors.400")}</td>
              </tr>
              <tr className="border-b border-border">
                <td className="py-1.5 pr-4 font-mono">401</td>
                <td className="py-1.5">{t("apiDocs.errors.401")}</td>
              </tr>
              <tr className="border-b border-border">
                <td className="py-1.5 pr-4 font-mono">403</td>
                <td className="py-1.5">{t("apiDocs.errors.403")}</td>
              </tr>
              <tr className="border-b border-border">
                <td className="py-1.5 pr-4 font-mono">404</td>
                <td className="py-1.5">{t("apiDocs.errors.404")}</td>
              </tr>
              <tr className="border-b border-border">
                <td className="py-1.5 pr-4 font-mono">413</td>
                <td className="py-1.5">{t("apiDocs.errors.413")}</td>
              </tr>
              <tr>
                <td className="py-1.5 pr-4 font-mono">429</td>
                <td className="py-1.5">{t("apiDocs.errors.429")}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </Section>

      <Section title={t("apiDocs.rateLimit.title")}>
        <p>
          {t("apiDocs.rateLimit.p1Before")} <strong className="text-foreground">{t("apiDocs.rateLimit.limit")}</strong>{" "}
          {t("apiDocs.rateLimit.p1After")}
        </p>
      </Section>
    </div>
  );
}
