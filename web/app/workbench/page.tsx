"use client";

import { useState } from "react";
import { AttestTool } from "@/components/attest-tool";
import { ExposureTool } from "@/components/exposure-tool";
import { Studio } from "@/components/studio";
import { ToolPicker, toolCopy, type ToolId } from "@/components/tool-picker";
import { Note } from "@/components/ui";

export default function WorkbenchPage() {
  const [tool, setTool] = useState<ToolId>("01");
  return (
    <div className="space-y-4">
      <header className="max-w-3xl">
        <p className="font-mono text-[11px] tracking-wide text-brass">BITCOIN WORKBENCH</p>
        <h1 className="mt-2 text-2xl font-medium">Classify the script. Commit 32 bytes. Do not pretend to read the chain.</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted">
          Miners still check secp256k1. Tool 01 scores outputs you paste. A public key in the script is exposed now. A hash
          is not, until a spend you actually supplied reveals it. Tool 03 signs a hybrid statement about a txid or a
          version-0 PSBT sighash and shows the 34-byte OP_RETURN. Neither tool makes the coins quantum-safe.
        </p>
      </header>
      {tool === "01" ? <ExposureTool tool={tool} onTool={setTool} /> : null}
      {tool === "02" ? (
        <Studio
          controls={
            <div className="space-y-4">
              <ToolPicker tool={tool} onTool={setTool} />
              <Note>{toolCopy("02")}</Note>
            </div>
          }
          output={
            <div className="space-y-3">
              <h2 className="text-lg font-medium">Nothing was computed</h2>
              <Note>There is no weight, fee, or attack result. Those numbers are not being estimated.</Note>
            </div>
          }
        />
      ) : null}
      {tool === "03" ? <AttestTool tool={tool} onTool={setTool} /> : null}
    </div>
  );
}
