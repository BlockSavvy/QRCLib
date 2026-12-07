"use client";

import { useState } from "react";
import { Studio } from "@/components/studio";
import { Action, Note, Python, Reading } from "@/components/ui";
import { attestTxid, generateSigner, txidMessage, type BtcSigner, type SpendContextName, type TxidAttestation } from "@/lib/btc";
import { equalBytes, hybridVerify, toHex } from "@/lib/pq";

const tools = [
  {
    id: "01",
    title: "Exposure auditor",
    status: "Not in this build",
    body: "This would classify outputs whose secp256k1 key is already public. It is not running. This page does not read a block, a node, or an address history.",
  },
  {
    id: "02",
    title: "Blockspace estimator",
    status: "Not in this build",
    body: "This would estimate witness weight. No fee rate, no size model, and no attack simulation are running.",
  },
  {
    id: "03",
    title: "Attestation",
    status: "Txid only, in this browser",
    body: "Signs a txid for a P2WPKH or P2TR key and shows the 32-byte commitment. BIP-143, BIP-341, and PSBT parsing are in the Python library. They are not run here.",
  },
] as const;

type ToolId = (typeof tools)[number]["id"];

type Signed = TxidAttestation & {
  signer: BtcSigner;
  txid: string;
  timestamp: string;
};

function validTxid(value: string): boolean {
  return /^[0-9a-fA-F]{64}$/.test(value.trim());
}

function pythonSource(context: SpendContextName, txid: string, timestamp: string | null): string {
  const name = context === "p2wpkh" ? "P2WPKH" : "P2TR";
  const hex = validTxid(txid) ? txid.trim().toLowerCase() : "1".repeat(64);
  const stamp = timestamp ? `, timestamp="${timestamp}"` : "";
  const note = validTxid(txid) ? "" : "# the field is not 64 hex characters, so the button will refuse it\n";
  return `${note}from qrclib.bitcoin import PQAttestationSigner, SpendContext

signer = PQAttestationSigner.generate(SpendContext.${name})
attestation = signer.attest_txid("${hex}"${stamp})
assert attestation.verify()
assert len(attestation.op_return_script()) == 34`;
}

