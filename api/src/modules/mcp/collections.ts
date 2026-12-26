import type { Prisma } from "@prisma/client";
import { prisma } from "../../prisma.js";

// catalogo dos dados que um agente pode ler pelo MCP. cada colecao diz explicitamente quais
// campos saem: coluna nova no banco nao vaza sozinha, precisa ser incluida aqui.
// ficam de fora de proposito: senha, email, identificador da conexao no Pluggy, tokens de
// acesso e os caches de IA (insights e area dos gastos, que sao derivados destes dados).

export type DateRange = { start?: Date; end?: Date }; // fim exclusivo
type Page = { range: DateRange; skip: number; take: number };

type Collection = {
  description: string;
  hasDate: boolean; // false = colecao sem data, nao aceita filtro de periodo
  count: (userId: string, range: DateRange) => Promise<number>;
  list: (userId: string, page: Page) => Promise<unknown[]>;
};

// periodo -> filtro do Prisma. undefined num dos lados deixa aquele lado aberto
function between({ start, end }: DateRange) {
  return { gte: start, lt: end };
}

function day(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function decimal(value: Prisma.Decimal | null): number | null {
  return value === null ? null : value.toNumber();
}

// toda listagem desempata por id: sem uma ordem total, a paginacao poderia repetir ou pular itens
export const collections = {
  gastos_fixos: {
    description: "Gastos fixos que se repetem todo mês (aluguel, assinaturas). Sem data.",
    hasDate: false,
    count: (userId) => prisma.expense.count({ where: { userId } }),
    list: async (userId, { skip, take }) => {
      const rows = await prisma.expense.findMany({
        where: { userId },
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        skip,
        take,
      });
      return rows.map((e) => ({ id: e.id, nome: e.name, valorMensal: e.amount.toNumber(), cadastradoEm: day(e.createdAt) }));
    },
  },
  cartoes: {
    description:
      "Cartões de crédito com o gasto mensal médio informado pelo usuário. O app não guarda fatura nem compra do cartão.",
    hasDate: false,
    count: (userId) => prisma.creditCard.count({ where: { userId } }),
    list: async (userId, { skip, take }) => {
      const rows = await prisma.creditCard.findMany({
        where: { userId },
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        skip,
        take,
      });
      return rows.map((c) => ({
        id: c.id,
        nome: c.name,
        banco: c.bank,
        bandeira: c.brand,
        gastoMensalMedio: c.avgMonthlySpend.toNumber(),
        entraNoGastoMensal: c.includeInMonthly,
        cadastradoEm: day(c.createdAt),
      }));
    },
  },
  fontes_de_renda: {
    description:
      "Fontes de renda mensais, com crescimento anual esperado, ano de início (nulo = já ativa) e valores definidos para anos futuros.",
    hasDate: false,
    count: (userId) => prisma.incomeSource.count({ where: { userId } }),
    list: async (userId, { skip, take }) => {
      const rows = await prisma.incomeSource.findMany({
        where: { userId },
        include: { steps: { orderBy: { year: "asc" } } },
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        skip,
        take,
      });
      return rows.map((i) => ({
        id: i.id,
        nome: i.name,
        valorMensal: i.monthlyAmount.toNumber(),
        crescimentoAnualPct: i.annualGrowthPct.toNumber(),
        comecaEm: i.startYear,
        cadastradoEm: day(i.createdAt),
        valoresFuturos: i.steps.map((s) => ({ ano: s.year, valorMensal: s.monthlyAmount.toNumber() })),
      }));
    },
  },
  gastos_pessoais: {
    description: "Compras do dia a dia, uma por linha, com categoria e data.",
    hasDate: true,
    count: (userId, range) => prisma.personalExpense.count({ where: { userId, spentAt: between(range) } }),
    list: async (userId, { range, skip, take }) => {
      const rows = await prisma.personalExpense.findMany({
        where: { userId, spentAt: between(range) },
        orderBy: [{ spentAt: "desc" }, { id: "asc" }],
        skip,
        take,
      });
      return rows.map((p) => ({
        id: p.id,
        nome: p.name,
        categoria: p.category,
        valor: p.amount.toNumber(),
        data: day(p.spentAt),
      }));
    },
  },
  limites_por_categoria: {
    description: "Teto mensal por categoria de gasto pessoal. Origem 'user' = definido pelo usuário, 'ai' = sugerido pela IA.",
    hasDate: false,
    count: (userId) => prisma.categoryLimit.count({ where: { userId } }),
    list: async (userId, { skip, take }) => {
      const rows = await prisma.categoryLimit.findMany({
        where: { userId },
        orderBy: { category: "asc" }, // unica por usuario, ja e uma ordem total
        skip,
        take,
      });
      return rows.map((l) => ({
        id: l.id,
        categoria: l.category,
        tetoMensal: l.amount.toNumber(),
        origem: l.source,
      }));
    },
  },
  extras: {
    description: "Ganhos e gastos pontuais (bônus, conserto), que ajustam só o mês em que aconteceram.",
    hasDate: true,
    count: (userId, range) => prisma.extra.count({ where: { userId, occurredAt: between(range) } }),
    list: async (userId, { range, skip, take }) => {
      const rows = await prisma.extra.findMany({
        where: { userId, occurredAt: between(range) },
        orderBy: [{ occurredAt: "desc" }, { id: "asc" }],
        skip,
        take,
      });
      return rows.map((e) => ({
        id: e.id,
        tipo: e.kind,
        descricao: e.description,
        categoria: e.category,
        valor: e.amount.toNumber(),
        data: day(e.occurredAt),
      }));
    },
  },
  investimentos: {
    description:
      "Investimentos e bens do patrimônio, com valor atual, rendimento anual esperado e aporte mensal planejado.",
    hasDate: false,
    count: (userId) => prisma.investment.count({ where: { userId } }),
    list: async (userId, { skip, take }) => {
      const rows = await prisma.investment.findMany({
        where: { userId },
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        skip,
        take,
      });
      return rows.map((i) => ({
        id: i.id,
        tipo: i.kind,
        nome: i.name,
        categoria: i.category,
        valorAtual: i.value.toNumber(),
        rendimentoAnualPct: decimal(i.expectedReturnPct),
        aporteMensalPlanejado: decimal(i.monthlyContribution),
        notas: i.notes,
        cadastradoEm: day(i.createdAt),
      }));
    },
  },
  eventos_de_investimento: {
    description:
      "Linha do tempo de cada ativo (saldo inicial, aporte, rendimento, resgate, valorização, depreciação). A soma das variações é o valor atual.",
    hasDate: true,
    count: (userId, range) => prisma.investmentEvent.count({ where: { userId, occurredAt: between(range) } }),
    list: async (userId, { range, skip, take }) => {
      const rows = await prisma.investmentEvent.findMany({
        where: { userId, occurredAt: between(range) },
        include: { investment: { select: { name: true } } },
        orderBy: [{ occurredAt: "desc" }, { id: "asc" }],
        skip,
        take,
      });
      return rows.map((e) => ({
        id: e.id,
        investimentoId: e.investmentId,
        investimento: e.investment.name,
        tipo: e.type,
        variacao: e.delta.toNumber(),
        notas: e.notes,
        data: day(e.occurredAt),
      }));
    },
  },
  movimentos_do_cofre: {
    description: "Entradas e saídas do cofre (reserva). Saldo = entradas menos saídas.",
    hasDate: true,
    count: (userId, range) => prisma.cofreMovement.count({ where: { userId, occurredAt: between(range) } }),
    list: async (userId, { range, skip, take }) => {
      const rows = await prisma.cofreMovement.findMany({
        where: { userId, occurredAt: between(range) },
        orderBy: [{ occurredAt: "desc" }, { id: "asc" }],
        skip,
        take,
      });
      return rows.map((m) => ({
        id: m.id,
        direcao: m.direction,
        origem: m.source,
        valor: m.amount.toNumber(),
        notas: m.notes,
        investimentoId: m.investmentId,
        data: day(m.occurredAt),
      }));
    },
  },
  acompanhamento_do_cofre: {
    description: "Primeiro mês que o cofre passou a acompanhar. Os fechamentos contam a partir dele.",
    hasDate: false,
    count: (userId) => prisma.cofreState.count({ where: { userId } }),
    list: async (userId, { skip, take }) => {
      const rows = await prisma.cofreState.findMany({ where: { userId }, skip, take });
      return rows.map((s) => ({ mesInicial: s.startMonth }));
    },
  },
  fechamentos_de_mes: {
    description:
      "Fechamento mensal: sobra calculada pelo app, aportes e sobra confirmada pelo usuário, com o motivo quando diferem.",
    hasDate: false,
    count: (userId) => prisma.monthClose.count({ where: { userId } }),
    list: async (userId, { skip, take }) => {
      const rows = await prisma.monthClose.findMany({
        where: { userId },
        orderBy: { month: "desc" }, // unico por usuario
        skip,
        take,
      });
      return rows.map((c) => ({
        id: c.id,
        mes: c.month,
        sobraCalculada: c.computedSurplus.toNumber(),
        aportes: c.contributionsApplied.toNumber(),
        sobraConfirmada: c.confirmedSurplus.toNumber(),
        motivo: c.reason,
      }));
    },
  },
  conta_bancaria: {
    description: "Banco conectado e último saldo lido. No máximo um por usuário.",
    hasDate: false,
    count: (userId) => prisma.bankConnection.count({ where: { userId } }),
    list: async (userId, { skip, take }) => {
      const rows = await prisma.bankConnection.findMany({ where: { userId }, skip, take });
      return rows.map((b) => ({
        banco: b.institutionName,
        situacao: b.status,
        saldo: b.currentBalance.toNumber(),
        saldoLidoEm: b.currentBalanceAt,
      }));
    },
  },
  saldos_de_abertura: {
    description: "Saldo do banco no início de cada mês. 'parcial' = lido com o mês já em andamento.",
    hasDate: false,
    count: (userId) => prisma.bankBalanceSnapshot.count({ where: { userId } }),
    list: async (userId, { skip, take }) => {
      const rows = await prisma.bankBalanceSnapshot.findMany({
        where: { userId },
        orderBy: { month: "desc" }, // unico por usuario
        skip,
        take,
      });
      return rows.map((s) => ({
        mes: s.month,
        saldoDeAbertura: s.openingBalance.toNumber(),
        parcial: s.partial,
      }));
    },
  },
  perfil_de_gastos: {
    description: "Texto livre em que o usuário descreve gatilhos, objetivos e contexto.",
    hasDate: false,
    count: (userId) => prisma.spendingProfile.count({ where: { userId } }),
    list: async (userId, { skip, take }) => {
      const rows = await prisma.spendingProfile.findMany({ where: { userId }, skip, take });
      return rows.map((p) => ({ texto: p.triggers, atualizadoEm: p.updatedAt }));
    },
  },
  premissas_de_projecao: {
    description: "Quantos anos o usuário escolheu projetar.",
    hasDate: false,
    count: (userId) => prisma.projectionSettings.count({ where: { userId } }),
    list: async (userId, { skip, take }) => {
      const rows = await prisma.projectionSettings.findMany({ where: { userId }, skip, take });
      return rows.map((p) => ({ horizonteAnos: p.horizonYears }));
    },
  },
  conversas_com_a_consultora: {
    description: "Histórico do chat de compras com a consultora de IA do Mira.",
    hasDate: true,
    count: (userId, range) => prisma.advisorMessage.count({ where: { userId, createdAt: between(range) } }),
    list: async (userId, { range, skip, take }) => {
      const rows = await prisma.advisorMessage.findMany({
        where: { userId, createdAt: between(range) },
        orderBy: [{ createdAt: "desc" }, { role: "asc" }, { id: "asc" }],
        skip,
        take,
      });
      return rows.map((m) => ({ id: m.id, autor: m.role, texto: m.content, enviadaEm: m.createdAt }));
    },
  },
  conversas_com_a_mira: {
    description: "Histórico do chat com a assistente geral do Mira.",
    hasDate: true,
    count: (userId, range) => prisma.assistantMessage.count({ where: { userId, createdAt: between(range) } }),
    list: async (userId, { range, skip, take }) => {
      const rows = await prisma.assistantMessage.findMany({
        where: { userId, createdAt: between(range) },
        orderBy: [{ createdAt: "desc" }, { role: "asc" }, { id: "asc" }],
        skip,
        take,
      });
      return rows.map((m) => ({ id: m.id, autor: m.role, texto: m.content, enviadaEm: m.createdAt }));
    },
  },
} satisfies Record<string, Collection>;

export type CollectionName = keyof typeof collections;
export const collectionNames = Object.keys(collections) as [CollectionName, ...CollectionName[]];

export function getCollection(name: CollectionName): Collection {
  return collections[name];
}
