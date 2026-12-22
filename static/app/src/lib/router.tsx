import { createContext, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import type { HistoryLike } from "./bridge";

interface Router {
  parts: string[];
  go(...parts: string[]): void;
}

const RouterContext = createContext<Router>({ parts: [], go: () => undefined });

export function RouterProvider({ history, children }: { history: HistoryLike; children: ReactNode }) {
  const [path, setPath] = useState(history.location.pathname);
  useEffect(() => history.listen(() => setPath(history.location.pathname)), [history]);
  const value = useMemo<Router>(() => ({
    parts: path.split("/").filter((part) => part !== "").map(decodeURIComponent),
    go: (...parts) => {
      history.push(pathOf(...parts));
      setPath(history.location.pathname);
    },
  }), [history, path]);
  return <RouterContext.Provider value={value}>{children}</RouterContext.Provider>;
}

export function pathOf(...parts: string[]): string {
  return `/${parts.map(encodeURIComponent).join("/")}`;
}

export function useRouter(): Router {
  return useContext(RouterContext);
}

/** An in-app link that still reads as a link to keyboards and screen readers. */
export function Go({ to, children, current, className }: { to: string[]; children: ReactNode; current?: boolean; className?: string }) {
  const { go } = useRouter();
  return (
    <a
      href={`#${pathOf(...to)}`} className={className ?? "link"} aria-current={current ? "page" : undefined}
      onClick={(event) => {
        event.preventDefault();
        go(...to);
      }}
    >
      {children}
    </a>
  );
}