export default function WorkbenchPage() {
  const [tool, setTool] = useState<ToolId>("03");
  const [context, setContext] = useState<SpendContextName>("p2wpkh");
  const [txid, setTxid] = useState("11".repeat(32));
  const [signer, setSigner] = useState<BtcSigner | null>(null);
  const [signed, setSigned] = useState<Signed | null>(null);
  const [flip, setFlip] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const selected = tools.find((item) => item.id === tool) ?? tools[2];

  function chooseTool(next: ToolId) {
    setTool(next);
  }

  function chooseContext(next: SpendContextName) {
    setContext(next);
    setSigner(null);
    setSigned(null);
    setFlip(false);
    setError(null);
  }

  function freshKey() {
    setSigner(null);
    setSigned(null);
    setFlip(false);
    setError(null);
  }

  function protect() {
    setBusy(true);
    setError(null);
    setFlip(false);
    const draftTxid = txid;
    const draftContext = context;
    const draftSigner = signer;
    setTimeout(() => {
      try {
        const next = draftSigner ?? generateSigner(draftContext);
        const stamp = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
        const attestation = attestTxid(next, draftTxid.trim(), stamp);
        setSigner(next);
        setSigned({ ...attestation, signer: next, txid: draftTxid.trim().toLowerCase(), timestamp: stamp });
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not attest");
      } finally {
        setBusy(false);
      }
    }, 20);
  }

  return (
    <div className="space-y-4">
      <header className="max-w-3xl">
        <p className="font-mono text-[11px] tracking-wide text-brass">BITCOIN WORKBENCH</p>
        <h1 className="mt-2 text-2xl font-medium">Commit 32 bytes. Leave the signature off the chain.</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted">
          Miners still check secp256k1. This page can sign a hybrid statement about a txid and a P2WPKH or P2TR
          script, then show the 34-byte OP_RETURN that would carry the hash. It does not look the txid up, and it
          does not make the coins quantum-safe.
        </p>
      </header>
      <Studio
        controls={
          <div className="space-y-4">
            <div className="grid gap-2">
              {tools.map((item) => {
                const on = item.id === tool;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => chooseTool(item.id)}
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
            {tool === "03" ? (
              <>
                <div>
                  <p className="mb-2 text-xs text-muted">Output context</p>
                  <div className="flex flex-wrap gap-2">
                    {(
                      [
                        ["p2wpkh", "P2WPKH"],
                        ["p2tr", "P2TR"],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        aria-pressed={context === id}
                        onClick={() => chooseContext(id)}
                        className={
                          context === id
                            ? "min-h-11 border border-brass bg-brass px-3 text-sm text-ink"
                            : "min-h-11 border border-line bg-ink px-3 text-sm text-paper"
                        }
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                <label className="block">
                  <span className="mb-1 block text-xs text-muted">Transaction id, 64 hex characters, display order</span>
                  <input
                    value={txid}
                    onChange={(event) => setTxid(event.target.value)}
                    className="w-full border border-line bg-ink px-3 py-3 font-mono text-xs outline-none"
                    spellCheck={false}
                    autoCapitalize="none"
                    autoCorrect="off"
                  />
                </label>
                <div className="flex flex-wrap gap-2">
                  <Action onClick={protect} disabled={busy}>
                    {busy ? "Signing" : "Attest this txid"}
                  </Action>
                  <Action onClick={freshKey} quiet disabled={busy}>
                    New key
                  </Action>
                  <Action onClick={() => setFlip((value) => !value)} quiet disabled={!signed}>
                    {flip ? "Restore the signature" : "Flip the last signature byte"}
                  </Action>
                </div>
                {error ? <p className="text-sm text-alarm">{error}</p> : null}
                <Note>{selected.body}</Note>
              </>
            ) : (
              <Note>{selected.body}</Note>
            )}
          </div>
        }
        output={
          tool !== "03" ? (
            <div className="space-y-3">
              <h2 className="text-lg font-medium">Nothing was computed</h2>
              <Reading>
                {tool === "01"
                  ? "There is no exposure result, because there is no chain lookup and no address was classified."
                  : "There is no weight, fee, or attack result. Those numbers are not being estimated."}
              </Reading>
            </div>
          ) : (
            <AttestationOutput signed={signed} txid={txid} flip={flip} context={context} />
          )
        }
      />
    </div>
  );
}

function AttestationOutput({
  signed,
  txid,
  flip,
  context,
}: {
  signed: Signed | null;
  txid: string;
  flip: boolean;
  context: SpendContextName;
}) {
  if (!signed) {
    return (
      <div className="space-y-3">
        <h2 className="text-lg font-medium">No attestation yet</h2>
        <Note>
          The key is created when you attest, and it is kept until you change context or ask for a new one. The
          secp256k1 secret is not retained after the address is derived. This page cannot spend.
        </Note>
        <Python source={pythonSource(context, txid, null)} />
      </div>
    );
  }

  const txidOk = validTxid(txid);
  const changed = txidOk && txid.trim().toLowerCase() !== signed.txid;
  const message = changed ? txidMessage(signed.signer, txid.trim(), signed.timestamp) : signed.message;
  const signature = new Uint8Array(signed.signature);
  if (flip) signature[signature.length - 1] ^= 1;
  const ok = txidOk && hybridVerify(signed.signer.signing.publicKey, message, signature);
  const carries =
    signed.script.length === 34 &&
    signed.script[0] === 0x6a &&
    signed.script[1] === 0x20 &&
    equalBytes(signed.script.subarray(2), signed.commitment);
  const contextLabel = signed.signer.context === "p2wpkh" ? "P2WPKH" : "P2TR";

  let verdict = "The hybrid signature matches this statement. Miners would see the commitment, not the signature.";
  if (!txidOk) verdict = "The txid field is not 64 hex characters, so this signature is not being checked against it.";
  else if (!ok && changed && flip) verdict = "The txid changed, and the last signature byte was flipped. Verification failed.";
  else if (!ok && changed) verdict = "The txid no longer matches the signed statement. Verification failed.";
  else if (!ok && flip) verdict = "The last signature byte was flipped. Verification failed, and nothing was accepted.";
  else if (!ok) verdict = "Verification failed.";

  return (
    <div className="space-y-3">
      <h2 className="text-lg font-medium">{ok ? "Statement verifies" : "Statement does not verify"}</h2>
      <dl className="space-y-2 font-mono text-xs">
        <div>
          <dt className="text-muted">
            {contextLabel === "P2WPKH"
              ? "Mainnet P2WPKH address. Spendable with secp256k1, not with the hybrid key."
              : "Mainnet P2TR address, key path, no script tree. Spending it still needs Schnorr, which was not created."}
          </dt>
          <dd className="break-all text-paper">{signed.signer.address}</dd>
        </div>
        <div>
          <dt className="text-muted">scriptPubKey</dt>
          <dd className="break-all">{toHex(signed.signer.script)}</dd>
        </div>
        {signed.signer.outputKey ? (
          <div>
            <dt className="text-muted">Taproot output key, x-only</dt>
            <dd className="break-all">{toHex(signed.signer.outputKey)}</dd>
          </div>
        ) : null}
        <div>
          <dt className="text-muted">Hybrid signature, kept off chain</dt>
          <dd>{signed.signature.length} B{flip ? ", last byte flipped in the check only" : ""}</dd>
        </div>
        <div>
          <dt className="text-muted">Timestamp that was signed</dt>
          <dd>{signed.timestamp}</dd>
        </div>
        <div>
          <dt className="text-muted">Commitment inside the script</dt>
          <dd className="break-all">{toHex(signed.commitment)}</dd>
        </div>
        <div>
          <dt className="text-muted">OP_RETURN script</dt>
          <dd className={carries ? "break-all text-brass-2" : "break-all text-alarm"}>{toHex(signed.script)}</dd>
        </div>
      </dl>
      <Reading>{verdict}</Reading>
      <Note>
        {carries
          ? "The script is OP_RETURN, a 32-byte push, and that push is SHA-256 of the statement plus the signature. A txid commitment does not prove this key can spend an input."
          : "The script does not match the commitment. Do not treat this attestation as well-formed."}{" "}
        {contextLabel === "P2TR"
          ? "The output key is the BIP-341 tweak of the internal key with an empty Merkle root."
          : "The witness program is HASH160 of the compressed secp256k1 key, per BIP-141."}
      </Note>
      <Python source={pythonSource(signed.signer.context, signed.txid, signed.timestamp)} />
      <Note>The snippet is the same call, not the same key. The key was not sent anywhere.</Note>
    </div>
  );
}
