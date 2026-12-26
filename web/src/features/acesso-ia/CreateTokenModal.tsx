import { useState, type FormEvent } from "react";
import { Button } from "../../components/ui/Button";
import { Modal } from "../../components/ui/Modal";
import { TextField } from "../../components/ui/TextField";
import { API_URL } from "../../lib/api";
import { useCreateMcpToken } from "./acesso-ia.api";
import { CopyBlock } from "./CopyBlock";

const MCP_URL = `${API_URL}/mcp`;

// --scope user: sem isso o Claude Code registra o Mira so na pasta em que o comando rodou
function claudeCommand(token: string): string {
  return `claude mcp add --scope user --transport http mira ${MCP_URL} --header "Authorization: Bearer ${token}"`;
}

// bloco no config.toml em vez de "codex mcp add": o comando so aceita o token por variavel de
// ambiente, que o app do Codex nao enxerga quando nao e aberto pelo terminal
function codexConfig(token: string): string {
  return `[mcp_servers.mira]\nurl = "${MCP_URL}"\nhttp_headers = { Authorization = "Bearer ${token}" }`;
}

type Props = { isOpen: boolean; onOpenChange: (open: boolean) => void };

export function CreateTokenModal({ isOpen, onOpenChange }: Props) {
  const [name, setName] = useState("");
  const create = useCreateMcpToken();
  const token = create.data?.token;

  // ao fechar, descarta o nome e o token da memoria: ele nao pode reaparecer na proxima abertura
  function handleOpenChange(open: boolean) {
    if (!open) {
      if (create.isPending) return; // fechar agora perderia o token que esta sendo criado
      setName("");
      create.reset();
    }
    onOpenChange(open);
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim() || create.isPending) return;
    create.mutate(name.trim());
  }

  return (
    <Modal
      isOpen={isOpen}
      onOpenChange={handleOpenChange}
      title={token ? "Token Criado" : "Criar Token"}
      className="sm:max-w-xl"
      isDismissable={!token}
    >
      {token ? (
        <div className="flex flex-col gap-5">
          <p className="text-sm text-muted">
            Copie agora, este token não será mostrado de novo. Quem tiver acesso a ele consegue ler seus dados do Mira.
          </p>
          <CopyBlock label="Token" value={token} />
          <CopyBlock label="Claude Code, rode no terminal" value={claudeCommand(token)} />
          <CopyBlock label="Codex, cole em ~/.codex/config.toml" value={codexConfig(token)} />
          <div className="flex justify-end">
            <Button onPress={() => handleOpenChange(false)}>Concluir</Button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="flex flex-col gap-5">
          <TextField
            label="Nome"
            placeholder="Ex: Claude Code do notebook"
            value={name}
            onChange={setName}
            maxLength={60}
            autoFocus
          />
          <p className="text-sm text-muted">O token vale por 90 dias e só permite leitura.</p>
          {create.error && <p className="text-sm text-negative">{create.error.message}</p>}
          <div className="flex justify-end gap-3">
            <Button variant="ghost" onPress={() => handleOpenChange(false)} isDisabled={create.isPending}>
              Cancelar
            </Button>
            <Button type="submit" isPending={create.isPending} isDisabled={!name.trim() || create.isPending}>
              {create.isPending ? "Criando..." : "Criar Token"}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
