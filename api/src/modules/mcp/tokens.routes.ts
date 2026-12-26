import type { FastifyInstance } from "fastify";
import type { ApiToken } from "@prisma/client";
import { prisma } from "../../prisma.js";
import { authenticate } from "../../plugins/auth.js";
import { generateToken } from "./tokens.js";
import { tokenCreateSchema } from "./tokens.schemas.js";

const MAX_ACTIVE_TOKENS = 10;

// nunca devolve o hash: a lista so precisa do que ajuda a reconhecer o token
function publicToken(t: ApiToken) {
  return {
    id: t.id,
    name: t.name,
    lastFour: t.lastFour,
    expiresAt: t.expiresAt,
    lastUsedAt: t.lastUsedAt,
    createdAt: t.createdAt,
  };
}

export async function mcpTokensRoutes(app: FastifyInstance) {
  // criar e revogar token exige a sessao do app: um token de MCP nao consegue gerar outro
  app.addHook("preHandler", authenticate);

  app.get("/", async (request, reply) => {
    const tokens = await prisma.apiToken.findMany({
      where: { userId: request.user.sub },
      orderBy: { createdAt: "desc" },
    });
    return reply.send({ tokens: tokens.map(publicToken) });
  });

  app.post("/", async (request, reply) => {
    const parsed = tokenCreateSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "Dados inválidos" });
    }
    const userId = request.user.sub;
    const now = new Date();
    const { token, ...data } = generateToken(now);

    // trava a linha do usuario pra contagem e criacao valerem juntas: sem isso, dois pedidos
    // ao mesmo tempo passariam do limite
    const created = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`;
      const active = await tx.apiToken.count({ where: { userId, expiresAt: { gt: now } } });
      if (active >= MAX_ACTIVE_TOKENS) return null;
      return tx.apiToken.create({ data: { userId, name: parsed.data.name, ...data } });
    });
    if (!created) {
      return reply.code(409).send({
        error: `Você já tem ${MAX_ACTIVE_TOKENS} tokens ativos. Exclua um para criar outro.`,
      });
    }

    // unica vez que o valor do token sai da API
    return reply
      .code(201)
      .header("Cache-Control", "no-store")
      .send({ apiToken: publicToken(created), token });
  });

  app.delete("/:id", async (request, reply) => {
    const { id } = request.params as { id: string };
    // deleteMany escopado por userId evita IDOR (revogar token de outro usuario)
    const result = await prisma.apiToken.deleteMany({ where: { id, userId: request.user.sub } });
    if (result.count === 0) {
      return reply.code(404).send({ error: "Token não encontrado" });
    }
    return reply.code(204).send();
  });
}
