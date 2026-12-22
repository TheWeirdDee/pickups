import { useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import Button from "@atlaskit/button/new";
import Lozenge from "@atlaskit/lozenge";
import SectionMessage from "@atlaskit/section-message";
import Spinner from "@atlaskit/spinner";
import type { CellState } from "../../../../src/core/pinning";
import type { DiffPart } from "../../../../src/core/text";
import type { PickupStatus, Verdict } from "../../../../src/core/types";
import { copy } from "../content/copy";
import { messageOf } from "../lib/bridge";

export function Skeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="skeleton" role="status" aria-label={copy.common.loading}>
      {Array.from({ length: rows }, (_, index) => <div key={index} />)}
    </div>
  );
}

export function Failure({ message, retry }: { message: string; retry?: () => void }) {
  return (
    <div className="block" role="alert">
      <SectionMessage appearance="error">
        <p>{message}</p>
        {retry && <Button spacing="compact" onClick={retry}>{copy.common.tryAgain}</Button>}
      </SectionMessage>
    </div>
  );
}

export function Note({ tone = "information", children }: { tone?: "information" | "warning" | "success"; children: ReactNode }) {
  return <div className="block"><SectionMessage appearance={tone}>{children}</SectionMessage></div>;
}

export function Empty({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return <div className="empty"><p>{children}</p>{action}</div>;
}

export function Busy({ children }: { children: ReactNode }) {
  return <p className="busy" role="status"><Spinner size="small" /> {children}</p>;
}

export function StateChip({ state }: { state: CellState }) {
  return <span className={`chip ${state}`}>{copy.matrix.states[state]}</span>;
}

const STATUS_TONE = { needs_verdict: "moved", approved: "new", sent: "inprogress", in_step: "success" } as const;

export function StatusChip({ status }: { status: PickupStatus }) {
  return <Lozenge appearance={STATUS_TONE[status]}>{copy.changes.status[status]}</Lozenge>;
}

export function VerdictLabel({ verdict }: { verdict: Verdict }) {
  return <strong className={`verdict ${verdict}`}>{copy.changes.verdict[verdict]}</strong>;
}

export function Diff({ parts, side }: { parts: readonly DiffPart[]; side: "before" | "after" }) {
  return (
    <span dir="auto" className="script">
      {parts.map((part, index) => {
        if (!part.changed) return <span key={index}>{part.text}</span>;
        return side === "before" ? <del key={index}>{part.text}</del> : <ins key={index}>{part.text}</ins>;
      })}
    </span>
  );
}

export function Field({ label, error, hint, children }: { label: string; error?: string | null; hint?: ReactNode; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children(id)}
      {hint && <p className="hint">{hint}</p>}
      {error && <p className="field-error" role="alert">{error}</p>}
    </div>
  );
}

/** Runs one action at a time and keeps its error message. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (work: () => Promise<void>): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run, clear: () => setError(null) };
}

export function DropZone({ prompt, onFile }: { prompt: string; onFile: (file: File) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  return (
    <div
      className={over ? "drop over" : "drop"}
      onDragOver={(event) => { event.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        const file = event.dataTransfer.files[0];
        if (file) onFile(file);
      }}
    >
      <p>{prompt}</p>
      <Button onClick={() => input.current?.click()}>{copy.importing.browse}</Button>
      <input
        ref={input} type="file" accept=".xlsx,.csv" hidden aria-label={copy.importing.browse}
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) onFile(file);
          event.target.value = "";
        }}
      />
    </div>
  );
}
