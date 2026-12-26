import { useState } from "react";
import { KeyRound, Plus, Trash2 } from "lucide-react";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { useDeleteMcpToken, useMcpTokens, type McpToken } from "./acesso-ia.api";
import { CreateTokenModal } from "./CreateTokenModal";

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("pt-BR");
}

function TokenRow({ token, onDelete }: { token: McpToken; onDelete: () => void }) {
  const expired = new Date(token.expiresAt) <= new Date();
  return (
    <div className="flex items-center gap-3 px-4 py-4 sm:gap-4 sm:px-5">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm text-heading">{token.name}</p>
        <p className="tnum mt-0.5 text-xs text-faint">
          Final {token.lastFour} ·{" "}
          {expired ? (
            <span className="text-negative">venceu em {formatDate(token.expiresAt)}</span>
          ) : (
            <>vale até {formatDate(token.expiresAt)}</>
          )}{" "}
          · {token.lastUsedAt ? `usado em ${formatDate(token.lastUsedAt)}` : "nunca usado"}
        </p>
      </div>
      <button
        type="button"
        onClick={onDelete}
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-faint outline-none transition hover:bg-white/5 hover:text-negative focus-visible:ring-2 focus-visible:ring-brand/40"
        aria-label={`Excluir token ${token.name}`}
      >
        <Trash2 className="h-4 w-4" />
      </button>
    </div>
  );
}

export function AcessoIaPage() {
  const { data: tokens, isLoading, error } = useMcpTokens();
  const remove = useDeleteMcpToken();
  const [createOpen, setCreateOpen] = useState(false);
  const [toDelete, setToDelete] = useState<McpToken | undefined>();

  function confirmDelete() {
    if (!toDelete) return;
    // fecha tambem no erro: a mensagem aparece na pagina, que o dialogo estaria cobrindo
    remove.mutate(toDelete.id, { onSettled: () => setToDelete(undefined) });
  }

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-3xl font-light tracking-tighter text-heading">Acesso para IA</h1>
          <p className="mt-1 text-sm text-muted">
            Conecte agentes como Claude Code e Codex para ler e analisar seus dados do Mira.
          </p>
        </div>
        <Button onPress={() => setCreateOpen(true)} className="w-full shrink-0 px-4 py-2.5 sm:w-auto">
          <Plus className="h-4 w-4" />
          Criar Token
        </Button>
      </div>

      <p className="text-sm text-muted">
        O agente lê ganhos, gastos, investimentos, cofre, saldo no banco e suas conversas com a IA do Mira, mas não
        altera nada. O que ele ler é enviado à empresa responsável pelo agente.
      </p>

      {remove.error && <p className="text-sm text-negative">{remove.error.message}</p>}

      <Card className="divide-y divide-border">
        {isLoading ? (
          <p className="p-6 text-sm text-muted">Carregando...</p>
        ) : error ? (
          <p className="p-6 text-sm text-negative">Não foi possível carregar os tokens.</p>
        ) : !tokens?.length ? (
          <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
            <KeyRound className="h-8 w-8 text-faint" />
            <p className="text-sm text-muted">Nenhum token criado ainda.</p>
            <p className="text-xs text-faint">Crie um para conectar seu primeiro agente.</p>
          </div>
        ) : (
          tokens.map((token) => <TokenRow key={token.id} token={token} onDelete={() => setToDelete(token)} />)
        )}
      </Card>

      <CreateTokenModal isOpen={createOpen} onOpenChange={setCreateOpen} />
      <ConfirmDialog
        isOpen={!!toDelete}
        onOpenChange={(open) => !open && setToDelete(undefined)}
        title="Excluir Token"
        description={`O agente que usa "${toDelete?.name}" perde o acesso na hora. Essa ação não pode ser desfeita.`}
        isPending={remove.isPending}
        onConfirm={confirmDelete}
      />
    </div>
  );
}
