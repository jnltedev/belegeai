import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { documents } from "../../db/schema/index.js";
import { BadRequestError, HttpError, NotFoundError } from "../../lib/errors.js";
import { analyseUnlockedPdf } from "../../lib/ingest.js";
import { decryptPdf, isPasswordProtectedPdf, WrongPdfPasswordError } from "../../lib/pdf-encryption.js";
import { resolveMimetype } from "../../lib/resolve-mimetype.js";

const paramsSchema = z.object({ id: z.string().uuid() });

// A line break would end the password early, since qpdf reads one line.
const unlockBody = z.object({ password: z.string().min(1).max(200).regex(/^[^\r\n\0]*$/) });

// Uses the password once to read the document, then forgets it. Neither the
// password nor the decrypted file is stored: the original stays exactly as it
// arrived, and only the recognized text and the suggestion are kept.
//
// Rate-limited because it is a place to guess passwords, and because every
// success costs an AI call.
export default async function unlockRoute(fastify: FastifyInstance) {
  fastify.post(
    "/:id/unlock",
    { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } },
    async (request, reply) => {
      const params = paramsSchema.safeParse(request.params);
      if (!params.success) throw new BadRequestError("Invalid document id");
      const body = unlockBody.safeParse(request.body);
      // Not the zod error: it is worth making sure no part of a password
      // ever ends up in a response or a log.
      if (!body.success) throw new BadRequestError("Invalid password");

      const doc = await fastify.db.query.documents.findFirst({ where: eq(documents.id, params.data.id) });
      if (!doc) throw new NotFoundError("Document not found");

      const mimetype = await resolveMimetype(fastify, doc);
      const buffer = await fastify.storage.getObjectBuffer(doc.fileKey);
      // Looks at the file and not at the column, which is still false for
      // everything filed before protected PDFs were recognized.
      if (!(await isPasswordProtectedPdf(buffer, mimetype))) {
        throw new BadRequestError("This document is not password-protected");
      }

      let decrypted: Buffer;
      try {
        decrypted = await decryptPdf(buffer, body.data.password);
      } catch (err) {
        // 422 and not 401: the session is fine, only the password is not.
        if (err instanceof WrongPdfPasswordError) throw new HttpError(422, "Wrong password");
        throw err;
      }

      const textFound = await analyseUnlockedPdf(fastify, doc.id, decrypted);
      return reply.send({ textFound });
    },
  );
}
