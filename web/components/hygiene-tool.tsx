"use client";

import { useRef, useState, type MouseEvent } from "react";
import { Studio } from "@/components/studio";
import { toolCopy, type ToolId } from "@/components/tool-picker";
import { Action, Note, Reading } from "@/components/ui";
import {
  BASE_ASSUMPTIONS,
  EXAMPLE_LISTUNSPENT,
  buildHygieneView,
  groupDigits,
  type HygieneCoin,
  type HygieneView,
} from "@/lib/hygiene";
import { buildUnsignedPlan, defaultSpendKeys, eligibilityByKey } from "@/lib/unsigned-plan";

const fieldClass = "min-h-24 w-full border border-line bg-ink px-3 py-3 font-mono text-xs outline-none";

type FilterId = "all" | "exposed" | "reused" | "taproot" | "unknown";

const FILTERS: { id: FilterId; label: string }[] = [
  { id: "all", label: "All" },
  { id: "exposed", label: "Exposed now" },
  { id: "reused", label: "Reused" },
  { id: "taproot", label: "Taproot key-path" },
  { id: "unknown", label: "Unknown" },
];

function matches(coin: HygieneCoin, filter: FilterId): boolean {
  if (filter === "all") return true;
  if (filter === "exposed") return coin.ruleId === "R1" || coin.ruleId === "R2" || coin.ruleId === "R3" || coin.ruleId === "R4";
  if (filter === "reused") return coin.ruleId === "R5" || coin.reuseCount > 1;
  if (filter === "taproot") return coin.ruleId === "R3";
  return coin.chainStatus === "unknown, not checked" || coin.amountSats === null || coin.ruleId === null;
}

function CoinCard({
  coin,
  selected,
  eligible,
  reason,
  onToggle,
}: {
  coin: HygieneCoin;
  selected: boolean;
  eligible: boolean;
  reason: string | null;
  onToggle: () => void;
}) {
  const amount =
    coin.amountSats === null
      ? "Value: unknown, not checked."
      : `Value: ${coin.amountSats.toString()} sats. Source: ${coin.amountSource}.`;
  return (
    <article data-testid="hygiene-coin" className="border border-line bg-ink px-3 py-3">
      <p className="font-mono text-xs text-brass">
        {coin.ruleId ?? "unscored"}
        {coin.score === null ? "" : ` · ${coin.score}`} · {coin.kind}
        {coin.network ? ` · ${coin.network}` : ""}
      </p>
      <p className="mt-1 break-all font-mono text-xs text-paper">{coin.label}</p>
      <p className="mt-2 text-sm leading-relaxed text-paper">{coin.reason}</p>
      <p className="mt-2 text-sm text-paper">{amount}</p>
      <p className="mt-1 text-sm text-muted">Unspent: {coin.unspent}</p>
      {coin.outpoint ? <p className="mt-1 break-all font-mono text-xs text-brass-2">Outpoint {coin.outpoint}. Not looked up.</p> : null}
      {coin.fileLabel ? <p className="mt-1 text-sm text-muted">Label from the file: {coin.fileLabel}</p> : null}
      <p className="mt-2 font-mono text-xs text-brass-2" data-testid="chain-status">
        {coin.chainStatus}
      </p>
      <p className="mt-1 text-xs text-muted">{coin.origin}</p>
      {coin.citations.length ? <p className="mt-1 text-xs text-muted">{coin.citations.join(" ")}</p> : null}
      <label className="mt-3 flex min-h-11 items-start gap-2 text-sm text-paper">
        <input
          type="checkbox"
          checked={selected}
          disabled={!eligible}
          onChange={onToggle}
          className="mt-1 h-4 w-4 accent-brass"
        />
        <span>{eligible ? "Include this coin in the unsigned PSBT." : reason}</span>
      </label>
    </article>
  );
}

