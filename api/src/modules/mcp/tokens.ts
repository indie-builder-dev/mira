import { createHash, randomBytes } from "node:crypto";
import type { FastifyReply, FastifyRequest } from "fastify";
import { prisma } from "../../prisma.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const TOKEN_TTL_DAYS = 90;

// prefixo fixo: deixa claro de onde e o token se ele vazar num log ou repositorio
const TOKEN_PREFIX = "mira_mcp_";

// intervalo minimo entre duas gravacoes de "ultimo uso": um agente faz varias chamadas
// seguidas e nao ha por que escrever no banco em todas
const LAST_USED_INTERVAL_MS = 60 * 1000;

// quem esta chamando o MCP, resolvido a partir do token (nunca de um argumento da chamada)
export type McpCaller = { tokenId: string; userId: string };

declare module "fastify" {
  interface FastifyRequest {
    mcpCaller: McpCaller | null;
  }
}

// o token tem 256 bits aleatorios, entao um SHA-256 simples basta: nao da pra adivinhar por
// tentativa como uma senha, e o hash direto permite buscar pelo indice unico
function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function generateToken(now: Date) {
  const token = `${TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
  return {
    token,
    tokenHash: hashToken(token),
    lastFour: token.slice(-4),
    expiresAt: new Date(now.getTime() + TOKEN_TTL_DAYS * DAY_MS),
  };
}

async function findCaller(authorization: string | undefined, now: Date): Promise<McpCaller | null> {
  const token = /^Bearer +(\S+)$/i.exec(authorization ?? "")?.[1];
  if (!token?.startsWith(TOKEN_PREFIX)) return null;

  const row = await prisma.apiToken.findUnique({ where: { tokenHash: hashToken(token) } });
  if (!row || row.expiresAt <= now) return null;

  // updateMany nao falha se o token for revogado entre a leitura e a gravacao
  if (!row.lastUsedAt || now.getTime() - row.lastUsedAt.getTime() > LAST_USED_INTERVAL_MS) {
    await prisma.apiToken.updateMany({ where: { id: row.id }, data: { lastUsedAt: now } });
  }
  return { tokenId: row.id, userId: row.userId };
}

// preHandler do /mcp: aceita so o token pessoal. o cookie de sessao do app nao serve aqui
export async function authenticateMcp(request: FastifyRequest, reply: FastifyReply) {
  request.mcpCaller = await findCaller(request.headers.authorization, new Date());
  if (!request.mcpCaller) {
    return reply
      .code(401)
      .header("WWW-Authenticate", "Bearer")
      .send({ error: "Token inválido, vencido ou revogado" });
  }
}
