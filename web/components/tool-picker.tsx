"use client";

const tools = [
  {
    id: "01",
    title: "Exposure auditor",
    status: "In this browser. No chain lookup.",
  },
  {
    id: "02",
    title: "Blockspace estimator",
    status: "Vendored bounds. No chain lookup.",
  },
  {
    id: "03",
    title: "Attestation",
    status: "Txid and PSBT v0, in this browser",
  },
  {
    id: "04",
    title: "Hygiene view",
    status: "Watch-only. Unsigned PSBT. No lookup.",
  },
] as const;

export type ToolId = (typeof tools)[number]["id"];

export function toolCopy(id: ToolId): string {
  if (id === "01") {
    return "Paste addresses, scriptPubKeys, or outputs. The score uses the rules in the output pane. Nothing is looked up.";
  }
  if (id === "02") {
    return "Shows published day bounds from one research export. Four shares. Assumes BIP-360 activation. Queueing and fees are out of scope.";
  }
  if (id === "04") {
    return "Load addresses, scriptPubKeys, a Bitcoin Core listunspent file, or the documented CSV. Rules are Tool 01's. Nothing is looked up. This view can write an unsigned PSBT. You sign it in your own wallet. It does not broadcast.";
  }
  return "Signs a txid, or the BIP-143 or BIP-341 sighash of a version-0 PSBT, and shows the 34-byte OP_RETURN. The PSBT is not modified. No consensus signature is created.";
}

export function ToolPicker({ tool, onTool }: { tool: ToolId; onTool: (id: ToolId) => void }) {
  return (
    <div className="grid gap-2">
      {tools.map((item) => {
        const on = item.id === tool;
        return (
          <button
            key={item.id}
            type="button"
            aria-pressed={on}
            onClick={() => onTool(item.id)}
            className={
              on
                ? "min-h-11 border border-brass bg-ink px-3 py-2 text-left"
                : "min-h-11 border border-line bg-ink px-3 py-2 text-left"
            }
          >
            <span className="font-mono text-[11px] text-brass">{item.id}</span>
            <span className="mt-1 block text-sm text-paper">{item.title}</span>
            <span className="mt-1 block text-xs text-muted">{item.status}</span>
          </button>
        );
      })}
    </div>
  );
}
