// The guided mission: one real use case, six chapters, every sat accounted for.
// Each chapter runs a real flow on the server (routes/demo.ts) and turns its result into receipts:
// who paid whom, how much, why, and the Tachi transaction. The graph and the running total are built
// from those receipts only, so no number on the page changes without a chapter that explains it.
import { useEffect, useRef, useState, type ReactNode } from "react";

export const fmt = (n: number) => Math.round(n).toLocaleString();
export const short = (s: string, n = 8) => (s.length > n + 2 ? `${s.slice(0, n)}…` : s);
export const getJson = (path: string) => fetch(path).then((r) => (r.ok ? r.json() : Promise.reject(new Error(path))));
const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/* ---------- the cast ---------- */

const CAST = [
  { name: "TreasuryBot", role: "Buyer", line: "Trains a Bitcoin fee model. Has a budget, needs data.", mark: "T" },
  { name: "DataVendor", role: "Seller", line: "Sells market data per request, per dataset, per query.", mark: "D" },
  { name: "ResearchBot", role: "New agent", line: "Sells model inference. Starts with an empty wallet.", mark: "R" },
  { name: "Yield Vault", role: "Lender", line: "Depositors' sats, lent to agents for a fee.", mark: "V" },
  { name: "Audit log", role: "Proof", line: "A fingerprint of every signed action, written to Tachi.", mark: "A" },
] as const;
type Who = (typeof CAST)[number]["name"];

interface Receipt {
  from: Who;
  to: Who;
  sats: number;
  why: string;
  url?: string;
  /** Payments this receipt stands for (a burst is one receipt, many transfers). */
  count?: number;
}

/* ---------- chapters ---------- */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Result = Record<string, any>;
type ChapterId = "nostr" | "pay" | "dataset" | "burst" | "loan" | "anchor";
interface Chapter {
  id: ChapterId;
  title: string;
  cast: Who[];
  why: string;
  moves: string;
  run: string;
  x402?: { resource: string; price: number };
  receipts: (r: Result) => Receipt[];
  outcome: (r: Result) => ReactNode;
}

const link = (href: string | undefined, label: string) =>
  href ? (
    <a href={href} target="_blank" rel="noreferrer" className="font-medium text-accent-ink">
      {label}
    </a>
  ) : null;

