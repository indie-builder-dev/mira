import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { env } from "../../env.js";
import { createMcpServer } from "./server.js";
import { authenticateMcp } from "./tokens.js";

// uma chamada de ferramenta e pequena; nao ha motivo pra aceitar o 1 MB padrao do Fastify
const BODY_LIMIT = 64 * 1024;

declare module "fastify" {
  interface FastifyContextConfig {
    // rota que nao usa o cookie de sessao, e por isso nao precisa da checagem de CSRF
    skipCsrf?: boolean;
  }
}

// agentes de terminal nao mandam Origin. se vier uma, e um navegador: so aceitamos o proprio
// front, como a especificacao do MCP pede (protege contra DNS rebinding)
async function checkOrigin(request: FastifyRequest, reply: FastifyReply) {
  const { origin } = request.headers;
  if (origin && origin !== env.CORS_ORIGIN) {
    return reply.code(403).send({ error: "Origem não permitida" });
  }
}

export async function mcpRoutes(app: FastifyInstance) {
  app.decorateRequest("mcpCaller", null);
  // a autenticacao consulta o banco antes de saber quem chama. sem isto, uma falha ali devolveria
  // a mensagem do Prisma (host, tabela) pra qualquer um
  app.setErrorHandler((err: FastifyError, request, reply) => {
    const status = err.statusCode ?? 500;
    if (status < 500) return reply.code(status).send({ error: "Requisição inválida" });
    request.log.error({ err }, "falha ao atender o MCP");
    return reply.code(500).send({ error: "Erro interno" });
  });
  app.addHook("preHandler", checkOrigin);
  app.addHook("preHandler", authenticateMcp);

  app.post("/", { config: { skipCsrf: true }, bodyLimit: BODY_LIMIT }, async (request, reply) => {
    const caller = request.mcpCaller;
    if (!caller) return reply.code(401).send({ error: "Não autenticado" });
    // lote de mensagens saiu da especificacao e deixaria uma requisicao disparar centenas de consultas
    if (Array.isArray(request.body)) {
      return reply.code(400).send({ error: "Envie uma mensagem por requisição" });
    }

    // sem estado: cada POST cria o seu servidor e responde em JSON. nada fica na memoria entre
    // chamadas, entao funciona com varias instancias da API e a revogacao do token vale na hora
    const server = createMcpServer(caller, request.log);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    reply.raw.on("close", () => {
      server.close().catch((err) => request.log.error({ err }, "falha ao encerrar o servidor MCP"));
    });

    // a partir daqui quem responde e o SDK, direto no socket
    reply.hijack();
    try {
      await server.connect(transport);
      await transport.handleRequest(request.raw, reply.raw, request.body);
    } catch (err) {
      request.log.error({ err }, "falha ao atender o MCP");
      if (!reply.raw.headersSent) reply.raw.writeHead(500, { "Content-Type": "application/json" });
      if (!reply.raw.writableEnded) reply.raw.end(JSON.stringify({ error: "Erro interno" }));
    }
  });

  // GET (canal de eventos) e DELETE (fim de sessao) so existem no modo com sessao
  app.route({
    method: ["GET", "DELETE"],
    url: "/",
    config: { skipCsrf: true },
    handler: async (_request, reply) =>
      reply.code(405).header("Allow", "POST").send({ error: "Método não suportado" }),
  });
}
