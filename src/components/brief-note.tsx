import { briefDataPath, type Brief } from "@/lib/brief";

const REPO = "https://github.com/hkgunawan/market-dashboard";

// The written brief above the tables. Rendered from src/data/brief.json, which
// the daily job commits — no LLM call happens on a page view.
//
// Absent or empty brief renders nothing: the tables are the product, and a
// missing paragraph should be invisible rather than an error state.
export default function BriefNote({ brief }: { brief: Brief | null }) {
  if (!brief?.text) return null;

  const written = new Date(brief.generatedAt);
  const stamp = Number.isNaN(written.getTime())
    ? null
    : `${written.toISOString().slice(0, 16).replace("T", " ")} UTC`;
  const link = (path: string, label: string) => (
    <a href={`${REPO}/${path}`} target="_blank" rel="noopener noreferrer" className="text-[#58a6ff] hover:underline">
      {label}
    </a>
  );

  return (
    <aside className="mb-6 rounded border border-[#21262d] bg-[#0d1117] p-4">
      <div className="mb-2 flex flex-wrap items-baseline gap-x-2 font-mono text-[11px] text-[#7d8590]">
        <span className="text-[#8b949e]">what stands out</span>
        <span aria-hidden>·</span>
        {/* Labelled as machine-written on purpose: the reader should weigh it
            differently from the filing data, which comes straight from SEC Form 4. */}
        <span>written by {brief.model}</span>
        {stamp && (
          <>
            <span aria-hidden>·</span>
            <span>{stamp}</span>
          </>
        )}
      </div>
      <p className="font-mono text-xs leading-relaxed text-[#8b949e]">{brief.text}</p>
      {/* Says what the automated check guarantees, and no more: it verifies
          facts against the rows, not whether the observation is insightful. The tables
          move on during the day, so it also links to the rows of that moment. */}
      <p className="mt-2 font-mono text-[11px] leading-relaxed text-[#7d8590]">
        Written once a day from {link(`blob/main/${briefDataPath(brief)}`, "these filings ↗")}, and the tables below are
        newer. Code checked it before publishing: every ticker and dollar figure must match the filings, &ldquo;the
        largest&rdquo; must really be the largest, and no buy/sell language. {link("tree/main/evals", "How it is tested ↗")}
      </p>
    </aside>
  );
}
