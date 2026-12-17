import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { ScopeChoice } from "./components/Panels";

interface Choices {
  choices: Record<string, ScopeChoice>;
  choose: (decisionId: string, c: ScopeChoice) => void;
  reset: () => void;
}

const Ctx = createContext<Choices>({ choices: {}, choose: () => {}, reset: () => {} });
const KEY = "redline-loop:choices";

/** The reviewer's answers to "new standard or this deal only?", kept in this browser. */
export function ChoicesProvider({ children }: { children: ReactNode }) {
  const [choices, setChoices] = useState<Record<string, ScopeChoice>>(() => {
    try {
      return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, ScopeChoice>;
    } catch {
      return {};
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(choices));
    } catch {
      /* storage can be unavailable in private windows */
    }
  }, [choices]);
  return (
    <Ctx.Provider value={{ choices, choose: (id, c) => setChoices((x) => ({ ...x, [id]: c })), reset: () => setChoices({}) }}>{children}</Ctx.Provider>
  );
}

export const useChoices = () => useContext(Ctx);
