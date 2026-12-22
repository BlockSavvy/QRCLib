"use client";

import { useEffect, useState } from "react";
import { formatHygieneContext } from "@/lib/hygiene";
import { BoundsChart } from "@/components/bounds-chart";
import { Studio } from "@/components/studio";
import { toolCopy } from "@/components/tool-picker";
import { Action, Note, Reading } from "@/components/ui";
import {
  SHARES,
  SHARE_LABEL,
  SHARE_PERCENT,
  assessClaim,
  boundNames,
  capNote,
  createRows,
  dayText,
  displayedTriple,
  envelopeAbcMatchesStruct,
  explain,
  groupDigits,
  headline,
  labSummaryNote,
  labels,
  migrationBars,
  packingOptions,
  record,
  spendBars,
  spendRows,
  type Packing,
  type Share,
  type Target,
  type Verdict,
} from "@/lib/blockspace";

const fieldClass = "min-h-11 w-full border border-line bg-ink px-3 text-sm text-paper outline-none";

function choiceClass(on: boolean): string {
  return on
    ? "min-h-11 border border-brass bg-ink px-3 py-2 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass-2"
    : "min-h-11 border border-line bg-ink px-3 py-2 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass-2";
}

function SchemeLabel({ scheme, hyp }: { scheme: string; hyp: boolean }) {
  const bare = hyp ? scheme.replace(/\s*\[HYP\]$/, "") : scheme;
  return (
    <span className="inline-flex flex-wrap items-center gap-2" title={scheme}>
      <span>{bare}</span>
      {hyp ? (
        <span data-testid="hyp-badge" className="border border-alarm px-1 font-mono text-[10px] tracking-wide text-alarm">
          [HYP]
        </span>
      ) : null}
    </span>
  );
}

function MetricCell({ value, testId }: { value: string | null; testId: string }) {
  if (!value) {
    return (
      <td className="px-2 py-2 text-right text-muted" title="No field in the export">
        —
      </td>
    );
  }
  return (
    <td data-testid={testId} className="whitespace-nowrap px-2 py-2 text-right font-mono text-xs text-paper">
      {groupDigits(value)}
    </td>
  );
}

function CreateTable({ selected }: { selected: Share }) {
  const schemes = createRows("0.10").map((row) => row.scheme);
  return (
    <div className="overflow-x-auto border border-line">
      <table className="w-full min-w-[40rem] border-collapse text-left text-sm">
        <caption className="border-b border-line px-3 py-3 text-left">
          <span className="block text-sm text-paper">Per 1,000,000 creates</span>
          <span className="mt-1 block text-xs text-brass-2">{record.p2mrLabel}</span>
          <span className="mt-1 block text-xs text-muted">{record.outOfScope}</span>
        </caption>
        <thead>
          <tr className="border-b border-line font-mono text-[11px] text-brass">
            <th className="px-3 py-2 font-normal">Scheme</th>
            <th className="px-2 py-2 font-normal">Share</th>
            <th className="px-2 py-2 text-right font-normal" title="Export field LB">
              LB
            </th>
            <th className="px-2 py-2 text-right font-normal" title={labels.LB_no_consolidation}>
              LB no consolidation
            </th>
            <th className="px-2 py-2 text-right font-normal" title="Export field UB">
              UB
            </th>
            <th className="px-2 py-2 text-right font-normal" title="Export field SENS_CHANGE_UB">
              SENS_CHANGE_UB
            </th>
          </tr>
        </thead>
        {schemes.map((scheme) => (
          <tbody key={scheme}>
            {SHARES.map((share, index) => {
              const row = createRows(share).find((item) => item.scheme === scheme);
              if (!row) return null;
              const on = share === selected;
              return (
                <tr key={share} className={on ? "border-t border-line bg-panel-2" : "border-t border-line"}>
                  {index === 0 ? (
                    <th rowSpan={SHARES.length} scope="rowgroup" className="px-3 py-2 align-top font-normal text-paper">
                      <SchemeLabel scheme={row.scheme} hyp={row.hyp} />
                    </th>
                  ) : null}
                  <th scope="row" className="px-2 py-2 text-left text-xs font-normal text-muted">
                    {SHARE_LABEL[share]}
                  </th>
                  <MetricCell value={row.lb} testId={`create:${scheme}:${share}:lb`} />
                  <MetricCell value={row.lbNoConsolidation} testId={`create:${scheme}:${share}:nocons`} />
                  <MetricCell value={row.ub} testId={`create:${scheme}:${share}:ub`} />
                  <MetricCell value={row.sensChangeUb} testId={`create:${scheme}:${share}:change`} />
                </tr>
              );
            })}
          </tbody>
        ))}
      </table>
    </div>
  );
}

