"use client";

import { useEffect, useState } from "react";
import { AttestTool } from "@/components/attest-tool";
import { BlockspaceTool } from "@/components/blockspace-tool";
import { ExposureTool } from "@/components/exposure-tool";
import { HygieneTool } from "@/components/hygiene-tool";
import type { ToolId } from "@/components/tool-picker";

function readTool(value: string | null): ToolId | null {
  return value === "01" || value === "02" || value === "03" || value === "04" ? value : null;
}

export default function WorkbenchPage() {
  const [tool, setTool] = useState<ToolId>("01");

  useEffect(() => {
    const initial = readTool(new URLSearchParams(window.location.search).get("tool"));
    if (initial) setTool(initial);
  }, []);

  function onTool(id: ToolId) {
    setTool(id);
    const url = new URL(window.location.href);
    url.searchParams.set("tool", id);
    window.history.replaceState(null, "", `${url.pathname}?${url.searchParams.toString()}`);
  }

  return (
    <div className="space-y-4">
      <header className="max-w-3xl">
        <p className="font-mono text-[11px] tracking-wide text-brass">BITCOIN WORKBENCH</p>
        <h1 className="mt-2 text-2xl font-medium">Classify a script. Read a published bound. Commit 32 bytes. Review hygiene.</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted">
          Miners still check secp256k1. Tool 01 scores outputs you paste. A public key in the script is exposed now. A hash
          is not, until a spend you actually supplied reveals it. Tool 02 shows day bounds from one research export for a
          move of S_struct into P2MR, or into one PQB vault per UTXO. Tool 03 signs a hybrid statement about a txid or a
          version-0 PSBT sighash and shows the 34-byte OP_RETURN. Tool 04 is a watch-only hygiene view of coins you paste
          or load from a file on this computer. It can write an unsigned PSBT. You sign that PSBT in your own wallet. It
          holds no key and it does not broadcast. None of these tools makes the coins quantum-safe.
        </p>
      </header>
      {tool === "01" ? <ExposureTool tool={tool} onTool={onTool} /> : null}
      {tool === "02" ? <BlockspaceTool tool={tool} onTool={onTool} /> : null}
      {tool === "03" ? <AttestTool tool={tool} onTool={onTool} /> : null}
      {tool === "04" ? <HygieneTool tool={tool} onTool={onTool} /> : null}
    </div>
  );
}
