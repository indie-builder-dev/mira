import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api";

export type McpToken = {
  id: string;
  name: string;
  lastFour: string;
  expiresAt: string;
  lastUsedAt: string | null;
  createdAt: string;
};

const mcpTokensKey = ["mcp-tokens"] as const;

export function useMcpTokens() {
  return useQuery({
    queryKey: mcpTokensKey,
    queryFn: () => api.get<{ tokens: McpToken[] }>("/mcp-tokens").then((r) => r.tokens),
  });
}

// a resposta traz o valor do token, que a API so mostra esta vez. gcTime 0: assim que a tela
// solta a mutation, o valor sai tambem da memoria do TanStack Query
export function useCreateMcpToken() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => api.post<{ apiToken: McpToken; token: string }>("/mcp-tokens", { name }),
    gcTime: 0,
    onSuccess: () => qc.invalidateQueries({ queryKey: mcpTokensKey }),
  });
}

export function useDeleteMcpToken() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.del<null>(`/mcp-tokens/${id}`),
    // tambem no erro: um 404 significa que o token ja foi excluido em outra aba
    onSettled: () => qc.invalidateQueries({ queryKey: mcpTokensKey }),
  });
}
