import { useCallback, useEffect, useRef, useState } from "react";
import { messageOf } from "./bridge";

export interface Load<T> {
  data: T | null;
  error: string | null;
  reload(): Promise<void>;
}

/** Loads data for a view, keeps the last good copy while refreshing, and drops late answers. */
export function useLoad<T>(load: () => Promise<T>, key: string): Load<T> {
  const [state, setState] = useState<{ key: string; data: T | null; error: string | null }>({ key, data: null, error: null });
  const latest = useRef(load);
  latest.current = load;
  const turn = useRef(0);
  const reload = useCallback(async () => {
    const mine = (turn.current += 1);
    try {
      const data = await latest.current();
      if (mine === turn.current) setState({ key, data, error: null });
    } catch (error) {
      if (mine === turn.current) setState((current) => ({ key, data: current.key === key ? current.data : null, error: messageOf(error) }));
    }
  }, [key]);
  useEffect(() => {
    void reload();
    return () => { turn.current += 1; };
  }, [reload]);
  return { data: state.key === key ? state.data : null, error: state.key === key ? state.error : null, reload };
}