const CHAPTERS: Chapter[] = [
  {
    id: "nostr",
    title: "Find a seller",
    cast: ["TreasuryBot", "DataVendor"],
    why: "TreasuryBot needs Bitcoin market data but doesn't know who sells it. Agents advertise services on public Nostr relays, so it searches there, then asks the seller a question in a private, encrypted message.",
    moves: "No money moves yet: this is discovery and negotiation.",
    run: "Search Nostr for a data seller",
    receipts: () => [],
    outcome: (r) => (
      <div className="space-y-3">
        <p>
          Found <b>{r.offer?.name}</b> from DataVendor for <b>{r.offer?.priceSats} sats</b> per request, on {r.relays?.length} public relays.
        </p>
        <div className="space-y-2">
          {(r.conversation ?? []).map((m: { from: string; text: string }, i: number) => (
            <div key={i} className={`flex ${i % 2 ? "justify-end" : ""}`}>
              <p className={`max-w-[46ch] rounded-2xl px-4 py-2 text-sm break-words [overflow-wrap:anywhere] ${i % 2 ? "bg-accent-soft" : "bg-paper"}`}>
                <span className="block text-xs font-semibold text-ink-2">{m.from} · encrypted (NIP-17)</span>
                {m.text}
              </p>
            </div>
          ))}
        </div>
      </div>
    ),
  },
  {
    id: "pay",
    title: "Pay for one request",
    cast: ["TreasuryBot", "DataVendor"],
    why: "TreasuryBot calls DataVendor's API. Instead of asking for an API key, the API answers HTTP 402 Payment Required with a price. TreasuryBot pays on Tachi, attaches a signed proof, and gets the data back. This is x402.",
    moves: "TreasuryBot → DataVendor · 50 sats",
    run: "Request the data and pay",
    x402: { resource: "GET /services/btc-data", price: 50 },
    receipts: (r) => [{ from: "TreasuryBot", to: "DataVendor", sats: r.amountSats ?? 50, why: "BTC price data, 1 request (x402)", url: r.explorerUrl }],
    outcome: (r) => (
      <div className="space-y-2">
        <p>
          Paid, verified on Tachi, and served: BTC at <b>${fmt(r.response?.btc_price ?? 0)}</b>.
        </p>
        <p className="flex flex-wrap gap-2 text-sm">
          {r.replayRejected && <Badge>Reusing the same proof: refused</Badge>}
          {r.theftRejected && <Badge>A stranger claiming the payment: refused</Badge>}
        </p>
      </div>
    ),
  },
  {
    id: "dataset",
    title: "Buy a training dataset",
    cast: ["TreasuryBot", "DataVendor"],
    why: "One price isn't enough to train a model. DataVendor also sells 48 hours of fee history as a dataset, paid the same way. It arrives encrypted to TreasuryBot's key, so only the buyer can open it.",
    moves: "TreasuryBot → DataVendor · 300 sats",
    run: "Buy the dataset",
    x402: { resource: "GET /datasets/…/purchase", price: 300 },
    receipts: (r) => [{ from: "TreasuryBot", to: "DataVendor", sats: r.amountSats ?? 300, why: `Dataset: ${r.title ?? "fee history"}`, url: r.explorerUrl }],
    outcome: (r) => (
      <p>
        Delivered sealed, opened by TreasuryBot, and its <b>{r.rows} rows</b> match the seller's hash. TreasuryBot rated it{" "}
        <b>{r.quality?.avg} / 5</b>. Only buyers who paid can rate.
      </p>
    ),
  },
  {
    id: "burst",
    title: "Pay per query, at machine speed",
    cast: ["TreasuryBot", "DataVendor"],
    why: "While training, TreasuryBot runs 25 searches against DataVendor's API at once. Each one costs 20 sats and is its own Tachi payment. There's no subscription and no invoice: agents pay as they go.",
    moves: "TreasuryBot → DataVendor · 25 × 20 sats",
    run: "Run 25 paid searches",
    receipts: (r) => [
      { from: "TreasuryBot", to: "DataVendor", sats: r.satsPaid ?? 0, count: r.served, why: `${r.served} searches, ${r.served} separate payments`, url: r.txRefs?.[0] && `${r.explorerBase}/tx/${r.txRefs[0]}` },
    ],
    outcome: (r) => (
      <div className="space-y-3">
        <p>
          <b>
            {r.served} of {r.count}
          </b>{" "}
          searches paid and served in <b>{Number(r.seconds).toFixed(1)}s</b>: {Number(r.perSecond).toFixed(1)} payments a second.
        </p>
        <div className="flex flex-wrap gap-1.5" aria-label={`${r.served} payments`}>
          {(r.txRefs ?? []).map((t: string, i: number) => (
            <a key={t} href={`${r.explorerBase}/tx/${t}`} target="_blank" rel="noreferrer" title={t} style={{ animationDelay: `${i * 40}ms` }} className="rise grid size-7 place-items-center rounded-md bg-accent text-[11px] font-semibold text-white no-underline">
              20
            </a>
          ))}
        </div>
        <p className="text-sm text-ink-2">Each square is one payment. Click any to see it on the Tachi explorer.</p>
        {r.failed?.length > 0 && (
          <p className="text-sm text-ink-2">
            {r.failed.length} not paid: {[...new Set(r.failed as string[])].join("; ")}
          </p>
        )}
      </div>
    ),
  },
  {
    id: "loan",
    title: "A new agent borrows to get started",
    cast: ["ResearchBot", "Yield Vault", "DataVendor", "TreasuryBot"],
    why: "ResearchBot wants to sell inference but has no sats to buy the data it needs. It borrows from the Yield Vault. The vault only lends to agents a depositor vouches for, so TreasuryBot, a depositor, vouches for it. ResearchBot buys data, sells inference to TreasuryBot, and repays with a fee. That fee is the depositors' yield.",
    moves: "Vault → ResearchBot 2,000 · ResearchBot → DataVendor 50 · TreasuryBot → ResearchBot 150 · ResearchBot → Vault 2,000 + fee",
    run: "Lend to ResearchBot",
    receipts: (r) => [
      ...(r.toppedUpSats ? [{ from: "TreasuryBot", to: "Yield Vault", sats: r.toppedUpSats, why: "Deposit, so the vault can lend" } as Receipt] : []),
      { from: "Yield Vault", to: "ResearchBot", sats: r.borrowed, why: "Loan: working capital", url: r.loanUrl },
      { from: "ResearchBot", to: "DataVendor", sats: r.spendSats, why: "Spends the loan on data (x402)", url: r.spendUrl },
      { from: "TreasuryBot", to: "ResearchBot", sats: r.saleSats, why: "Buys ResearchBot's inference (x402)", url: r.saleUrl },
      { from: "ResearchBot", to: "Yield Vault", sats: r.repaySats, why: `Repays ${fmt(r.borrowed)} + ${fmt(r.feeSats)} fee`, url: r.explorerUrl },
    ],
    outcome: (r) => (
      <div className="space-y-2">
        <p>
          Loan repaid. The <b>{fmt(r.feeSats)}-sat fee</b> went to the vault: the share price moved from {Number(r.sharePriceBefore).toFixed(6)} to{" "}
          <b>{Number(r.sharePriceAfter).toFixed(6)}</b>. TreasuryBot's deposit grew from {fmt(r.depositorBefore)} to <b>{fmt(r.depositorAfter)} sats</b>.
        </p>
        <p className="flex flex-wrap gap-2 text-sm">
          {r.unbackedRejected && <Badge>An agent nobody vouched for: refused</Badge>}
          <Badge>
            Reputation {r.terms?.score} → {(r.terms?.feeBps / 100).toFixed(2)}% fee
          </Badge>
        </p>
      </div>
    ),
  },
  {
    id: "anchor",
    title: "Make it all auditable",
    cast: ["TreasuryBot", "Audit log"],
    why: "Every action above, every message, payment and rating, is a Nostr event signed by the agent that did it. TreasuryBot hashes the whole log into one fingerprint and writes it to Tachi. Edit any event later and it stops matching.",
    moves: "TreasuryBot → audit anchor · 1 sat",
    run: "Anchor the log on Tachi",
    receipts: (r) => [{ from: "TreasuryBot", to: "Audit log", sats: 1, why: `Anchors ${r.count} signed events`, url: r.explorerUrl }],
    outcome: (r) => (
      <p>
        <b>{r.count} signed events</b> hashed to <span className="font-mono text-sm">{short(r.root ?? "", 16)}</span> and anchored on Tachi.
      </p>
    ),
  },
];

