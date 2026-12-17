import { lazy, Suspense } from "react";
import { useRoute, href } from "./router";
import { ChoicesProvider } from "./state";
import { Overview } from "./pages/Overview";
import { Workbench } from "./pages/Workbench";
import { Experiments } from "./pages/Experiments";
import { Method } from "./pages/Method";

// The live run pulls in the provider SDK, so it loads only when opened.
const TryIt = lazy(() => import("./pages/TryIt").then((m) => ({ default: m.TryIt })));

const NAV: { key: string; label: string; to: string }[] = [
  { key: "", label: "Overview", to: href() },
  { key: "matters", label: "Workbench", to: href("matters", "northstar-3-kestrel") },
  { key: "experiments", label: "Experiments", to: href("experiments") },
  { key: "try", label: "Try it", to: href("try") },
  { key: "method", label: "Method", to: href("method") },
];

export function App() {
  const route = useRoute();
  const section = route[0] ?? "";
  let page;
  if (section === "matters") page = <Workbench matterId={route[1]} />;
  else if (section === "experiments") page = <Experiments />;
  else if (section === "try")
    page = (
      <Suspense fallback={<div className="page">Loading…</div>}>
        <TryIt />
      </Suspense>
    );
  else if (section === "method") page = <Method />;
  else page = <Overview />;
  return (
    <ChoicesProvider>
      <header className="topbar">
        <div className="topbar-inner">
          <a className="brand" href={href()}>
            <span className="brand-mark" aria-hidden>
              <i style={{ background: "#93c5fd", width: "78%" }} />
              <i style={{ background: "#f87171", width: "100%" }} />
              <i style={{ background: "#e8eefc", width: "62%" }} />
            </span>
            Redline Loop
          </a>
          <nav className="nav" aria-label="Main">
            {NAV.map((n) => (
              <a key={n.key} href={n.to} className={section === n.key ? "active" : ""}>
                {n.label}
              </a>
            ))}
          </nav>
          <span className="spacer" />
          <a className="gh" href="https://github.com/RobOHt/redline-loop">
            GitHub
          </a>
        </div>
      </header>
      <main>{page}</main>
      <footer className="page" style={{ paddingTop: 0, paddingBottom: 30 }}>
        <div className="footer">
          Redline Loop is an independent prototype by Robin Zhong, built for an application to Blackletter's Machine Learning Engineer role and not affiliated with Blackletter. Clients, companies and lawyers in the demo are fictional, and
          nothing here is legal advice.
        </div>
      </footer>
    </ChoicesProvider>
  );
}
