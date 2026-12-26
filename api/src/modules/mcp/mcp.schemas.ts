import { z } from "zod";
import { dateKey } from "../assistant/assistant.schemas.js";
import { collectionNames } from "./collections.js";

export const MAX_PAGE_SIZE = 200;
export const DEFAULT_PAGE_SIZE = 100;

export const lerDadosArgsSchema = z
  .object({
    colecao: z.enum(collectionNames, {
      errorMap: () => ({ message: "coleção desconhecida, use listar_dados para ver as disponíveis" }),
    }),
    de: dateKey.optional(),
    ate: dateKey.optional(),
    limite: z.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
    pular: z.number().int().min(0).max(1_000_000).default(0),
  })
  .refine((a) => !a.de || !a.ate || a.de <= a.ate, "período inválido: 'de' precisa vir antes de 'ate'");
