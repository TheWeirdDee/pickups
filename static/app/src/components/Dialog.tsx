import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import Heading from "@atlaskit/heading";

/** The browser's own modal: it traps focus, closes on Escape and needs no script to do either. */
export function Dialog({ title, onClose, children, actions }: { title: string; onClose: () => void; children: ReactNode; actions: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    return () => element?.close();
  }, []);
  return (
    <dialog ref={dialog} aria-label={title} onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <Heading as="h2" size="medium">{title}</Heading>
      <div className="dialog-body">{children}</div>
      <div className="row dialog-actions">{actions}</div>
    </dialog>
  );
}