function SpendTable({ selected }: { selected: Share }) {
  const schemes = spendRows("0.10").map((row) => row.scheme);
  return (
    <div className="overflow-x-auto border border-line">
      <table className="w-full min-w-[44rem] border-collapse text-left text-sm">
        <caption className="border-b border-line px-3 py-3 text-left">
          <span className="block text-sm text-paper">Per 1,000,000 spends</span>
          <span className="mt-1 block text-xs text-brass-2">{record.p2mrLabel}</span>
          <span className="mt-1 block text-xs text-muted">{record.outOfScope}</span>
          <span className="mt-2 block text-xs leading-relaxed text-paper">{record.hypNote}</span>
        </caption>
        <thead>
          <tr className="border-b border-line font-mono text-[11px] text-brass">
            <th className="px-3 py-2 font-normal">Scheme</th>
            <th className="px-2 py-2 font-normal">Share</th>
            <th className="px-2 py-2 text-right font-normal" title="Export field LB">
              LB
            </th>
            <th className="px-2 py-2 text-right font-normal" title={labels.LB_no_consolidation}>
              LB no consolidation
            </th>
            <th className="px-2 py-2 text-right font-normal" title="Export field UB">
              UB
            </th>
            <th className="px-2 py-2 text-right font-normal" title="Export field SENS_DEPTH_UB">
              SENS_DEPTH_UB
            </th>
          </tr>
        </thead>
        {schemes.map((scheme) => (
          <tbody key={scheme}>
            {SHARES.map((share, index) => {
              const row = spendRows(share).find((item) => item.scheme === scheme);
              if (!row) return null;
              const on = share === selected;
              return (
                <tr key={share} className={on ? "border-t border-line bg-panel-2" : "border-t border-line"}>
                  {index === 0 ? (
                    <th rowSpan={SHARES.length} scope="rowgroup" className="px-3 py-2 align-top font-normal text-paper">
                      <SchemeLabel scheme={row.scheme} hyp={row.hyp} />
                    </th>
                  ) : null}
                  <th scope="row" className="px-2 py-2 text-left text-xs font-normal text-muted">
                    {SHARE_LABEL[share]}
                  </th>
                  <MetricCell value={row.lb} testId={`spend:${scheme}:${share}:lb`} />
                  <MetricCell value={row.lbNoConsolidation} testId={`spend:${scheme}:${share}:nocons`} />
                  <MetricCell value={row.ub} testId={`spend:${scheme}:${share}:ub`} />
                  <MetricCell value={row.sensDepthUb} testId={`spend:${scheme}:${share}:depth`} />
                </tr>
              );
            })}
          </tbody>
        ))}
      </table>
    </div>
  );
}

function BoundCell({
  testId,
  value,
  name,
  field,
  tone,
}: {
  testId: string;
  value: string;
  name: string;
  field: string;
  tone: string;
}) {
  return (
    <div className={`min-w-[9.5rem] flex-1 border bg-ink px-3 py-3 ${tone}`}>
      <p data-testid={testId} className="font-mono text-xl text-paper">
        {dayText(value)}
      </p>
      <p className="mt-2 text-xs leading-relaxed text-muted">{name}</p>
      <p className="mt-1 font-mono text-[10px] text-brass">{field}</p>
    </div>
  );
}

