"use client";

import { useState } from "react";
import { Studio } from "@/components/studio";
import { toolCopy } from "@/components/tool-picker";
import { Action, Note, Python, Reading } from "@/components/ui";
import {
  attestationMessage,
  attestDigest,
  attestTxid,
  generateSigner,
  txidMessage,
  type BtcSigner,
  type DigestKind,
  type SpendContextName,
  type TxidAttestation,
} from "@/lib/btc";
import { secretRefusal } from "@/lib/exposure";
import { equalBytes, hybridVerify, toHex } from "@/lib/pq";
import {
  isP2shScript,
  isP2trScript,
  isP2wpkhScript,
  isP2wshScript,
  parsePsbt,
  previewSighash,
  preparePsbtSighash,
  replaceInputAmount,
  examplePsbtBase64,
  type ParsedPsbt,
} from "@/lib/psbt";

type Mode = "txid" | "psbt";

type Signed = TxidAttestation & {
  signer: BtcSigner;
  timestamp: string;
  mode: Mode;
  txid: string;
  parsed: ParsedPsbt | null;
  inputIndex: number;
  kind: DigestKind;
  digest: Uint8Array;
  hashType: number | null;
};

function validTxid(value: string): boolean {
  return /^[0-9a-fA-F]{64}$/.test(value.trim());
}

function hashTypeName(value: number): string {
  const names = ["SIGHASH_DEFAULT", "SIGHASH_ALL", "SIGHASH_NONE", "SIGHASH_SINGLE"];
  const base = names[value & 0x03] ?? `0x${value.toString(16)}`;
  return value & 0x80 ? `${base} | ANYONECANPAY` : base;
}

function scriptName(script: Uint8Array): string {
  if (!script.length) return "no UTXO";
  if (isP2wpkhScript(script)) return "P2WPKH";
  if (isP2wshScript(script)) return "P2WSH";
  if (isP2shScript(script)) return "P2SH";
  if (isP2trScript(script)) return "P2TR";
  if (script[0] === 0x6a) return "OP_RETURN";
  return "other";
}

function pythonSource(context: SpendContextName, mode: Mode, txid: string, timestamp: string | null): string {
  const name = context === "p2wpkh" ? "P2WPKH" : "P2TR";
  const stamp = timestamp ? `, timestamp="${timestamp}"` : "";
  if (mode === "psbt") {
    return `from qrclib.bitcoin import PQAttestationSigner, SpendContext

signer = PQAttestationSigner.generate(SpendContext.${name})
# Base64 in, statement out. The PSBT bytes are not written back.
attestation = signer.attest_psbt(psbt_base64, 0${stamp})
assert attestation.verify()
assert len(attestation.op_return_script()) == 34`;
  }
  const hex = validTxid(txid) ? txid.trim().toLowerCase() : "1".repeat(64);
  const note = validTxid(txid) ? "" : "# the field is not 64 hex characters, so the button will refuse it\n";
  return `${note}from qrclib.bitcoin import PQAttestationSigner, SpendContext

signer = PQAttestationSigner.generate(SpendContext.${name})
attestation = signer.attest_txid("${hex}"${stamp})
assert attestation.verify()
assert len(attestation.op_return_script()) == 34`;
}