function downloadPsbt(bytes: Uint8Array) {
  const copy = new Uint8Array(bytes);
  const blob = new Blob([copy], { type: "application/octet-stream" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "unsigned.psbt";
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function HygieneTool({ onTool }: { onTool: (id: ToolId) => void }) {
  const [text, setText] = useState("");
  const [tx, setTx] = useState("");
  const [ignore, setIgnore] = useState(false);
  const [fileName, setFileName] = useState<string | null>(null);
  const [fileStamp, setFileStamp] = useState(0);
  const [filter, setFilter] = useState<FilterId>("all");
  const [view, setView] = useState<HygieneView | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [stamp, setStamp] = useState("");
  const [destination, setDestination] = useState("");
  const [feeRate, setFeeRate] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);
  const fileRef = useRef<{ name: string; text: string } | null>(null);

  function read(next?: { paste?: string; raw?: string; ignoreReveals?: boolean; fileText?: string | null; fileStamp?: number }) {
    const paste = next?.paste ?? text;
    const raw = next?.raw ?? tx;
    const ignoreReveals = next?.ignoreReveals ?? ignore;
    const fileText = next && "fileText" in next ? (next.fileText ?? null) : (fileRef.current?.text ?? null);
    const stampValue = next?.fileStamp ?? fileStamp;
    const nextView = buildHygieneView({ paste, rawTxHex: raw, ignoreReveals, fileText });
    setView(nextView);
    setSelected(defaultSpendKeys(nextView.groups.flatMap((group) => group.coins), raw));
    setCopied(false);
    setStamp(`${paste}\n${raw}\n${ignoreReveals}\n${stampValue}`);
  }

  function toggleCoin(key: string) {
    setSelected((current) => (current.includes(key) ? current.filter((item) => item !== key) : [...current, key]));
    setCopied(false);
  }

  function loadFileText(name: string, contents: string) {
    setReadError(null);
    fileRef.current = { name, text: contents };
    const nextStamp = fileStamp + 1;
    setFileName(name);
    setFileStamp(nextStamp);
    read({ fileText: contents, fileStamp: nextStamp });
  }

  const stale = view !== null && stamp !== `${text}\n${tx}\n${ignore}\n${fileStamp}`;
  const coins = view?.groups.flatMap((group) => group.coins) ?? [];
  const marks = view ? eligibilityByKey(coins, tx) : {};
  const plan = view
    ? buildUnsignedPlan({ coins, rawTxHex: tx, destination, feeRate, selectedKeys: selected })
    : null;

  function openTool02(event: MouseEvent<HTMLAnchorElement>, href: string) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    const url = new URL(href, window.location.origin);
    window.history.replaceState(null, "", `${url.pathname}?${url.searchParams.toString()}`);
    onTool("02");
  }

  return (
    <div className="space-y-4">
      <Studio
        controls={
          <div className="space-y-4">
            <div>
              <p className="font-mono text-[11px] tracking-wide text-brass">TOOL 04 · HYGIENE VIEW</p>
              <h2 className="mt-1 text-lg font-medium">Load coins. This page never signs.</h2>
            </div>
            <Reading>
              Watch-only hygiene view. This page never holds keys and never signs. Anything it did not check is shown as
              unknown, not checked.
            </Reading>
            <label className="block">
              <span className="mb-1 block text-xs text-muted">
                Paste, one item per line: address, scriptPubKey hex, &lt;sats&gt; &lt;script hex&gt;, or &lt;txid&gt;:&lt;vout&gt;{" "}
                &lt;sats&gt; &lt;script hex&gt;
              </span>
              <textarea
                value={text}
                onChange={(event) => setText(event.target.value)}
                spellCheck={false}
                autoCapitalize="none"
                autoCorrect="off"
                className={`${fieldClass} min-h-36`}
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs text-muted">
                Optional raw transaction hex. Only this transaction is inspected, for a revealed key (Tool 01 rule R4).
              </span>
              <textarea
                value={tx}
                onChange={(event) => setTx(event.target.value)}
                spellCheck={false}
                className={fieldClass}
              />
            </label>
            <label className="flex min-h-11 items-center gap-2 text-sm text-paper">
              <input
                type="checkbox"
                checked={ignore}
                onChange={(event) => {
                  setIgnore(event.target.checked);
                  if (view) read({ ignoreReveals: event.target.checked });
                }}
                className="h-4 w-4 accent-brass"
              />
              Ignore scriptSigs and witnesses in the check
            </label>
            <div>
              <label className="mb-1 block text-xs text-muted" htmlFor="hygiene-file">
                Local file. Bitcoin Core listunspent JSON, or the CSV below. Read in this browser. Not fetched.
              </label>
              <input
                id="hygiene-file"
                type="file"
                accept=".json,.csv,.txt,application/json,text/csv,text/plain"
                className="block w-full text-sm text-paper file:mr-3 file:min-h-11 file:border file:border-line file:bg-ink file:px-3 file:py-2 file:text-sm file:text-paper"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (!file) return;
                  const reader = new FileReader();
                  reader.onload = () => {
                    loadFileText(file.name, typeof reader.result === "string" ? reader.result : "");
                  };
                  reader.onerror = () => {
                    setReadError("The file could not be read in this browser. No coin was added from it.");
                  };
                  reader.readAsText(file);
                }}
              />
              {fileName ? (
                <p className="mt-2 text-xs text-brass-2">
                  Loaded file name: {fileName}. The file text is not shown.
                  {fileName === "example-listunspent.json"
                    ? " The file picker stays empty because this example was loaded by the button."
                    : ""}
                </p>
              ) : null}
              {readError ? <p className="mt-2 text-sm text-alarm">{readError}</p> : null}
            </div>
            <div className="flex flex-wrap gap-2">
              <Action onClick={() => read()}>Read this page</Action>
              <Action quiet onClick={() => loadFileText("example-listunspent.json", EXAMPLE_LISTUNSPENT)}>
                Load the example file
              </Action>
              <Action
                quiet
                onClick={() => {
                  fileRef.current = null;
                  const nextStamp = fileStamp + 1;
                  setFileName(null);
                  setFileStamp(nextStamp);
                  if (view) read({ fileText: null, fileStamp: nextStamp });
                }}
              >
                Clear the file
              </Action>
            </div>
            <Note>{toolCopy("04")}</Note>
            <Note>
              xpub, xprv, WIF, and any descriptor that contains an extended key are refused and are not copied into the
              result. A line that is only 32 bytes of hex is not displayed. Descriptors are not parsed.
            </Note>
            <div className="border border-line bg-ink px-3 py-3">
              <p className="text-xs text-muted">CSV columns, header optional. amount_sats is an integer. Leave it blank when the value is unknown.</p>
              <pre className="mt-2 overflow-x-auto font-mono text-xs leading-relaxed text-brass-2">{`address_or_script,txid,vout,amount_sats,label
bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4,${"a".repeat(64)},1,1500000,example`}</pre>
            </div>
          </div>
        }
        output={
          <div className="space-y-4">
            <div>
              <p className="font-mono text-[11px] tracking-wide text-brass">TOOL 04 · HYGIENE VIEW</p>
              <h2 className="mt-2 text-lg font-medium">What is exposed in this load</h2>
              <p className="mt-2 text-sm leading-relaxed text-muted">
                Coins are grouped by the Tool 01 rule. Amounts stay split into known and unknown. Nothing here is a
                probability, and nothing here moves bitcoin.
              </p>
            </div>
            {view ? (
              <div className="space-y-4">
                {stale ? <Reading>The inputs changed after this reading. Read again to refresh it.</Reading> : null}
                {view.fileError ? <p className="text-sm text-alarm">{view.fileError}</p> : null}
                {view.txError ? <p className="text-sm text-alarm">{view.txError}</p> : null}
                {view.refusals.map((refusal) => (
                  <p key={`${refusal.scope}-${refusal.reason}`} className="text-sm text-paper">
                    {refusal.scope}. {refusal.reason}
                  </p>
                ))}
                <p data-testid="highest-rule" className="text-sm leading-relaxed text-paper">
                  {view.highestRuleText}
                </p>
                <div className="space-y-2 border border-line bg-ink px-3 py-3" data-testid="hygiene-summary">
                  <p className="font-mono text-[11px] text-brass">EXPOSED AT REST · R1 R2 R3</p>
                  <p data-testid="exposed-amount" className="text-sm leading-relaxed text-paper">
                    {view.exposedAtRestText}
                  </p>
                  <p className="text-sm leading-relaxed text-muted">
                    <span className="font-mono text-[11px] text-brass">REVEALED · R4 </span>
                    {view.revealedText}
                  </p>
                  <p className="text-sm leading-relaxed text-muted">
                    <span className="font-mono text-[11px] text-brass">REUSED IN THIS LOAD · R5 </span>
                    {view.reusedText}
                  </p>
                  <p className="text-sm leading-relaxed text-muted">
                    <span className="font-mono text-[11px] text-brass">HASH ONLY · R6 </span>
                    {view.hashOnlyText}
                  </p>
                  {view.tool02Href ? (
                    <a
                      href={view.tool02Href}
                      data-testid="tool02-link"
                      className="inline-flex min-h-11 items-center text-sm text-brass-2 underline"
                      onClick={(event) => openTool02(event, view.tool02Href as string)}
                    >
                      Show this exposed-at-rest figure in Tool 02. Display only.
                    </a>
                  ) : null}
                </div>
                {view.coinCount === 0 ? (
                  <Note>No coin was classified. Totals were not filled in with zero. The chain was not read.</Note>
                ) : (
                  <div className="flex flex-wrap gap-2" role="group" aria-label="Filter coins">
                    {FILTERS.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        aria-pressed={filter === item.id}
                        onClick={() => setFilter(item.id)}
                        className={
                          filter === item.id
                            ? "min-h-11 border border-brass bg-ink px-3 py-2 text-sm text-paper"
                            : "min-h-11 border border-line bg-ink px-3 py-2 text-sm text-muted"
                        }
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                )}
                {filter !== "all" ? (
                  <Note>This filter hides cards. The totals above stay the whole load, including coins the filter hides.</Note>
                ) : null}
                {view.groups.map((group) => {
                  const shown = group.coins.filter((coin) => matches(coin, filter));
                  if (shown.length === 0) return null;
                  return (
                    <section key={group.id} data-testid="hygiene-group" className="space-y-3">
                      <h3 className="text-base font-medium text-paper">
                        {group.ruleId ?? "Unscored"} · {group.title}
                      </h3>
                      <p data-testid="group-amount" className="font-mono text-xs text-brass-2">
                        {group.amountText}
                      </p>
                      <p className="text-sm leading-relaxed text-paper">{group.guidance}</p>
                      <p className="text-sm leading-relaxed text-muted">What would change this: {group.whatWouldChange}</p>
                      {shown.map((coin) => (
                        <CoinCard
                          key={coin.key}
                          coin={coin}
                          selected={selected.includes(coin.key)}
                          eligible={marks[coin.key]?.eligible ?? false}
                          reason={marks[coin.key]?.reason ?? null}
                          onToggle={() => toggleCoin(coin.key)}
                        />
                      ))}
                    </section>
                  );
                })}
                {view.reuse.length > 0 ? (
                  <section className="space-y-3" data-testid="hygiene-reuse">
                    <h3 className="text-base font-medium">Same hash more than once in this load</h3>
                    <Note>This is reuse inside the loaded set. It is not a chain lookup.</Note>
                    {view.reuse.map((group) => (
                      <article key={group.scriptHex} className="border border-line bg-ink px-3 py-3">
                        <p className="font-mono text-xs text-brass">{group.count} copies</p>
                        <p className="mt-1 break-all font-mono text-xs text-paper">{group.labels.join(" · ")}</p>
                        <p className="mt-2 break-all font-mono text-xs text-muted">{group.scriptHex}</p>
                        <p className="mt-2 text-sm text-paper">{group.amountText}</p>
                        {group.outpoints.length ? (
                          <p className="mt-1 break-all font-mono text-xs text-brass-2">{group.outpoints.join("  ")}</p>
                        ) : null}
                      </article>
                    ))}
                  </section>
                ) : null}
                <section data-testid="what-to-do" className="space-y-2 border border-line px-3 py-3">
                  <h3 className="text-base font-medium">What to do</h3>
                  <p className="text-sm leading-relaxed text-paper">{view.p2trText}</p>
                  <p className="text-sm leading-relaxed text-muted">
                    P2MR is not a destination. The note is labelled {view.p2mrLabel}. BIP-360 is a Draft. [HYP] The unsigned
                    PSBT below pays an address you paste, and only an output type that is already active.
                  </p>
                </section>
                <section id="unsigned-psbt" data-testid="unsigned-psbt" className="space-y-3 border border-line px-3 py-3">
                  <h3 className="text-base font-medium">Unsigned PSBT</h3>
                  <Reading>
                    Watch-only. This writes an unsigned BIP-174 version-0 PSBT. It does not sign and it does not broadcast.
                    Sign it in your own wallet, and check the destination there. Unchecked coins are not inputs. A filter
                    does not uncheck them.
                  </Reading>
                  <p className="text-sm leading-relaxed text-paper">
                    If you choose a P2TR destination, that is not a hygiene improvement (Tool 01 rule R3). The gain, if there is one, is the fresh address, not the output type.
                  </p>
                  <label className="block">
                    <span className="mb-1 block text-xs text-muted">
                      Destination address from your signing wallet. One address. This page does not create one.
                    </span>
                    <input
                      value={destination}
                      onChange={(event) => {
                        setDestination(event.target.value);
                        setCopied(false);
                      }}
                      spellCheck={false}
                      autoCapitalize="none"
                      autoCorrect="off"
                      className="min-h-11 w-full border border-line bg-ink px-3 py-3 font-mono text-xs outline-none"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-xs text-muted">
                      Fee rate in sat/vB. You type this. Nothing is fetched, and no rate is chosen for you.
                    </span>
                    <input
                      value={feeRate}
                      onChange={(event) => {
                        setFeeRate(event.target.value);
                        setCopied(false);
                      }}
                      inputMode="decimal"
                      spellCheck={false}
                      className="min-h-11 w-full border border-line bg-ink px-3 py-3 font-mono text-xs outline-none"
                    />
                  </label>
                  {stale ? <Reading>The inputs changed after this reading. Read again before you export.</Reading> : null}
                  {plan?.status === "waiting" ? <Note>{plan.notes[0]}</Note> : null}
                  {plan?.error ? (
                    <p data-testid="psbt-error" className="text-sm text-alarm">
                      {plan.error}
                    </p>
                  ) : null}
                  {plan?.vsizeText ? (
                    <div className="space-y-1 text-sm leading-relaxed text-paper">
                      <p data-testid="psbt-vsize">Estimated signed size: {plan.vsizeText} vB. This is an estimate, not a network measurement.</p>
                      <p data-testid="psbt-fee">
                        Fee: {plan.feeSats === null ? "unknown" : `${groupDigits(plan.feeSats)} sats`}.
                      </p>
                      <p data-testid="psbt-change">
                        Change: {plan.changeSats === null ? "not created" : `${groupDigits(plan.changeSats)} sats`}. No change output is
                        created. This page does not create an address.
                      </p>
                      <p data-testid="psbt-destination-amount">
                        Destination receives: {plan.destinationSats === null ? "unknown" : `${groupDigits(plan.destinationSats)} sats`}.
                      </p>
                    </div>
                  ) : null}
                  {plan && plan.excluded.length > 0 ? (
                    <div className="space-y-2" data-testid="psbt-excluded">
                      {plan.excluded.map((item) => (
                        <p key={item.key} className="text-sm leading-relaxed text-paper">
                          Left out{item.outpoint ? ` (${item.outpoint})` : ""}. {item.reason}
                        </p>
                      ))}
                    </div>
                  ) : null}
                  {plan?.status === "ready" && plan.psbtBase64 && plan.psbtBytes ? (
                    <div className="space-y-3">
                      {plan.notes.map((note) => (
                        <p key={note} className="text-sm leading-relaxed text-muted">
                          {note}
                        </p>
                      ))}
                      <label className="block">
                        <span className="mb-1 block text-xs text-muted">Unsigned PSBT, base64. The binary file is the same bytes.</span>
                        <textarea
                          readOnly
                          value={plan.psbtBase64}
                          spellCheck={false}
                          data-testid="psbt-base64"
                          className={`${fieldClass} min-h-36`}
                        />
                      </label>
                      <div className="flex flex-wrap gap-2">
                        <Action
                          disabled={stale}
                          onClick={() => {
                            const value = plan.psbtBase64 ?? "";
                            if (!navigator.clipboard?.writeText) return;
                            void navigator.clipboard.writeText(value).then(
                              () => setCopied(true),
                              () => setCopied(false),
                            );
                          }}
                        >
                          {copied ? "Copied" : "Copy the base64"}
                        </Action>
                        <Action
                          disabled={stale}
                          onClick={() => {
                            if (plan.psbtBytes) downloadPsbt(plan.psbtBytes);
                          }}
                        >
                          Download unsigned.psbt
                        </Action>
                      </div>
                    </div>
                  ) : null}
                </section>
              </div>
            ) : (
              <p data-testid="hygiene-empty" className="text-sm leading-relaxed text-muted">
                Nothing loaded. The chain was not read. Totals are not shown as zero.
              </p>
            )}
          </div>
        }
      />
      <section id="hygiene-assumptions" data-testid="hygiene-assumptions" className="border border-line bg-panel p-4 sm:p-5">
        <p className="font-mono text-[11px] tracking-wide text-brass">ASSUMPTIONS</p>
        <h2 className="mt-2 text-lg font-medium">What this view is assuming</h2>
        <div className="mt-4 space-y-4">
          {(view?.assumptions ?? BASE_ASSUMPTIONS).map((item) => (
            <div key={item.id}>
              <p className="font-mono text-[11px] text-brass" data-testid={item.id === "p2mr" ? "p2mr-note" : undefined}>
                {item.label}
              </p>
              <p className="mt-1 text-sm leading-relaxed text-paper">{item.text}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