export function BlockspaceTool() {
  const [share, setShare] = useState<Share>("0.10");
  const [target, setTarget] = useState<Target>("p2mr");
  const [packing, setPacking] = useState<Packing>("universal");
  const [claim, setClaim] = useState("");
  const [probe, setProbe] = useState("");
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [stamp, setStamp] = useState("");
  const [hygieneNote, setHygieneNote] = useState<string | null>(null);

  useEffect(() => {
    setHygieneNote(formatHygieneContext(window.location.search));
  }, []);

  const head = headline(target, share);
  const names = boundNames();
  const liveKey = `${probe}|${packing}|${claim}|${target}|${share}`;
  const stale = verdict !== null && stamp !== liveKey;

  function testClaim(nextClaim = claim) {
    const shareText = probe.trim() ? probe : SHARE_PERCENT[share];
    setClaim(nextClaim);
    setVerdict(assessClaim({ target, shareText, packing, claimText: nextClaim }));
    setStamp(`${probe}|${packing}|${nextClaim}|${target}|${share}`);
  }

  return (
    <div className="space-y-4">
      <Studio
        controls={
          <div className="space-y-4">
            <div>
              <p className="font-mono text-[11px] tracking-wide text-brass">TOOL 02 · BLOCKSPACE ESTIMATOR</p>
              <h2 className="mt-1 text-lg font-medium">Choose a share and a target</h2>
            </div>
            <div>
              <p className="mb-2 text-xs text-muted">Blockspace share. The export publishes these four.</p>
              <div className="grid grid-cols-2 gap-2">
                {SHARES.map((id) => (
                  <button key={id} type="button" aria-pressed={share === id} onClick={() => setShare(id)} className={choiceClass(share === id)}>
                    <span className="font-mono text-sm text-paper">{SHARE_PERCENT[id]}%</span>
                    <span className="mt-1 block text-[11px] text-muted">of every block</span>
                  </button>
                ))}
              </div>
            </div>
            <div>
              <p className="mb-2 text-xs text-muted">Target</p>
              <div className="grid gap-2">
                <button type="button" aria-pressed={target === "p2mr"} onClick={() => setTarget("p2mr")} className={choiceClass(target === "p2mr")}>
                  <span className="block text-sm text-paper">P2MR</span>
                  <span className="mt-1 block text-xs text-muted">S_struct into BIP-360 P2MR</span>
                </button>
                <button type="button" aria-pressed={target === "pqb"} onClick={() => setTarget("pqb")} className={choiceClass(target === "pqb")}>
                  <span className="block text-sm text-paper">PQB</span>
                  <span className="mt-1 block text-xs text-muted">One Fireblocks PQB vault per UTXO</span>
                </button>
              </div>
            </div>
            <Note>{toolCopy("02")}</Note>
            <form
              className="space-y-3 border border-line p-3"
              onSubmit={(event) => {
                event.preventDefault();
                testClaim();
              }}
            >
              <p className="font-mono text-[11px] tracking-wide text-brass">ATTACK LAB</p>
              <p className="text-sm leading-relaxed text-muted">
                Try a packing and a day count. The lab compares your count with the published floor and stops there.
              </p>
              <label className="block">
                <span className="mb-1 block text-xs text-muted">Packing</span>
                <select
                  value={packing}
                  onChange={(event) => setPacking(event.target.value as Packing)}
                  className={fieldClass}
                >
                  {packingOptions().map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="mb-1 block text-xs text-muted">
                  Try another share. Blank uses {SHARE_PERCENT[share]}%. Only 10, 25, 50, and 100 match a row. 1 means 100%.
                </span>
                <input
                  value={probe}
                  onChange={(event) => setProbe(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      testClaim();
                    }
                  }}
                  inputMode="decimal"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="15"
                  className={fieldClass}
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs text-muted">Claimed days</span>
                <input
                  value={claim}
                  onChange={(event) => setClaim(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      testClaim();
                    }
                  }}
                  inputMode="decimal"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="days"
                  className={fieldClass}
                />
              </label>
              <div className="flex flex-wrap gap-2">
                <Action onClick={() => testClaim()}>Test this claim</Action>
                <Action quiet onClick={() => testClaim("1")}>
                  Try 1 day
                </Action>
              </div>
              <div aria-live="polite" data-testid="attack-verdict-controls">
                {verdict ? (
                  <div className="space-y-2 border border-line bg-ink px-3 py-3">
                    {stale ? <Reading>The inputs changed after this test. Test again to refresh it.</Reading> : null}
                    {explain(verdict).map((line, index) => (
                      <p key={`controls-${verdict.kind}-${index}`} className="text-sm leading-relaxed text-paper">
                        {line}
                      </p>
                    ))}
                  </div>
                ) : (
                  <Note>No claim tested. A count under the published floor is refused.</Note>
                )}
              </div>
              <Note>{capNote()}</Note>
            </form>
          </div>
        }
        output={
          <div className="space-y-4" id="blockspace-bounds">
            {hygieneNote ? (
              <div data-testid="hygiene-context" className="border border-line bg-ink px-3 py-3">
                <p className="font-mono text-[11px] tracking-wide text-brass">FROM THE HYGIENE VIEW</p>
                <p className="mt-2 text-sm leading-relaxed text-paper">{hygieneNote}</p>
              </div>
            ) : null}
            <div>
              <p className="font-mono text-[11px] tracking-wide text-brass">
                TOOL 02 · {record.runId}
              </p>
              <h2 className="mt-2 text-lg font-medium">Blockspace estimator</h2>
              <p className="mt-2 font-mono text-xs text-brass" data-testid="panel-status">
                {record.status}
              </p>
            </div>
            <div>
              <p className="text-sm text-paper">{head.shareLabel}</p>
              <p className="mt-1 text-sm text-paper">{head.targetTitle}</p>
              <p className="mt-2 text-xs leading-relaxed text-muted">{head.set}</p>
            </div>
            <p data-testid="bound-triple" className="font-mono text-sm text-brass-2">
              {displayedTriple(target, share)} d
            </p>
            <p data-testid="lab-summary" className="text-xs leading-relaxed text-muted">
              {labSummaryNote()}
            </p>
            <div className="flex flex-wrap gap-2">
              <BoundCell testId="lb-universal" value={head.lbUniversal} name={names.universal} field={head.fieldUniversal} tone="border-brass" />
              <BoundCell testId="lb-structural" value={head.lbStructural} name={names.structural} field={head.fieldStructural} tone="border-brass-2" />
              <BoundCell testId="ub" value={head.ub} name={names.upper} field={head.fieldUpper} tone="border-alarm" />
            </div>
            {head.ubBlocks ? (
              <p className="font-mono text-sm text-paper" data-testid="ub-blocks">
                {groupDigits(head.ubBlocks)} blocks
                <span className="ml-2 text-[10px] text-brass">UB_blocks</span>
              </p>
            ) : null}
            <p className="text-xs text-brass-2" data-testid="bip360">
              {head.bip360}
            </p>
            <p className="text-xs text-muted">{head.outOfScope}</p>
            <p className="text-xs text-muted">{head.units}</p>
            <p className="text-sm">
              <a href="#lab-progress" className="text-brass-2 underline">
                Jump to verified PQCL Lab progress
              </a>
            </p>
            <p className="text-xs leading-relaxed text-muted" data-testid="p2mr-v14-pointer">
              These day-count tables copy the vendored v7 export. The verified mainnet census at block 961,000 is P2MR
              v14, labelled CONFIRMED at full claim level, in the Lab progress panel. Those v14 figures are research-only
              and assume BIP-360 activation.
            </p>
            <div id="blockspace-chart">
              <BoundsChart
                rows={migrationBars(target)}
                selectedId={share}
                title={head.targetTitle}
                note={`${head.bip360}. ${head.outOfScope}`}
              />
            </div>
            {envelopeAbcMatchesStruct() ? (
              <Note>Snapshots A..C publish the same LB universal, LB structural, and UB as the A..D set at each of the four shares.</Note>
            ) : null}
            <div id="blockspace-attack" aria-live="polite" data-testid="attack-verdict">
              {verdict ? (
                <div className="space-y-2 border border-line bg-ink px-3 py-3">
                  {stale ? <Reading>The inputs changed after this test. Test again to refresh it.</Reading> : null}
                  {explain(verdict).map((line, index) => (
                    <p key={`${verdict.kind}-${index}`} className="text-sm leading-relaxed text-paper">
                      {line}
                    </p>
                  ))}
                </div>
              ) : (
                <Note>No claim tested. A count under the published floor is refused.</Note>
              )}
            </div>
            <dl className="grid gap-2">
              {head.lbConsensus ? (
                <div className="border border-line bg-ink px-3 py-2">
                  <dt className="font-mono text-[10px] text-brass">LB_consensus_universal</dt>
                  <dd className="mt-1 font-mono text-sm text-paper">{dayText(head.lbConsensus)}</dd>
                  <dd className="mt-1 text-xs text-muted">{labels.LB_consensus_universal}</dd>
                </div>
              ) : null}
              {head.lbNoConsolidation ? (
                <div className="border border-line bg-ink px-3 py-2">
                  <dt className="font-mono text-[10px] text-brass">LB_no_consolidation</dt>
                  <dd className="mt-1 font-mono text-sm text-paper">{dayText(head.lbNoConsolidation)}</dd>
                  <dd className="mt-1 text-xs text-muted">{labels.LB_no_consolidation}</dd>
                </div>
              ) : null}
              {head.sensP2ms20Ub ? (
                <div className="border border-line bg-ink px-3 py-2">
                  <dt className="font-mono text-[10px] text-brass">SENS_P2MS20_UB</dt>
                  <dd className="mt-1 font-mono text-sm text-paper">{dayText(head.sensP2ms20Ub)}</dd>
                  <dd className="mt-1 text-xs text-muted">{labels.SENS_P2MS20_UB}</dd>
                </div>
              ) : null}
            </dl>
          </div>
        }
      />
      <CreateTable selected={share} />
      <section className="space-y-3 border border-line bg-panel p-4 sm:p-5" id="blockspace-spend">
        <h2 className="text-lg font-medium">Per 1,000,000 spends at {head.shareLabel}</h2>
        <p className="text-xs text-brass-2">{record.p2mrLabel}</p>
        <p className="text-xs text-muted">{record.outOfScope}</p>
        <p className="text-sm leading-relaxed text-paper">{record.hypNote}</p>
        <BoundsChart
          rows={spendBars(share)}
          title={`Spending 1,000,000 outputs at ${head.shareLabel}`}
          note="LB and UB are the export fields on each row. [HYP] rows are hypotheses."
        />
      </section>
      <SpendTable selected={share} />
      <section className="border border-line bg-panel p-4 sm:p-5" id="blockspace-record" aria-label="Radical honesty">
        <p className="font-mono text-[11px] tracking-wide text-brass">RADICAL HONESTY</p>
        <h2 className="mt-2 text-lg font-medium" data-testid="honesty-status">
          {record.status}
        </h2>
        <div className="mt-4 space-y-3 text-sm leading-relaxed">
          <p className="text-paper">A 3-skeptic panel recorded this status for run {record.runId}.</p>
          <p className="text-muted">
            This CONFIRMED_PARTIAL label belongs to the vendored v7 export. The verified mainnet census at block 961,000
            is P2MR v14, labelled CONFIRMED at full claim level, in the Lab progress panel.
          </p>
          <p className="text-muted">
            Private lab run {record.runId}. Recorded under claims/{record.runId} in the private lab repository. This page
            does not link to it.
          </p>
          <p data-testid="null-test" className="text-paper">
            Null test: 739 bound-affecting decoys, 0 accepted, p = 1/740 (from the lab run&apos;s claim package, not this export).
          </p>
          <Reading>{record.statement}</Reading>
          <dl className="space-y-3">
            <div>
              <dt className="font-mono text-[10px] text-brass">export file status field (written before the panel ran)</dt>
              <dd data-testid="export-status-field" className="mt-1 text-xs text-muted">
                {record.exportStatus}
              </dd>
            </div>
            <div>
              <dt className="font-mono text-[10px] text-brass">PREREG sha256</dt>
              <dd data-testid="prereg-sha256" className="mt-1 break-all font-mono text-xs text-paper">
                {record.preregSha256}
              </dd>
            </div>
            <div>
              <dt className="font-mono text-[10px] text-brass">sha256 of p2mr_blockspace_tool02_v7.json</dt>
              <dd data-testid="export-sha256" className="mt-1 break-all font-mono text-xs text-paper">
                {record.exportSha256}
              </dd>
            </div>
            <div>
              <dt className="font-mono text-[10px] text-brass">bounds_json_sha256 recorded inside the export</dt>
              <dd className="mt-1 break-all font-mono text-xs text-paper">{record.boundsJsonSha256}</dd>
            </div>
            <div>
              <dt className="font-mono text-[10px] text-brass">schema · firewall · gate commit</dt>
              <dd className="mt-1 font-mono text-xs text-paper">
                {record.schema} · {record.firewall} · {record.gateCommit}
              </dd>
            </div>
          </dl>
        </div>
      </section>
    </div>
  );
}