export function AttestTool() {
  const [mode, setMode] = useState<Mode>("txid");
  const [context, setContext] = useState<SpendContextName>("p2wpkh");
  const [txid, setTxid] = useState("11".repeat(32));
  const [psbt, setPsbt] = useState("");
  const [inputIndex, setInputIndex] = useState("0");
  const [checkAmount, setCheckAmount] = useState("");
  const [signer, setSigner] = useState<BtcSigner | null>(null);
  const [signed, setSigned] = useState<Signed | null>(null);
  const [preview, setPreview] = useState<{ parsed: ParsedPsbt; digest: string; kind: DigestKind; hashType: number } | null>(null);
  const [flip, setFlip] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function chooseContext(next: SpendContextName) {
    setContext(next);
    setSigner(null);
    setSigned(null);
    setPreview(null);
    setFlip(false);
    setError(null);
  }

  function freshKey() {
    setSigner(null);
    setSigned(null);
    setPreview(null);
    setFlip(false);
    setError(null);
  }

  function protect() {
    setBusy(true);
    setError(null);
    setFlip(false);
    setPreview(null);
    const draftTxid = txid;
    const draftContext = context;
    const draftSigner = signer;
    const draftPsbt = psbt;
    const draftIndex = Number(inputIndex);
    const draftMode = mode;
    setTimeout(() => {
      try {
        const refused = draftMode === "psbt" ? secretRefusal(draftPsbt) : null;
        if (refused) {
          setPsbt("");
          setSigned(null);
          throw new Error(refused);
        }
        const next = draftSigner ?? generateSigner(draftContext);
        const stamp = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
        if (draftMode === "txid") {
          const attestation = attestTxid(next, draftTxid.trim(), stamp);
          setSigner(next);
          setSigned({
            ...attestation,
            signer: next,
            timestamp: stamp,
            mode: "txid",
            txid: draftTxid.trim().toLowerCase(),
            parsed: null,
            inputIndex: 0,
            kind: 1,
            digest: attestation.message.subarray(21, 53),
            hashType: null,
          });
        } else {
          if (!Number.isInteger(draftIndex) || draftIndex < 0) throw new Error("input index out of range");
          const parsed = parsePsbt(draftPsbt);
          let shown: { digest: string; kind: DigestKind; hashType: number } | null = null;
          try {
            const open = previewSighash(parsed, draftIndex);
            shown = { digest: toHex(open.digest), kind: open.kind, hashType: open.hashType };
            setPreview({ parsed, ...shown });
          } catch (previewError) {
            setPreview(null);
            throw previewError;
          }
          const prepared = preparePsbtSighash(parsed, draftIndex, next);
          const attestation = attestDigest(next, prepared.kind, prepared.digest, stamp);
          setSigner(next);
          setCheckAmount("");
          setSigned({
            ...attestation,
            signer: next,
            timestamp: stamp,
            mode: "psbt",
            txid: "",
            parsed,
            inputIndex: draftIndex,
            kind: prepared.kind,
            digest: prepared.digest,
            hashType: prepared.hashType,
          });
        }
      } catch (err) {
        setSigned(null);
        setError(err instanceof Error ? err.message : "Could not attest");
      } finally {
        setBusy(false);
      }
    }, 20);
  }

  function fillExample() {
    setError(null);
    setFlip(false);
    setSigned(null);
    setPreview(null);
    const next = signer ?? generateSigner(context);
    setSigner(next);
    setPsbt(examplePsbtBase64(next.script));
    setInputIndex("0");
    setMode("psbt");
    setCheckAmount("");
  }

  return (
    <Studio
      controls={
        <div className="space-y-4">
          <div>
            <p className="font-mono text-[11px] tracking-wide text-brass">TOOL 03 · ATTESTATION</p>
            <h2 className="mt-1 text-lg font-medium">Sign a statement. Keep it off chain.</h2>
          </div>
          <div>
            <p className="mb-2 text-xs text-muted">What to sign</p>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ["txid", "Txid"],
                  ["psbt", "PSBT v0"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={mode === id}
                  onClick={() => {
                    setMode(id);
                    setSigned(null);
                    setPreview(null);
                    setFlip(false);
                    setError(null);
                  }}
                  className={
                    mode === id
                      ? "min-h-11 border border-brass bg-brass px-3 text-sm text-ink"
                      : "min-h-11 border border-line bg-ink px-3 text-sm text-paper"
                  }
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <p className="mb-2 text-xs text-muted">Output context of the key that signs the statement</p>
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
          {mode === "txid" ? (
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
          ) : (
            <>
              <label className="block">
                <span className="mb-1 block text-xs text-muted">PSBT version 0, base64. Hex that starts with the PSBT magic is also read.</span>
                <textarea
                  value={psbt}
                  onChange={(event) => setPsbt(event.target.value)}
                  spellCheck={false}
                  autoCapitalize="none"
                  autoCorrect="off"
                  className="min-h-32 w-full border border-line bg-ink px-3 py-3 font-mono text-xs outline-none"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs text-muted">Input index</span>
                <input
                  value={inputIndex}
                  onChange={(event) => setInputIndex(event.target.value)}
                  inputMode="numeric"
                  className="w-28 border border-line bg-ink px-3 py-3 font-mono text-xs outline-none"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs text-muted">
                  Sats to substitute for that input in the check. Empty uses the PSBT amount. The PSBT is not rewritten.
                </span>
                <input
                  value={checkAmount}
                  onChange={(event) => setCheckAmount(event.target.value)}
                  inputMode="numeric"
                  data-testid="amount-check"
                  className="w-full border border-line bg-ink px-3 py-3 font-mono text-xs outline-none"
                />
              </label>
            </>
          )}
          <div className="flex flex-wrap gap-2">
            <Action onClick={protect} disabled={busy}>
              {busy ? "Signing" : mode === "txid" ? "Attest this txid" : "Attest this input"}
            </Action>
            {mode === "psbt" ? (
              <Action onClick={fillExample} quiet disabled={busy}>
                Example PSBT for this key
              </Action>
            ) : null}
            <Action onClick={freshKey} quiet disabled={busy}>
              New key
            </Action>
            <Action onClick={() => setFlip((value) => !value)} quiet disabled={!signed}>
              {flip ? "Restore the signature" : "Flip the last signature byte"}
            </Action>
          </div>
          {error ? <p className="text-sm text-alarm">{error}</p> : null}
          <Note>{toolCopy("03")}</Note>
          <Note>
            Refused, with the same messages as the Python signer: script path, a final witness annex, P2SH, P2SH-P2WPKH,
            P2SH-P2WSH, P2WSH, PSBT version 2, and any BIP-143 hash type other than SIGHASH_ALL. A private key pasted here is
            cleared and is not shown below.
          </Note>
        </div>
      }
      output={
        <AttestationOutput
          signed={signed}
          preview={preview}
          txid={txid}
          flip={flip}
          context={context}
          mode={mode}
          checkAmount={checkAmount}
        />
      }
    />
  );
}

function AttestationOutput({
  signed,
  preview,
  txid,
  flip,
  context,
  mode,
  checkAmount,
}: {
  signed: Signed | null;
  preview: { parsed: ParsedPsbt; digest: string; kind: DigestKind; hashType: number } | null;
  txid: string;
  flip: boolean;
  context: SpendContextName;
  mode: Mode;
  checkAmount: string;
}) {
  if (!signed) {
    return (
      <div className="space-y-3">
        <h2 className="text-lg font-medium">{preview ? "Sighash only" : "No attestation yet"}</h2>
        {preview ? <PreviewBlock preview={preview} /> : null}
        <Note>
          The key is created when you attest, and it is kept until you change context or ask for a new one. The secp256k1
          secret is not retained after the script is derived. This page cannot spend. An example PSBT spends that public
          script and is not a consensus transaction.
        </Note>
        <Python source={pythonSource(context, mode, txid, null)} />
      </div>
    );
  }

  const signature = new Uint8Array(signed.signature);
  if (flip) signature[signature.length - 1] ^= 1;
  let message = signed.message;
  let digestNote = "";
  let amountError: string | null = null;
  if (signed.mode === "psbt" && signed.parsed && checkAmount.trim()) {
    if (!/^\d+$/.test(checkAmount.trim())) amountError = "That amount is not a whole number of sats, so the check was not run.";
    else {
      const value = Number(checkAmount.trim());
      const current = signed.parsed.tx.inputs[signed.inputIndex]?.value;
      if (value !== current) {
        try {
          const replaced = replaceInputAmount(signed.parsed, signed.inputIndex, value);
          const next = previewSighash(replaced, signed.inputIndex);
          message = attestationMessage(signed.signer, next.kind, next.digest, signed.timestamp);
          digestNote = `Signed digest ${toHex(signed.digest)}. Check digest ${toHex(next.digest)}.`;
        } catch (error) {
          amountError = error instanceof Error ? error.message : "Could not recompute the sighash";
        }
      }
    }
  }
  const txidOk = signed.mode === "psbt" || validTxid(txid);
  const changed = signed.mode === "txid" && txidOk && txid.trim().toLowerCase() !== signed.txid;
  if (signed.mode === "txid" && changed) message = txidMessage(signed.signer, txid.trim(), signed.timestamp);
  const ok = !amountError && txidOk && hybridVerify(signed.signer.signing.publicKey, message, signature);
  const carries =
    signed.script.length === 34 && signed.script[0] === 0x6a && signed.script[1] === 0x20 && equalBytes(signed.script.subarray(2), signed.commitment);
  const contextLabel = signed.signer.context === "p2wpkh" ? "P2WPKH" : "P2TR";
  const amountChanged = Boolean(digestNote);

  let verdict = "The hybrid signature matches this statement. Miners would see the commitment, not the signature.";
  if (amountError) verdict = amountError;
  else if (!txidOk) verdict = "The txid field is not 64 hex characters, so this signature is not being checked against it.";
  else if (!ok && changed && flip) verdict = "The txid changed, and the last signature byte was flipped. Verification failed.";
  else if (!ok && changed) verdict = "The txid no longer matches the signed statement. Verification failed.";
  else if (!ok && flip && amountChanged) verdict = "The input amount changed, and the last signature byte was flipped. Verification failed.";
  else if (!ok && amountChanged) verdict = "The input amount changed, so the sighash changed. Verification failed. The PSBT was not rewritten.";
  else if (!ok && flip) verdict = "The last signature byte was flipped. Verification failed, and nothing was accepted.";
  else if (!ok) verdict = "Verification failed.";

  return (
    <div className="space-y-3">
      <h2 className="text-lg font-medium" data-testid="verify-result">
        {ok ? "Statement verifies" : "Statement does not verify"}
      </h2>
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
        {signed.mode === "psbt" ? (
          <div>
            <dt className="text-muted">
              {signed.kind === 2 ? "BIP-143 sighash, SIGHASH_ALL" : `BIP-341 key-path sighash, ${hashTypeName(signed.hashType ?? 0)}`}
            </dt>
            <dd className="break-all" data-testid="sighash">
              {toHex(signed.digest)}
            </dd>
          </div>
        ) : null}
        {signed.signer.outputKey ? (
          <div>
            <dt className="text-muted">Taproot output key, x-only</dt>
            <dd className="break-all">{toHex(signed.signer.outputKey)}</dd>
          </div>
        ) : null}
        <div>
          <dt className="text-muted">Hybrid signature, kept off chain</dt>
          <dd>
            {signed.signature.length} B{flip ? ", last byte flipped in the check only" : ""}
          </dd>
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
      {digestNote ? <Note>{digestNote}</Note> : null}
      {signed.parsed ? <InputList parsed={signed.parsed} active={signed.inputIndex} /> : null}
      <Reading>{verdict}</Reading>
      <Note>
        {carries
          ? "The script is OP_RETURN, a 32-byte push, and that push is SHA-256 of the statement plus the signature. A txid commitment does not prove this key can spend an input. A sighash commitment covers the digest defined by BIP-143 or BIP-341, not a consensus signature."
          : "The script does not match the commitment. Do not treat this attestation as well-formed."}{" "}
        {contextLabel === "P2TR"
          ? "The output key is the BIP-341 tweak of the internal key with an empty Merkle root."
          : "The witness program is HASH160 of the compressed secp256k1 key, per BIP-141."}
      </Note>
      <Python source={pythonSource(signed.signer.context, signed.mode, signed.mode === "txid" ? signed.txid : txid, signed.timestamp)} />
      <Note>The snippet is the same call, not the same key. The key was not sent anywhere.</Note>
    </div>
  );
}

function PreviewBlock({ preview }: { preview: { parsed: ParsedPsbt; digest: string; kind: DigestKind; hashType: number } }) {
  return (
    <div className="space-y-2">
      <p className="break-all font-mono text-xs" data-testid="sighash">
        {preview.digest}
      </p>
      <Note>
        {preview.kind === 2 ? "BIP-143 SIGHASH_ALL" : `BIP-341 ${hashTypeName(preview.hashType)}`}. This digest was not signed,
        because the spent script is not the script of this signer, or signing was refused. The PSBT was not modified.
      </Note>
      <InputList parsed={preview.parsed} active={0} />
    </div>
  );
}

function InputList({ parsed, active }: { parsed: ParsedPsbt; active: number }) {
  return (
    <ul className="space-y-2">
      {parsed.tx.inputs.map((input, index) => (
        <li key={index} className="font-mono text-xs text-muted">
          Input {index}
          {index === active ? " · attested" : ""} · {scriptName(input.script)} · {input.utxoKnown ? `${input.value} sats` : "value unknown"}
        </li>
      ))}
    </ul>
  );
}
