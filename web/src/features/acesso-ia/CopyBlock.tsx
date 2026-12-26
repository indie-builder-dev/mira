import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";

// bloco de texto com botao de copiar (token, comando de terminal, trecho de configuracao)
export function CopyBlock({ label, value }: { label: string; value: string }) {
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");

  useEffect(() => {
    if (status !== "copied") return;
    const timer = setTimeout(() => setStatus("idle"), 2000);
    return () => clearTimeout(timer);
  }, [status]);

  function copy() {
    navigator.clipboard.writeText(value).then(
      () => setStatus("copied"),
      () => setStatus("failed"),
    );
  }

  const Icon = status === "copied" ? Check : Copy;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm text-muted">{label}</span>
        <button
          type="button"
          onClick={copy}
          aria-label={`Copiar ${label}`}
          className="flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs text-muted outline-none transition hover:bg-white/5 hover:text-heading focus-visible:ring-2 focus-visible:ring-brand/40"
        >
          <Icon className="h-3.5 w-3.5" />
          {status === "copied" ? "Copiado" : "Copiar"}
        </button>
        {/* fora do botao: o aria-label dele esconderia a mudanca do leitor de tela */}
        <span role="status" className="sr-only">
          {status === "copied" ? `${label} copiado` : ""}
        </span>
      </div>
      <pre className="whitespace-pre-wrap break-all rounded-xl border border-border bg-surface-2 px-4 py-3 text-xs text-heading">
        {value}
      </pre>
      {status === "failed" && (
        <p role="alert" className="text-xs text-negative">Não foi possível copiar. Selecione o texto e copie manualmente.</p>
      )}
    </div>
  );
}
