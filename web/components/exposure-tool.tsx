"use client";

import { useEffect, useState } from "react";
import { Studio } from "@/components/studio";
import { toolCopy } from "@/components/tool-picker";
import { Action, Note, Python, Reading } from "@/components/ui";
import { CHAIN_UNKNOWN, EXPOSURE_RULES, classifyOutputs, type ExposureReport } from "@/lib/exposure";

const EXAMPLES = `bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4
bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0
210279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798ac`;

function pythonSource(text: string): string {
  const sample = text.trim() ? text.trim().split("\n")[0].slice(0, 80) : "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4";
  return `from qrclib.exposure import classify_outputs

report = classify_outputs("""${sample}""")
# A hash with no spend in the paste stays unknown.
assert report.items[0].chain_status == "${CHAIN_UNKNOWN}"`;
}

export function ExposureTool() {
  const [text, setText] = useState("");
  const [tx, setTx] = useState("");
  const [ignore, setIgnore] = useState(false);
  const [report, setReport] = useState<ExposureReport | null>(null);
  const [stamp, setStamp] = useState("");

  function classify(nextIgnore = ignore, source = text, raw = tx) {
    const classified = classifyOutputs(source, raw.trim() ? raw : null, nextIgnore);
    setReport(classified);
    setStamp(`${source}\n${raw}\n${nextIgnore}`);
  }

  const stale = report !== null && stamp !== `${text}\n${tx}\n${ignore}`;

  useEffect(() => {
    if (!report) return;
    const results = document.getElementById("exposure-results");
    if (!results) return;
    const pane = results.closest("section[aria-label='Output']");
    if (pane instanceof HTMLElement) pane.scrollTop = 0;
    results.scrollIntoView({ block: "start", inline: "nearest" });
  }, [report]);

  return (
    <Studio
      controls={
        <div className="space-y-4">
          <div>
            <p className="font-mono text-[11px] tracking-wide text-brass">TOOL 01 · EXPOSURE AUDITOR</p>
            <h2 className="mt-1 text-lg font-medium">Paste outputs to classify</h2>
          </div>
          <label className="block">
            <span className="mb-1 block text-xs text-muted">
              One item per line: address, scriptPubKey hex, &lt;sats&gt; &lt;script hex&gt;, or &lt;txid&gt;:&lt;vout&gt; &lt;sats&gt; &lt;script hex&gt;
            </span>
            <textarea
              value={text}
              onChange={(event) => setText(event.target.value)}
              spellCheck={false}
              autoCapitalize="none"
              autoCorrect="off"
              className="min-h-36 w-full border border-line bg-ink px-3 py-3 font-mono text-xs outline-none"
              placeholder={EXAMPLES}
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs text-muted">Optional raw transaction hex. Only this transaction is inspected.</span>
            <textarea
              value={tx}
              onChange={(event) => setTx(event.target.value)}
              spellCheck={false}
              className="min-h-24 w-full border border-line bg-ink px-3 py-3 font-mono text-xs outline-none"
            />
          </label>
          <label className="flex min-h-11 items-center gap-2 text-sm text-paper">
            <input
              type="checkbox"
              checked={ignore}
              onChange={(event) => {
                setIgnore(event.target.checked);
                if (report) classify(event.target.checked);
              }}
              className="h-4 w-4 accent-brass"
            />
            Ignore scriptSigs and witnesses in the check
          </label>
          <div className="flex flex-wrap gap-2">
            <Action onClick={() => classify()}>Classify</Action>
            <Action
              quiet
              onClick={() => {
                setText(EXAMPLES);
                setTx("");
                setIgnore(false);
                classify(false, EXAMPLES, "");
              }}
            >
              Classify the BIP examples
            </Action>
          </div>
          {report ? (
            <Reading>
              {report.setScore === null ? "No scored line." : `Highest score ${report.setScore} · ${report.setRuleId}.`}{" "}
              The full findings are in the output pane.
            </Reading>
          ) : null}
          <Note>{toolCopy("01")}</Note>
          <Note>
            xpub, xprv, and WIF are refused and are not copied into the result. A 32-byte hex line is not displayed. Values and
            outpoints are labels. They are not looked up.
          </Note>
        </div>
      }
      output={
        <div className="space-y-4">
          {report ? (
            <div className="scroll-mt-48 space-y-3" id="exposure-results">
              <h2 className="text-lg font-medium">
                <span data-testid="set-score">
                  {report.setScore === null ? "No scored line" : `Highest score ${report.setScore} · ${report.setRuleId}`}
                </span>
              </h2>
              {stale ? <Reading>The text changed after this classification. Classify again to refresh it.</Reading> : null}
              {report.txError ? <p className="text-sm text-alarm">{report.txError}</p> : null}
              {report.items.length === 0 ? <Note>Nothing was classified. The chain was not read.</Note> : null}
              {report.items.map((item) => (
                <article key={`${item.source}-${item.index}-${item.scriptHex ?? item.label}`} data-testid="finding" className="border border-line bg-ink px-3 py-3">
                  <p className="font-mono text-xs text-brass">
                    {item.ruleId ?? "unscored"}
                    {item.score === null ? "" : ` · ${item.score}`} · {item.kind}
                    {item.network ? ` · ${item.network}` : ""}
                  </p>
                  <p className="mt-1 break-all font-mono text-xs text-paper">{item.label}</p>
                  <p className="mt-2 text-sm leading-relaxed text-paper">{item.reason}</p>
                  <p className="mt-2 font-mono text-xs text-brass-2" data-testid="chain-status">
                    {item.chainStatus}
                  </p>
                  {item.citations.length ? <p className="mt-1 text-xs text-muted">{item.citations.join(" ")}</p> : null}
                </article>
              ))}
            </div>
          ) : (
            <Note>No classification yet. The button reads the text in this page and does not call a node.</Note>
          )}
          <div>
            <h2 className="text-lg font-medium">Rules, shown before any score</h2>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              The set score is the highest single rule. Scores are not added and they are not a probability. A line this tool
              does not recognize is left unscored. It is not given a zero.
            </p>
            <ol className="mt-3 space-y-3">
              {EXPOSURE_RULES.map((rule) => (
                <li key={rule.id} className="border border-line bg-ink px-3 py-3">
                  <p className="font-mono text-xs text-brass">
                    {rule.id} · {rule.score} · {rule.title}
                  </p>
                  <p className="mt-1 text-sm leading-relaxed text-paper">{rule.text}</p>
                </li>
              ))}
            </ol>
          </div>
          <Python source={pythonSource(text)} />
          <Note>
            Sources: BIP-16 (P2SH), BIP-141 (witness programs), BIP-173 (Bech32), BIP-340 (Schnorr), BIP-341 (Taproot), BIP-350
            (Bech32m). Pay-to-pubkey and bare multisig predate those BIPs. The public key is simply in the script.
          </Note>
        </div>
      }
    />
  );
}
