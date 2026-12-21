import { useEffect, useState } from "react";
import { ApiError, getPeriod, type Period, type Space } from "@/auth/client";
import type { Span } from "./dates";

/** Relit la période à chaque changement de l'espace, sans effacer ce qui est affiché. */
export function usePeriod({ from, until }: Span, space: Space, expired: () => void) {
  const [state, setState] = useState<{ period?: Period; failed: boolean }>({ failed: false });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    getPeriod(from, until).then(
      (period) => active && setState({ period, failed: false }),
      (error: unknown) => {
        if (!active) return;
        if (error instanceof ApiError && error.status === 401) expired();
        else setState(({ period }) => ({ period, failed: true }));
      },
    );
    return () => {
      active = false;
    };
    // Une fonction recréée à chaque rendu ne doit pas relancer la lecture.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, until, space, attempt]);

  const { period, failed } = state;
  const current = period?.from === from && period.until === until ? period : undefined;
  return { period: current, failed, retry: () => setAttempt((count) => count + 1) };
}