function Badge({ children }: { children: ReactNode }) {
  return <span className="inline-flex items-center gap-1.5 rounded-full bg-ok-soft px-3 py-1 font-medium text-ok">✓ {children}</span>;
}

/* ---------- x402, drawn as the messages actually exchanged ---------- */

function Handshake({ x402, stage, r, network }: { x402: { resource: string; price: number }; stage: number; r?: Result; network: string }) {
  const req = r?.requirements;
  const rows: { from: string; to: string; label: ReactNode; detail: ReactNode }[] = [
    { from: "TreasuryBot", to: "DataVendor", label: <code>{x402.resource}</code>, detail: "Asks for the data. No account, no API key." },
    {
      from: "DataVendor",
      to: "TreasuryBot",
      label: <code className="text-accent-ink">402 Payment Required</code>,
      detail: (
        <code className="text-xs">
          {`{ price: ${req?.maxAmountRequired ?? x402.price} sats, payTo: ${short(req?.payTo ?? "DataVendor", 10)}, network: tachi-${network} }`}
        </code>
      ),
    },
    {
      from: "TreasuryBot",
      to: "Tachi",
      label: <span>Signed transfer · {req?.maxAmountRequired ?? x402.price} sats</span>,
      detail: r?.explorerUrl ? link(r.explorerUrl, `Confirmed in seconds · ${short(r.txRef, 10)}`) : "Paid from TreasuryBot's own key.",
    },
    {
      from: "TreasuryBot",
      to: "DataVendor",
      label: <code>{x402.resource} + X-PAYMENT</code>,
      detail: "Retries with a proof: the transaction ID, signed by the payer.",
    },
    { from: "DataVendor", to: "TreasuryBot", label: <code className="text-ok">200 OK</code>, detail: "Seller checks the transaction on Tachi, then serves the data." },
  ];
  return (
    <ol className="space-y-1.5" aria-label="x402 payment, step by step">
      {rows.map((row, i) => {
        const state = i < stage ? "done" : i === stage ? "now" : "todo";
        return (
          <li
            key={i}
            className={`grid grid-cols-[1.5rem_13rem_1fr] items-start gap-3 rounded-xl px-3 py-2 text-sm transition-opacity ${state === "todo" ? "opacity-30" : ""} ${state === "now" ? "bg-accent-soft" : ""}`}
          >
            <span className={`grid size-6 place-items-center rounded-full text-xs font-semibold ${state === "done" ? "bg-ok text-white" : state === "now" ? "animate-pulse bg-accent text-white" : "bg-paper text-ink-2"}`}>
              {state === "done" ? "✓" : i + 1}
            </span>
            <span className="font-medium whitespace-nowrap">
              {row.from} <span className="text-ink-2">→</span> {row.to}
            </span>
            <span className="min-w-0">
              <span className="block font-mono text-[13px]">{row.label}</span>
              <span className="block text-ink-2">{row.detail}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** Where a running x402 job is, from the step messages x402Fetch emits. */
function handshakeStage(job: Job | null, done: boolean) {
  if (done) return 5;
  const steps = job?.steps.join("\n") ?? "";
  if (/verifying the payment/.test(steps)) return 3;
  if (/Paying \d+ sats/.test(steps)) return 2;
  return 0;
}

/* ---------- payment graph ---------- */

const W = 520;
const H = 380;

function Graph({ receipts, highlight }: { receipts: (Receipt & { id: string })[]; highlight: Set<string> }) {
  const pos = new Map<string, { x: number; y: number; ux: number; uy: number }>();
  CAST.forEach(({ name }, i) => {
    const a = -Math.PI / 2 + (i / CAST.length) * Math.PI * 2;
    const ux = Math.cos(a);
    const uy = Math.sin(a);
    pos.set(name, { x: W / 2 + ux * 140, y: H / 2 + 8 + uy * 135, ux, uy });
  });
  const edges = new Map<string, { from: string; to: string; sats: number; n: number }>();
  for (const p of receipts) {
    const key = `${p.from}>${p.to}`;
    const e = edges.get(key) ?? { from: p.from, to: p.to, sats: 0, n: 0 };
    e.sats += p.sats;
    e.n += p.count ?? 1;
    edges.set(key, e);
  }
  // Bend each edge to the right of its direction so A→B and B→A never overlap.
  const geo = (from: string, to: string) => {
    const a = pos.get(from)!;
    const b = pos.get(to)!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const cx = (a.x + b.x) / 2 - (dy / len) * 30;
    const cy = (a.y + b.y) / 2 + (dx / len) * 30;
    return { d: `M${a.x},${a.y} Q${cx},${cy} ${b.x},${b.y}`, lx: (a.x + 2 * cx + b.x) / 4, ly: (a.y + 2 * cy + b.y) / 4 };
  };

  // One travelling dot per new receipt; the first render is history, not news.
  const seen = useRef<Set<string> | null>(null);
  const [pulses, setPulses] = useState<{ id: string; d: string }[]>([]);
  useEffect(() => {
    if (!seen.current) {
      seen.current = new Set(receipts.map((p) => p.id));
      return;
    }
    const fresh = receipts.filter((p) => !seen.current!.has(p.id));
    fresh.forEach((p) => seen.current!.add(p.id));
    if (!fresh.length || reducedMotion()) return;
    const add = fresh.map((p, i) => ({ id: `${p.id}:${i}`, d: geo(p.from, p.to).d }));
    setPulses((cur) => [...cur, ...add]);
    setTimeout(() => setPulses((cur) => cur.filter((x) => !add.includes(x))), 2000);
  }, [receipts.length]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Who paid whom">
      <defs>
        <marker id="tip" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto">
          <path d="M0,0 L10,5 L0,10 z" fill="var(--color-accent)" />
        </marker>
      </defs>
      {[...edges.values()].map((e) => {
        const { d, lx, ly } = geo(e.from, e.to);
        const lit = highlight.has(e.from) && highlight.has(e.to);
        return (
          <g key={`${e.from}>${e.to}`} opacity={lit || highlight.size === 0 ? 1 : 0.25}>
            <path d={d} fill="none" stroke="var(--color-accent)" strokeWidth={1.5 + Math.log10(e.sats + 1)} markerEnd="url(#tip)" />
            <text x={lx} y={ly} textAnchor="middle" dy="0.35em" className="fill-ink text-[16px] font-bold" paintOrder="stroke" stroke="var(--color-paper-2)" strokeWidth="5">
              {fmt(e.sats)} sats{e.n > 1 ? ` · ${e.n}×` : ""}
            </text>
          </g>
        );
      })}
      {pulses.map((p) => (
        <circle key={p.id} r="6" fill="var(--color-accent)">
          <animateMotion ref={(el) => (el as SVGAnimationElement | null)?.beginElement()} begin="indefinite" dur="1.4s" fill="freeze" path={p.d} />
        </circle>
      ))}
      {CAST.map(({ name, mark }) => {
        const p = pos.get(name)!;
        const lit = highlight.size === 0 || highlight.has(name);
        const anchor = Math.abs(p.ux) < 0.25 ? "middle" : p.ux > 0 ? "start" : "end";
        return (
          <g key={name} opacity={lit ? 1 : 0.35}>
            <circle cx={p.x} cy={p.y} r="22" fill={lit ? "var(--color-ink)" : "var(--color-paper)"} stroke="var(--color-ink)" strokeWidth="1.5" />
            <text x={p.x} y={p.y} dy="0.35em" textAnchor="middle" className={`text-[17px] font-bold ${lit ? "fill-paper" : "fill-ink"}`}>
              {mark}
            </text>
            <text x={p.x + p.ux * 32} y={p.y + p.uy * 32 + (Math.abs(p.ux) < 0.25 ? (p.uy > 0 ? 14 : -6) : 6)} textAnchor={anchor} className="fill-ink text-[17px] font-semibold">
              {name}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/* ---------- the story ---------- */

interface Job {
  action: string;
  status: "running" | "done" | "failed";
  steps: string[];
  error?: string;
  result?: Result;
}
const STORE = "agora.story.v1";

export function Story({ network, explorerUrl, onChange }: { network: string; explorerUrl: string; onChange: () => void }) {
  const [results, setResults] = useState<Partial<Record<ChapterId, Result>>>(() => JSON.parse(localStorage.getItem(STORE) ?? "{}"));
  const [open, setOpen] = useState<ChapterId>(() => CHAPTERS.find((c) => !results[c.id])?.id ?? "anchor");
  const [job, setJob] = useState<Job | null>(null);
  const [error, setError] = useState("");
  const [balance, setBalance] = useState<number | null>(null);
  const running = job?.status === "running";

  useEffect(() => localStorage.setItem(STORE, JSON.stringify(results)), [results]);
  useEffect(() => {
    const load = () => getJson("/demo/treasury").then((t) => setBalance(t.balanceSats ?? null), () => {});
    load();
    getJson("/demo/job").then(setJob, () => {});
    const id = setInterval(load, 5000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    if (!running) return;
    const id = setInterval(async () => {
      const j: Job = await getJson("/demo/job");
      setJob(j);
      if (j.status === "done" && CHAPTERS.some((c) => c.id === j.action)) {
        setResults((cur) => ({ ...cur, [j.action]: { ...j.result, explorerBase: explorerUrl } }));
        onChange();
      }
    }, 800);
    return () => clearInterval(id);
  }, [running]); // eslint-disable-line react-hooks/exhaustive-deps

  async function run(c: Chapter) {
    setError("");
    const r = await fetch(`/demo/${c.id}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(c.id === "burst" ? { count: 25 } : {}),
    });
    if (!r.ok) return setError((await r.json()).error ?? `Request failed (${r.status})`);
    setResults((cur) => ({ ...cur, [c.id]: undefined }));
    setJob({ action: c.id, status: "running", steps: [] });
  }

  const receipts = CHAPTERS.flatMap((c) => (results[c.id] ? c.receipts(results[c.id]!).map((p, i) => ({ ...p, id: `${c.id}-${i}` })) : []));
  const total = receipts.reduce((s, p) => s + p.sats, 0);
  const payments = receipts.reduce((s, p) => s + (p.count ?? 1), 0);
  const current = CHAPTERS.find((c) => c.id === open)!;
  const lowFunds = balance != null && balance < 3_000;

  return (
    <section className="grid gap-8 pb-16 lg:grid-cols-12">
      {/* chapters */}
      <ol className="space-y-3 lg:col-span-7">
        {CHAPTERS.map((c, i) => {
          const r = results[c.id];
          const isOpen = open === c.id;
          const mine = job?.action === c.id ? job : null;
          const busy = mine?.status === "running";
          return (
            <li key={c.id} className={`card overflow-hidden ${isOpen ? "ring-2 ring-accent" : ""}`}>
              <button onClick={() => setOpen(c.id)} aria-expanded={isOpen} className="flex w-full items-center gap-4 px-5 py-4 text-left">
                <span className={`grid size-9 shrink-0 place-items-center rounded-full font-bold ${r ? "bg-ok text-white" : isOpen ? "bg-accent text-white" : "bg-paper text-ink-2"}`}>
                  {r ? "✓" : i + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="kicker block">Chapter {i + 1}</span>
                  <span className="block text-lg font-bold tracking-tight">{c.title}</span>
                </span>
                {r && <span className="shrink-0 text-sm font-semibold text-accent-ink tabular-nums">{fmt(c.receipts(r).reduce((s, p) => s + p.sats, 0))} sats</span>}
              </button>
              {isOpen && (
                <div className="rise space-y-5 border-t border-rule px-5 py-5">
                  <p className="max-w-[62ch] leading-relaxed">{c.why}</p>
                  <p className="inline-flex rounded-lg bg-paper px-3 py-1.5 font-mono text-[13px]">{c.moves}</p>

                  {!r && !busy && (
                    <div>
                      <button
                        disabled={running || lowFunds}
                        onClick={() => run(c)}
                        className="rounded-xl bg-accent px-6 py-3 font-semibold text-white transition-colors hover:bg-accent-ink disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {c.run}
                      </button>
                      {lowFunds && <p className="mt-2 text-sm text-ink-2">TreasuryBot is low on sats. Fund it under "Under the hood" below.</p>}
                    </div>
                  )}

                  {c.x402 && (busy || r) && <Handshake x402={c.x402} stage={handshakeStage(mine, !!r)} r={r} network={network} />}

                  {busy && !c.x402 && (
                    <ol className="space-y-1 text-sm" aria-live="polite">
                      {mine!.steps.map((s, k) => (
                        <li key={k} className={`rise ${k === mine!.steps.length - 1 ? "font-medium" : "text-ink-2"}`}>
                          {k === mine!.steps.length - 1 ? "● " : "✓ "}
                          {s}
                        </li>
                      ))}
                      {mine!.steps.length === 0 && <li className="text-ink-2">Starting…</li>}
                    </ol>
                  )}
                  {mine?.status === "failed" && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{mine.error}</p>}

                  {r && (
                    <div className="rise space-y-4">
                      <div className="rounded-xl bg-ok-soft/60 px-4 py-3">{c.outcome(r)}</div>
                      {c.receipts(r).length > 0 && (
                        <div>
                          <p className="mb-2 text-sm font-semibold">Payments in this chapter</p>
                          <ul className="divide-y divide-rule rounded-xl border border-rule">
                            {c.receipts(r).map((p, k) => (
                              <li key={k} className="grid grid-cols-[1fr_auto] gap-x-4 px-4 py-2.5 text-sm">
                                <span>
                                  <b>{p.from}</b> <span className="text-ink-2">paid</span> <b>{p.to}</b>
                                  <span className="block text-ink-2">{p.why}</span>
                                </span>
                                <span className="text-right">
                                  <span className="block font-semibold text-accent-ink tabular-nums">{fmt(p.sats)} sats</span>
                                  {link(p.url, "View on Tachi")}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                      <div className="flex flex-wrap gap-3">
                        {i < CHAPTERS.length - 1 && (
                          <button onClick={() => setOpen(CHAPTERS[i + 1].id)} className="rounded-xl bg-ink px-5 py-2.5 font-semibold text-paper">
                            Next: {CHAPTERS[i + 1].title} →
                          </button>
                        )}
                        <button disabled={running} onClick={() => run(c)} className="rounded-xl border border-rule px-4 py-2.5 text-sm font-medium hover:border-ink disabled:opacity-40">
                          Run again
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </li>
          );
        })}
        {error && <li className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-800">{error}</li>}
      </ol>

      {/* the network and the running total */}
      <aside className="lg:col-span-5">
        <div className="card sticky top-4 p-5">
          <p className="kicker">Who paid whom</p>
          <Graph receipts={receipts} highlight={new Set(current.cast)} />
          <div className="border-t border-rule pt-4">
            <p className="text-2xl font-bold tracking-tight tabular-nums">
              {fmt(total)} sats <span className="text-base font-medium text-ink-2">in {payments} payments</span>
            </p>
            <table className="mt-3 w-full text-sm">
              <tbody>
                {CHAPTERS.map((c, i) => {
                  const r = results[c.id];
                  const sats = r ? c.receipts(r).reduce((s, p) => s + p.sats, 0) : null;
                  return (
                    <tr key={c.id} className={`border-b border-rule last:border-0 ${c.id === open ? "font-semibold" : ""}`}>
                      <td className="py-1.5 pr-2 text-ink-2">{i + 1}</td>
                      <td className="py-1.5">{c.title}</td>
                      <td className="py-1.5 text-right tabular-nums">{sats == null ? <span className="text-ink-2">–</span> : `${fmt(sats)} sats`}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="mt-3 text-xs text-ink-2">
              Every payment above is a real transfer on Tachi {network}. The total only grows when a chapter runs.
              {receipts.length > 0 && (
                <>
                  {" "}
                  <button
                    className="underline"
                    onClick={() => {
                      setResults({});
                      setOpen("nostr");
                    }}
                  >
                    Start over
                  </button>
                </>
              )}
            </p>
          </div>
        </div>
      </aside>
    </section>
  );
}

export function Cast() {
  return (
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
      {CAST.map((c) => (
        <li key={c.name} className="card flex gap-3 p-4">
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-ink font-bold text-paper">{c.mark}</span>
          <span>
            <span className="block leading-tight font-bold">{c.name}</span>
            <span className="kicker block !text-[10px]">{c.role}</span>
            <span className="mt-1 block text-sm leading-snug text-ink-2">{c.line}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
