"use client";

const tools = [
  {
    id: "01",
    title: "Exposure auditor",
    status: "Paste scripts. No chain lookup.",
    action: "Classify outputs",
  },
  {
    id: "02",
    title: "Blockspace estimator",
    status: "Published bounds. Attack lab.",
    action: "Read migration bounds",
  },
  {
    id: "03",
    title: "Attestation",
    status: "Txid or PSBT v0. 32-byte commit.",
    action: "Commit 32 bytes",
  },
  {
    id: "04",
    title: "Hygiene view",
    status: "Watch-only. Unsigned PSBT.",
    action: "Review coins",
  },
] as const;

export type ToolId = (typeof tools)[number]["id"];

export const LAB_TOOLS = tools;

export function toolCopy(id: ToolId): string {
  if (id === "01") {
    return "Paste addresses, scriptPubKeys, or outputs. The score uses the rules in the output pane. Nothing is looked up.";
  }
  if (id === "02") {
    return "Shows published day bounds from one research export. Four shares. Assumes BIP-360 activation. Queueing and fees are out of scope for these tables. The Lab progress panel records P2MR v14 as CONFIRMED.";
  }
  if (id === "04") {
    return "Load addresses, scriptPubKeys, a Bitcoin Core listunspent file, or the documented CSV. Rules are Tool 01's. Nothing is looked up. This view can write an unsigned PSBT. You sign it in your own wallet. It does not broadcast.";
  }
  return "Signs a txid, or the BIP-143 or BIP-341 sighash of a version-0 PSBT, and shows the 34-byte OP_RETURN. The PSBT is not modified. No consensus signature is created.";
}

export function ToolPicker({ tool, onTool }: { tool: ToolId; onTool: (id: ToolId) => void }) {
  return (
    <div className="grid grid-cols-2 gap-2 lg:grid-cols-4" role="tablist" aria-label="Bitcoin Lab tools">
      {tools.map((item) => {
        const on = item.id === tool;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onTool(item.id)}
            className={
              on
                ? "min-h-16 border-2 border-brass-2 bg-brass px-3 py-3 text-left text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass-2"
                : "min-h-16 border border-line bg-panel px-3 py-3 text-left hover:border-brass focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass-2"
            }
          >
            <span className={`font-mono text-[11px] ${on ? "text-ink/80" : "text-brass"}`}>Tool {item.id}</span>
            <span className={`mt-1 block text-sm font-medium ${on ? "text-ink" : "text-paper"}`}>{item.title}</span>
            <span className={`mt-1 block text-xs ${on ? "text-ink/80" : "text-muted"}`}>{item.status}</span>
          </button>
        );
      })}
    </div>
  );
}
