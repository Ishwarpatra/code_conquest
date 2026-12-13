import { brand } from "../brand";
import { Logo } from "./ui";

export function ConfigErrorScreen({ problems }: { problems: string[] }) {
  return (
    <div className="app">
      <header className="topbar">
        <span className="brand">
          <Logo />
          <span>{brand.appName}</span>
        </span>
      </header>
      <main id="main" className="config-error">
        <div className="card">
          <p className="eyebrow">Setup needed</p>
          <h1>Finish configuring the frontend</h1>
          <p className="lede">The app can't start until these environment variables are fixed:</p>
          <ul className="problems">
            {problems.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
          <p className="dim">
            Copy <code>.env.example</code> to <code>.env.local</code>, fill in the CDK stack outputs, then restart{" "}
            <code>pnpm dev</code>. The README has the full steps.
          </p>
        </div>
      </main>
    </div>
  );
}
