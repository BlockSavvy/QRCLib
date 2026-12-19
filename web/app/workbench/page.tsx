"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AttestTool } from "@/components/attest-tool";
import { BlockspaceTool } from "@/components/blockspace-tool";
import { CryptoFirewall } from "@/components/crypto-firewall";
import { ExposureTool } from "@/components/exposure-tool";
import { HygieneTool } from "@/components/hygiene-tool";
import { LabProgress } from "@/components/lab-progress";
import { ToolPicker, type ToolId } from "@/components/tool-picker";

function readTool(value: string | null): ToolId {
  return value === "01" || value === "02" || value === "03" || value === "04" ? value : "01";
}

function Workbench() {
  const params = useSearchParams();
  const router = useRouter();
  const [tool, setTool] = useState<ToolId>(() => readTool(params.get("tool")));

  useEffect(() => {
    setTool(readTool(params.get("tool")));
  }, [params]);

  function onTool(id: ToolId) {
    setTool(id);
    const url = new URL(window.location.href);
    url.searchParams.set("tool", id);
    router.replace(`${url.pathname}?${url.searchParams.toString()}`);
  }

  return (
    <div className="space-y-5">
      <header className="max-w-3xl">
        <p className="font-mono text-[11px] tracking-wide text-brass">BITCOIN LAB · WORKBENCH</p>
        <h1 className="mt-2 text-2xl font-medium sm:text-3xl">Pick a tool. Paste what you have. Nothing is looked up.</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted">
          Tool 01 scores outputs. Tool 02 shows published migration bounds. Tool 03 commits 32 bytes for a txid or a
          version-0 PSBT. Tool 04 is a watch-only hygiene view that can write an unsigned PSBT. You sign that PSBT in
          your own wallet. These tools hold no spending key, do not broadcast, and do not make coins quantum-safe.
        </p>
      </header>
      <CryptoFirewall compact />
      <ToolPicker tool={tool} onTool={onTool} />
      {tool === "01" ? <ExposureTool /> : null}
      {tool === "02" ? <BlockspaceTool /> : null}
      {tool === "03" ? <AttestTool /> : null}
      {tool === "04" ? <HygieneTool onTool={onTool} /> : null}
      <LabProgress />
    </div>
  );
}

export default function WorkbenchPage() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">Loading Bitcoin Lab…</p>}>
      <Workbench />
    </Suspense>
  );
}
