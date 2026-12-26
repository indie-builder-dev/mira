import { z } from "zod";

export const tokenCreateSchema = z.object({
  name: z.string().trim().min(1, "Dê um nome ao token").max(60, "Nome muito longo"),
});
