import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { API_KEY_SCOPES, apiKeys } from "../../db/schema/index.js";
import { currentUser } from "../../lib/auth-guard.js";
import { generateApiKey, hashApiKey } from "../../lib/api-keys.js";

const createBody = z.object({
  name: z.string().min(1).max(100),
  // Optional so a client that predates scopes keeps creating upload keys.
  scopes: z
    .array(z.enum(API_KEY_SCOPES))
    .min(1)
    .default(["upload"])
    .transform((scopes) => [...new Set(scopes)]),
});

export default async function createApiKeyRoute(fastify: FastifyInstance) {
  fastify.post("/", async (request, reply) => {
    const parsed = createBody.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }

    const user = currentUser(request);
    const key = generateApiKey();

    const [created] = await fastify.db
      .insert(apiKeys)
      .values({
        name: parsed.data.name,
        scopes: parsed.data.scopes,
        keyHash: hashApiKey(key),
        createdBy: user.id,
      })
      .returning();

    const { keyHash: _keyHash, ...rest } = created;
    // The only point in this key's lifetime where the plaintext is available
    // - the client must capture it now, it's never retrievable again.
    return reply.code(201).send({ apiKey: { ...rest, key } });
  });
}
