// testa o MCP pela porta da frente: sobe a API de verdade e conversa por HTTP com o cliente
// oficial. precisa de um Postgres LOCAL ja migrado em DATABASE_URL, porque cria e apaga usuarios.
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { createServer } from "node:net";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { PrismaClient } from "@prisma/client";

const databaseUrl = process.env.DATABASE_URL ?? "";
if (!["localhost", "127.0.0.1"].includes(URL.canParse(databaseUrl) ? new URL(databaseUrl).hostname : "")) {
  throw new Error("DATABASE_URL precisa apontar pra um Postgres local: este teste grava e apaga dados");
}

const ORIGIN = "http://localhost:5173";
const prisma = new PrismaClient();
const processes: ChildProcess[] = [];
let base: string;

type Account = { id: string; cookie: string; email: string };
let ana: Account;
let bia: Account;

async function freePort(): Promise<number> {
  const server = createServer().listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const address = server.address();
  await new Promise((resolve) => server.close(resolve));
  if (!address || typeof address === "string") throw new Error("sem porta livre");
  return address.port;
}

function app(account: Account, method: string, path: string, body?: unknown, origin = ORIGIN) {
  return fetch(`${base}${path}`, {
    method,
    headers: {
      cookie: account.cookie,
      origin,
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
}

async function signUp(label: string): Promise<Account> {
  const email = `${label}-${randomUUID()}@example.com`;
  const res = await fetch(`${base}/auth/register`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN },
    body: JSON.stringify({ name: label, email, password: `Senha-${randomUUID()}` }),
  });
  assert.equal(res.status, 201);
  const { user } = (await res.json()) as { user: { id: string } };
  return { id: user.id, email, cookie: (res.headers.get("set-cookie") ?? "").split(";")[0] };
}

async function newToken(account: Account, name = "teste") {
  const res = await app(account, "POST", "/mcp-tokens", { name });
  assert.equal(res.status, 201);
  assert.equal(res.headers.get("cache-control"), "no-store");
  return (await res.json()) as { token: string; apiToken: { id: string; lastFour: string } };
}

function rawMcp(headers: Record<string, string>, body: unknown = { jsonrpc: "2.0", id: 1, method: "tools/list" }) {
  return fetch(`${base}/mcp`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

async function withClient<T>(token: string, run: (client: Client) => Promise<T>): Promise<T> {
  const client = new Client({ name: "teste", version: "1.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    }),
  );
  try {
    return await run(client);
  } finally {
    await client.close();
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- o formato muda por ferramenta e cada teste confere o seu
async function call(client: Client, name: string, args: Record<string, unknown> = {}): Promise<any> {
  const result = await client.callTool({ name, arguments: args });
  const [content] = result.content as { type: string; text: string }[];
  return { isError: result.isError ?? false, ...JSON.parse(content.text) };
}

// uma linha em cada tabela que o MCP expoe, sempre com a marca do dono no texto
async function seed(userId: string, mark: string) {
  const date = new Date("2026-03-10T00:00:00.000Z");
  const data = { userId, createdAt: date };
  await prisma.expense.create({ data: { ...data, name: `${mark} aluguel`, amount: "1500.10" } });
  await prisma.creditCard.create({ data: { ...data, name: `${mark} cartao`, avgMonthlySpend: 300 } });
  await prisma.incomeSource.create({
    data: { ...data, name: `${mark} salario`, monthlyAmount: 5000, steps: { create: { year: 2030, monthlyAmount: 9000 } } },
  });
  await prisma.personalExpense.createMany({
    data: Array.from({ length: 5 }, (_, i) => ({
      ...data,
      name: `${mark} compra ${i}`,
      category: "Lazer",
      amount: 10 + i,
      spentAt: new Date(Date.UTC(2026, 2, 10 + (i > 2 ? 1 : 0))),
    })),
  });
  await prisma.categoryLimit.create({ data: { ...data, category: `${mark} lazer`, amount: 200 } });
  await prisma.extra.create({ data: { ...data, kind: "ganho", description: `${mark} bonus`, amount: 50, occurredAt: date } });
  const investment = await prisma.investment.create({
    data: { ...data, name: `${mark} tesouro`, category: "Renda fixa", value: 1000 },
  });
  await prisma.investmentEvent.create({
    data: { ...data, investmentId: investment.id, type: "saldo_inicial", delta: 1000, occurredAt: date },
  });
  await prisma.cofreMovement.create({
    data: { ...data, direction: "entrada", source: "ajuste", amount: 70, notes: `${mark} cofre`, occurredAt: date },
  });
  await prisma.cofreState.create({ data: { ...data, startMonth: "2026-02" } });
  await prisma.monthClose.create({
    data: { ...data, month: "2026-02", computedSurplus: 100, confirmedSurplus: 90, reason: `${mark} motivo` },
  });
  const bank = await prisma.bankConnection.create({
    data: { ...data, pluggyItemId: `${mark}-segredo-pluggy`, institutionName: `${mark} banco`, status: "UPDATED", currentBalance: -12.5 },
  });
  await prisma.bankBalanceSnapshot.create({
    data: { userId, connectionId: bank.id, month: "2026-03", openingBalance: 1 },
  });
  await prisma.spendingProfile.create({ data: { ...data, triggers: `${mark} gatilho` } });
  await prisma.projectionSettings.create({ data: { ...data, horizonYears: 7 } });
  await prisma.advisorMessage.create({ data: { ...data, role: "user", content: `${mark} pergunta` } });
  await prisma.assistantMessage.create({ data: { ...data, role: "user", content: `${mark} conversa` } });
}

async function startApi(dbUrl: string): Promise<string> {
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  const api = spawn(process.execPath, ["--import", "tsx", "src/server.ts"], {
    cwd: fileURLToPath(new URL("..", import.meta.url)),
    env: {
      ...process.env,
      DATABASE_URL: dbUrl,
      PORT: String(port),
      CORS_ORIGIN: ORIGIN,
      JWT_SECRET: randomUUID(),
      NODE_ENV: "test",
    },
    stdio: ["ignore", "ignore", "inherit"],
  });
  processes.push(api);
  for (let attempt = 0; ; attempt++) {
    const up = await fetch(`${url}/health`).then((r) => r.ok, () => false);
    if (up) return url;
    if (attempt > 100) throw new Error("a API nao subiu");
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

before(async () => {
  base = await startApi(databaseUrl);
  ana = await signUp("ANA");
  bia = await signUp("BIA");
  await seed(ana.id, "ANA");
  await seed(bia.id, "BIA");
});

after(async () => {
  for (const api of processes) api.kill();
  await prisma.user.deleteMany({ where: { id: { in: [ana?.id, bia?.id].filter(Boolean) } } });
  await prisma.$disconnect();
});

test("token so aparece na criacao e o banco guarda apenas o hash", async () => {
  const { token, apiToken } = await newToken(ana);
  const row = await prisma.apiToken.findUniqueOrThrow({ where: { id: apiToken.id } });
  assert.equal(row.tokenHash, createHash("sha256").update(token).digest("hex"));
  const list = await (await app(ana, "GET", "/mcp-tokens")).text();
  assert.ok(list.includes(apiToken.id));
  assert.ok(!list.includes(token) && !list.includes(row.tokenHash));
});

test("sem token valido o MCP responde 401, inclusive com a sessao do app", async () => {
  const { token } = await newToken(ana);
  const jwt = ana.cookie.split("=")[1];
  assert.equal((await rawMcp({})).status, 401);
  assert.equal((await rawMcp({ authorization: "Bearer mira_mcp_inventado" })).status, 401);
  assert.equal((await rawMcp({ cookie: ana.cookie })).status, 401);
  assert.equal((await rawMcp({ authorization: `Bearer ${jwt}` })).status, 401);
  assert.equal((await rawMcp({ authorization: `Bearer ${token}` })).status, 200);
});

test("token do MCP nao abre as rotas do app nem cria outro token", async () => {
  const { token } = await newToken(ana);
  const headers = { authorization: `Bearer ${token}`, origin: ORIGIN, "content-type": "application/json" };
  assert.equal((await fetch(`${base}/extras`, { headers })).status, 401);
  const create = await fetch(`${base}/mcp-tokens`, { method: "POST", headers, body: '{"name":"x"}' });
  assert.equal(create.status, 401);
});

test("token vencido e token revogado param de funcionar na hora", async () => {
  const expired = await newToken(ana);
  await prisma.apiToken.update({ where: { id: expired.apiToken.id }, data: { expiresAt: new Date(Date.now() - 1) } });
  assert.equal((await rawMcp({ authorization: `Bearer ${expired.token}` })).status, 401);

  const revoked = await newToken(ana);
  assert.equal((await app(bia, "DELETE", `/mcp-tokens/${revoked.apiToken.id}`)).status, 404);
  assert.equal((await rawMcp({ authorization: `Bearer ${revoked.token}` })).status, 200);
  assert.equal((await app(ana, "DELETE", `/mcp-tokens/${revoked.apiToken.id}`)).status, 204);
  assert.equal((await rawMcp({ authorization: `Bearer ${revoked.token}` })).status, 401);
});

test("a checagem de Origin continua valendo nas rotas com cookie e barra navegador no MCP", async () => {
  assert.equal((await app(ana, "POST", "/mcp-tokens", { name: "x" }, "https://malicioso.example")).status, 403);
  const { token } = await newToken(ana);
  const res = await rawMcp({ authorization: `Bearer ${token}`, origin: "https://malicioso.example" });
  assert.equal(res.status, 403);
});

test("banco fora do ar nao mostra detalhe interno a quem nao tem token", async () => {
  const offline = await startApi(`postgresql://mira@127.0.0.1:${await freePort()}/mira`);
  const res = await fetch(`${offline}/mcp`, { method: "POST", headers: { authorization: "Bearer mira_mcp_x" } });
  assert.equal(res.status, 500);
  assert.deepEqual(await res.json(), { error: "Erro interno" });
});

test("GET e lote de mensagens sao recusados", async () => {
  const { token } = await newToken(ana);
  const authorization = `Bearer ${token}`;
  assert.equal((await fetch(`${base}/mcp`, { headers: { authorization } })).status, 405);
  assert.equal((await fetch(`${base}/mcp`, { method: "PUT", headers: { authorization } })).status, 403);
  assert.equal((await rawMcp({ authorization }, [{ jsonrpc: "2.0", id: 1, method: "tools/list" }])).status, 400);
});

test("cada usuario le todas as suas colecoes e nada do outro", async () => {
  for (const [owner, mark, other] of [[ana, "ANA", "BIA"], [bia, "BIA", "ANA"]] as const) {
    const { token } = await newToken(owner);
    await withClient(token, async (client) => {
      const { colecoes } = await call(client, "listar_dados");
      assert.equal(colecoes.length, 17);
      let everything = "";
      for (const { colecao, registros } of colecoes) {
        const page = await call(client, "ler_dados", { colecao });
        assert.equal(page.isError, false, colecao);
        assert.ok(registros > 0, `${colecao} deveria ter dados`);
        assert.equal(page.itens.length, registros, colecao);
        everything += JSON.stringify(page);
      }
      for (const name of ["panorama", "cartoes", "agregar_gastos", "projetar_mes"]) {
        const result = await call(client, name);
        assert.equal(result.isError, false, name);
        everything += JSON.stringify(result);
      }
      everything += JSON.stringify(await call(client, "buscar", { termo: "a" }));

      assert.ok(everything.includes(mark));
      assert.ok(!everything.includes(other), "vazou dado de outro usuario");
      for (const secret of ["segredo-pluggy", owner.email, owner.id, "argon2", "tokenHash"]) {
        assert.ok(!everything.includes(secret), `vazou ${secret}`);
      }
    });
  }
});

test("um userId enviado pelo agente e ignorado", async () => {
  const { token } = await newToken(ana);
  await withClient(token, async (client) => {
    const page = await call(client, "ler_dados", { colecao: "gastos_fixos", userId: bia.id });
    assert.deepEqual(page.itens.map((i: { nome: string }) => i.nome), ["ANA aluguel"]);
    assert.equal(page.itens[0].valorMensal, 1500.1);
  });
});

test("paginacao percorre tudo sem repetir, e o periodo inclui o ultimo dia", async () => {
  const { token } = await newToken(ana);
  await withClient(token, async (client) => {
    const ids: string[] = [];
    let pular: number | null = 0;
    while (pular !== null) {
      const page = await call(client, "ler_dados", { colecao: "gastos_pessoais", limite: 2, pular });
      ids.push(...page.itens.map((i: { id: string }) => i.id));
      pular = page.proximoPular;
    }
    assert.equal(ids.length, 5);
    assert.equal(new Set(ids).size, 5);

    const oneDay = { colecao: "gastos_pessoais", de: "2026-03-10", ate: "2026-03-10" };
    assert.equal((await call(client, "ler_dados", oneDay)).total, 3);
    assert.equal((await call(client, "ler_dados", { ...oneDay, ate: "2026-03-11" })).total, 5);
  });
});

test("argumento errado vira erro legivel, sem detalhe interno", async () => {
  const { token } = await newToken(ana);
  await withClient(token, async (client) => {
    const wrong: [string, Record<string, unknown>][] = [
      ["ler_dados", { colecao: "users" }],
      ["ler_dados", { colecao: "toString" }],
      ["ler_dados", {}],
      ["ler_dados", { colecao: "extras", de: "2026-02-31" }],
      ["ler_dados", { colecao: "extras", de: "2026-03-02", ate: "2026-03-01" }],
      ["ler_dados", { colecao: "gastos_fixos", de: "2026-03-01" }],
      ["ler_dados", { colecao: "extras", limite: 100000 }],
      ["buscar", { termo: "x", mes: "2026-13" }],
      ["agregar_gastos", { de: "2026-13-01" }],
      ["apagar_tudo", {}],
    ];
    for (const [name, args] of wrong) {
      const result = await call(client, name, args);
      assert.equal(result.isError, true, JSON.stringify(args));
      assert.ok(!/prisma|select|invocation/i.test(result.erro), result.erro);
    }
  });
});

test("nenhuma ferramenta altera os dados do usuario", async () => {
  const snapshot = async () =>
    JSON.stringify(
      await prisma.user.findUnique({
        where: { id: bia.id },
        include: {
          expenses: true, creditCards: true, incomeSources: { include: { steps: true } }, investments: true,
          investmentEvents: true, categoryLimits: true, spendingProfile: true, projectionSettings: true, personalExpenses: true,
          extras: true, cofreMovements: true, monthCloses: true, cofreState: true, bankConnection: true,
          bankSnapshots: true, insightsCache: true, assistantMessages: true, advisorMessages: true,
        },
      }),
    );
  const { token } = await newToken(bia);
  const beforeCalls = await snapshot();
  await withClient(token, async (client) => {
    const { tools } = await client.listTools();
    assert.equal(tools.length, 8);
    for (const tool of tools) {
      assert.equal(tool.annotations?.readOnlyHint, true, tool.name);
      await call(client, tool.name, { colecao: "extras", termo: "x", valor: 10 });
    }
  });
  assert.equal(await snapshot(), beforeCalls);
});

test("limite de 10 tokens vale mesmo com pedidos simultaneos", async () => {
  await prisma.apiToken.deleteMany({ where: { userId: bia.id } });
  const results = await Promise.all(
    Array.from({ length: 14 }, (_, i) => app(bia, "POST", "/mcp-tokens", { name: `t${i}` })),
  );
  assert.equal(results.filter((r) => r.status === 201).length, 10);
  assert.equal(results.filter((r) => r.status === 409).length, 4);

  // token vencido nao ocupa vaga
  await prisma.apiToken.updateMany({ where: { userId: bia.id }, data: { expiresAt: new Date(0) } });
  await newToken(bia);
});
