import type { FastifyInstance } from "fastify";
import { and, desc, eq, gte, inArray, lt, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { documents, documentSourceEnum, documentTags, documentTypes, extractionReview, tags } from "../../db/schema/index.js";
import { BadRequestError, NotFoundError } from "../../lib/errors.js";
import { requireApiKey } from "../../lib/api-auth-guard.js";
import { buildDocumentSearch, newestFirst } from "../../lib/document-search.js";
import { ingestFile } from "../../lib/ingest.js";
import { ensureSenderFromMetadata } from "../../lib/senders.js";
import { attachmentDisposition } from "../../lib/mimetype-extension.js";
import { resolveMimetype } from "../../lib/resolve-mimetype.js";

const READ_RATE_LIMIT = { max: 120, timeWindow: "1 minute" };

const paramsSchema = z.object({ id: z.string().uuid() });

// Confirmed documents unless somebody asks for more. What still waits in the
// import queue carries an unchecked AI guess, so a caller only ever gets it on
// request, and every document says which of the two it is.
const statusSchema = z.enum(["confirmed", "pending", "all"]).default("confirmed");

function hasStatus(status: z.infer<typeof statusSchema>): SQL | undefined {
  return status === "all" ? undefined : eq(documents.reviewStatus, status);
}

// Filters take names rather than ids: an external caller, a chat assistant in
// particular, knows "Rechnung" and "Telekom" but has no way to look up ids.
//
// Strict, and rejected with a 400 instead of falling back to defaults like the
// internal list does. A misspelt filter that is silently ignored returns the
// whole archive as if it were the answer.
const searchSchema = z
  .object({
    q: z.string().trim().min(1).max(200).optional(),
    type: z.string().min(1).optional(),
    // Repeatable, a document must carry all of them. Not comma-separated,
    // because a tag name may itself contain a comma.
    tag: z
      .union([z.string().min(1), z.array(z.string().min(1)).max(20)])
      .transform((value) => (Array.isArray(value) ? value : [value]))
      .optional(),
    sender: z.string().min(1).optional(),
    addedFrom: z.string().date().optional(),
    addedTo: z.string().date().optional(),
    // How a document got in. Repeatable, any of them will do: a client that
    // uploads files itself can leave its own uploads out.
    source: z
      .union([z.enum(documentSourceEnum.enumValues), z.array(z.enum(documentSourceEnum.enumValues)).max(10)])
      .transform((value) => (Array.isArray(value) ? value : [value]))
      .optional(),
    status: statusSchema,
    // Hex digest of a file's content. Lets a client ask "is this very file
    // already there" before it uploads, without sending the file.
    sha256: z
      .string()
      .regex(/^[0-9a-f]{64}$/i, "Must be 64 hex characters")
      .transform((value) => value.toLowerCase())
      .optional(),
    // Newest first even with a search string. Every hit already contains all
    // words, and "the latest invoice from X" is what callers ask for: ranked by
    // relevance, the latest one can be missing from the first page.
    //
    // "added" goes by the moment of the import instead. Whoever asks regularly
    // what is new needs that one: a letter scanned today but dated last month
    // would otherwise turn up somewhere further down.
    sort: z.enum(["newest", "added", "relevance"]).default("newest"),
    page: z.coerce.number().int().min(1).max(100_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

function parseId(params: unknown): string {
  const parsed = paramsSchema.safeParse(params);
  if (!parsed.success) throw new BadRequestError("Invalid document id");
  return parsed.data.id;
}

function parseStatus(query: unknown): z.infer<typeof statusSchema> {
  const parsed = z.object({ status: statusSchema }).safeParse(query);
  if (!parsed.success) throw new BadRequestError(`status: ${parsed.error.issues[0].message}`);
  return parsed.data.status;
}

// An explicit list of what leaves the instance, so a column added to the
// table later does not become public API by accident.
function toPublicDocument(doc: {
  id: string;
  title: string;
  metadata: Record<string, unknown>;
  mimetype: string | null;
  fileSizeBytes: number | null;
  passwordProtected: boolean;
  reviewStatus: string;
  duplicateOfDocumentId: string | null;
  source: string;
  createdAt: Date;
  documentType: { name: string } | null;
  documentTags: { tag: { name: string } }[];
}) {
  return {
    id: doc.id,
    title: doc.title,
    documentType: doc.documentType?.name ?? null,
    tags: doc.documentTags.map((dt) => dt.tag.name),
    metadata: doc.metadata,
    mimetype: doc.mimetype,
    fileSizeBytes: doc.fileSizeBytes,
    // Explains a missing text, and that the download needs a password.
    passwordProtected: doc.passwordProtected,
    // "pending" still waits in the import queue for a human.
    reviewStatus: doc.reviewStatus,
    // Only ever set while pending: confirming a document settles the question.
    duplicateOf: doc.duplicateOfDocumentId,
    // "manual" was added in the app, "imap" came by mail, "api" from a client.
    source: doc.source,
    createdAt: doc.createdAt,
  };
}

function toUploadResult(doc: {
  id: string;
  title: string;
  reviewStatus: string;
  passwordProtected: boolean;
  duplicateOfDocumentId: string | null;
}) {
  return {
    id: doc.id,
    title: doc.title,
    reviewStatus: doc.reviewStatus,
    passwordProtected: doc.passwordProtected,
    // Lets a client say "that one is already there" instead of reporting a
    // fresh upload. Filed all the same, a human decides in the queue.
    duplicateOf: doc.duplicateOfDocumentId,
  };
}

// Upload, search, download and confirm, no admin/management surface. Uploads are
// created with review_status="pending" and wait in the Import-Warteschlange,
// same as an IMAP-ingested document. Reading reaches
// confirmed documents only, unless the caller asks for the queue with `status`,
// so an unchecked AI guess is never handed out as if it were part of the
// archive. Releasing a document needs a key somebody gave that permission;
// correcting and discarding stay with a human in the app.
export default async function v1DocumentsRoute(fastify: FastifyInstance) {
  fastify.post(
    "/documents",
    {
      onRequest: requireApiKey("upload"),
      config: { rateLimit: { max: 30, timeWindow: "1 minute" } },
    },
    async (request, reply) => {
      const part = await request.file();
      if (!part) {
        throw new BadRequestError("No file uploaded");
      }
      const buffer = await part.toBuffer();
      const { document, attachments } = await ingestFile(fastify, buffer, part.filename, "api", request.apiKeyId);

      return reply.code(201).send({
        document: toUploadResult(document),
        attachments: attachments.map(toUploadResult),
      });
    },
  );

  fastify.get(
    "/documents",
    { onRequest: requireApiKey("read"), config: { rateLimit: READ_RATE_LIMIT } },
    async (request, reply) => {
      const parsed = searchSchema.safeParse(request.query);
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        throw new BadRequestError([issue.path.join("."), issue.message].filter(Boolean).join(": "));
      }
      const params = parsed.data;
      const { page, pageSize } = params;
      const empty = { documents: [], total: 0, page, pageSize };

      const conditions: (SQL | undefined)[] = [hasStatus(params.status)];
      if (params.sha256) conditions.push(eq(documents.fileKey, params.sha256));

      // Types and tags are resolved to ids up front instead of in a subquery:
      // drizzle's relational queries rewrite every column in `where` to the
      // root table's alias, which breaks references to any other table.
      if (params.type) {
        const types = await fastify.db
          .select({ id: documentTypes.id })
          .from(documentTypes)
          .where(sql`lower(${documentTypes.name}) = lower(${params.type})`);
        if (types.length === 0) return reply.send(empty);
        conditions.push(
          inArray(
            documents.documentTypeId,
            types.map((t) => t.id),
          ),
        );
      }

      for (const name of params.tag ?? []) {
        const rows = await fastify.db
          .select({ documentId: documentTags.documentId })
          .from(documentTags)
          .innerJoin(tags, eq(tags.id, documentTags.tagId))
          .where(sql`lower(${tags.name}) = lower(${name})`);
        if (rows.length === 0) return reply.send(empty);
        conditions.push(
          inArray(
            documents.id,
            rows.map((r) => r.documentId),
          ),
        );
      }

      if (params.sender) {
        conditions.push(sql`strpos(lower(${documents.metadata}->>'sender'), lower(${params.sender})) > 0`);
      }
      if (params.addedFrom) conditions.push(gte(documents.createdAt, new Date(params.addedFrom)));
      if (params.addedTo) {
        // Exclusive bound at the start of the next day, so the end date itself
        // is fully included.
        const end = new Date(params.addedTo);
        end.setUTCDate(end.getUTCDate() + 1);
        conditions.push(lt(documents.createdAt, end));
      }

      if (params.source) conditions.push(inArray(documents.source, params.source));

      const search = params.q ? buildDocumentSearch(params.q) : null;
      if (search) conditions.push(search.where);
      const where = and(...conditions);

      const [{ count }] = await fastify.db
        .select({ count: sql<number>`count(*)::int` })
        .from(documents)
        .where(where);

      const rows = await fastify.db.query.documents.findMany({
        // Without the full text, which can be long: the detail route has it.
        columns: {
          id: true,
          title: true,
          metadata: true,
          mimetype: true,
          fileSizeBytes: true,
          passwordProtected: true,
          reviewStatus: true,
          duplicateOfDocumentId: true,
          source: true,
          createdAt: true,
        },
        where,
        // The id breaks ties, otherwise equally ranked documents could repeat
        // or go missing between pages.
        orderBy: [
          ...(params.sort === "relevance" && search ? search.orderBy : []),
          ...(params.sort === "added" ? [desc(documents.createdAt)] : newestFirst()),
          desc(documents.id),
        ],
        limit: pageSize,
        offset: (page - 1) * pageSize,
        with: { documentType: true, documentTags: { with: { tag: true } } },
      });

      return reply.send({ documents: rows.map(toPublicDocument), total: count, page, pageSize });
    },
  );

  fastify.get(
    "/documents/:id",
    { onRequest: requireApiKey("read"), config: { rateLimit: READ_RATE_LIMIT } },
    async (request, reply) => {
      const status = parseStatus(request.query);
      const doc = await fastify.db.query.documents.findFirst({
        where: and(eq(documents.id, parseId(request.params)), hasStatus(status)),
        with: {
          documentType: true,
          documentTags: { with: { tag: true } },
          children: {
            columns: { id: true, title: true, reviewStatus: true },
            where: (child, { eq: eqOp }) => (status === "all" ? undefined : eqOp(child.reviewStatus, status)),
          },
        },
      });
      if (!doc) throw new NotFoundError("Document not found");

      const mimetype = await resolveMimetype(fastify, doc);
      return reply.send({
        document: {
          ...toPublicDocument({ ...doc, mimetype }),
          text: doc.ocrText,
          attachments: doc.children.map((child) => ({ id: child.id, title: child.title, reviewStatus: child.reviewStatus })),
        },
      });
    },
  );

  // What the app's "Bestätigen" does, for a document that is right as it
  // stands. Takes no corrections: whoever finds a wrong amount should look at
  // the document, which is what the review panel is for.
  fastify.post(
    "/documents/:id/confirm",
    { onRequest: requireApiKey("confirm"), config: { rateLimit: { max: 60, timeWindow: "1 minute" } } },
    async (request, reply) => {
      const id = parseId(request.params);
      const existing = await fastify.db.query.documents.findFirst({ where: eq(documents.id, id) });
      if (!existing) throw new NotFoundError("Document not found");

      const row = await fastify.db.transaction(async (tx) => {
        // Only ever pending -> confirmed, and only once, also when two
        // requests arrive together or somebody confirms in the app meanwhile.
        const [confirmed] = await tx
          .update(documents)
          .set({ reviewStatus: "confirmed", pendingAiSuggestion: null, duplicateOfDocumentId: null })
          .where(and(eq(documents.id, id), eq(documents.reviewStatus, "pending")))
          .returning();
        if (!confirmed) return null;
        await tx.insert(extractionReview).values({
          documentId: id,
          suggestedJson: existing.pendingAiSuggestion ?? {},
          confirmedJson: {
            title: confirmed.title,
            documentTypeId: confirmed.documentTypeId,
            metadata: confirmed.metadata,
            // No user stands behind this one, so the record names the key.
            confirmedByApiKeyId: request.apiKeyId,
          },
          reviewedAt: new Date(),
        });
        return confirmed;
      });

      // The suggested sender becomes a real one only now, see lib/ingest.ts.
      if (row) await ensureSenderFromMetadata(fastify.db, row.metadata);

      return reply.send({
        document: { id, title: row?.title ?? existing.title, reviewStatus: "confirmed" },
        // Asking twice is no error, but a client can tell that it changed nothing.
        alreadyConfirmed: !row,
      });
    },
  );

  fastify.get(
    "/documents/:id/file",
    { onRequest: requireApiKey("read"), config: { rateLimit: READ_RATE_LIMIT } },
    async (request, reply) => {
      const status = parseStatus(request.query);
      const doc = await fastify.db.query.documents.findFirst({
        where: and(eq(documents.id, parseId(request.params)), hasStatus(status)),
      });
      if (!doc) throw new NotFoundError("Document not found");

      const mimetype = await resolveMimetype(fastify, doc);
      const stream = await fastify.storage.getObjectStream(doc.fileKey);
      return reply
        .header("Content-Type", mimetype)
        .header("Content-Disposition", attachmentDisposition(doc.title, mimetype))
        .header("Cache-Control", "private, no-store")
        .send(stream);
    },
  );
}
