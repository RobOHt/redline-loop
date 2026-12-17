import { useEffect, useState } from "react";

function readHash(): string[] {
  const raw = window.location.hash.slice(1);
  const path = raw.startsWith("/") ? raw.slice(1) : raw;
  return path
    .split("?")[0]
    .split("/")
    .filter(Boolean)
    .map(decodeURIComponent);
}

/** Hash routes, so GitHub Pages can serve every page from one index.html. */
export function useRoute(): string[] {
  const [parts, setParts] = useState<string[]>(readHash);
  useEffect(() => {
    const on = () => {
      setParts(readHash());
      window.scrollTo({ top: 0 });
    };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return parts;
}

export function href(...parts: string[]): string {
  return `#/${parts.map(encodeURIComponent).join("/")}`;
}

export function queryParam(name: string): string | null {
  const q = window.location.hash.split("?")[1] ?? "";
  return new URLSearchParams(q).get(name);
}
