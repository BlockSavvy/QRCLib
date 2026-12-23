"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CryptoFirewall } from "@/components/crypto-firewall";
import { LabCta } from "@/components/lab-cta";
import { LAB_TOOLS } from "@/components/tool-picker";
import { Action, Note, Panel, Reading } from "@/components/ui";
import { HASH_WALLET_V10, JPEG_V5, P2MR_V14 } from "@/lib/lab-progress";
import { runBench, type Bench } from "@/lib/pq";

const tour = [
  ["/exchange", "Exchange", "Two parties agree on a secret. Hashes cannot do this part."],
  ["/sign", "Sign", "Lattice plus Ed25519. Both halves must pass. Aimed at a quantum computer."],
  ["/hash", "Hash", "SLH-DSA. No lattice and no curve. Larger today, not smaller."],
  ["/messages", "Mail", "That secret becomes an encrypted session. It is not forward secret."],
  ["/bitcoin", "Bitcoin", "The older P2PKH page. Same limit: the chain only sees the commitment."],
  ["/envelope", "Envelope", "A lattice computation with a short horizon, not archival secrecy."],
];

type Job = "agree" | "sign" | "hide" | "btc";
type Worry = "quantum" | "structure";

const advice: Record<Job, Record<Worry, { href: string; title: string; body: string }>> = {
  agree: {
    quantum: {
      href: "/exchange",
      title: "X-Wing",
      body: "Key agreement needs a trapdoor. Hashes do not provide one. X-Wing stays confidential if either ML-KEM-768 or X25519 holds. The library also speaks ML-KEM-1024. There is no standard parameter set ten times larger, and inventing one would be a new cryptosystem.",
    },
    structure: {
      href: "/exchange",
      title: "Still X-Wing",
      body: "A shortcut in lattices does not create a hash-based replacement for key agreement. The theorem is older than this argument: key agreement does not reduce to one-way functions. Use the hybrid, and treat long-term secrecy as something you rotate.",
    },
  },
  sign: {
    quantum: {
      href: "/sign",
      title: "Hybrid signature",
      body: "ML-DSA-65 is there for a quantum computer. Ed25519 is there in case the lattice fails and the curve does not. Forging it means forging both. The signature is 3,373 bytes.",
    },
    structure: {
      href: "/hash",
      title: "SLH-DSA-SHA2-128f",
      body: "This is the case for a hash signature. It does not use a lattice or a curve. It is 17,088 bytes, so it is the conservative choice, not the compact one. Python cannot run it until cryptography ships FIPS 205.",
    },
  },
  hide: {
    quantum: {
      href: "/envelope",
      title: "Do not archive secrets here",
      body: "CKKS is a lattice. A quantum computer is not what breaks it. An improved lattice estimate might. Use it for a short computation an agent must not read in the clear, then throw the ciphertexts away.",
    },
    structure: {
      href: "/envelope",
      title: "This is the assumption under pressure",
      body: "The envelope is fully homomorphic encryption on a lattice. If that family takes a hit, the envelope takes the hit. It was never a long-term vault. The agent is also assumed not to substitute an answer.",
    },
  },
  btc: {
    quantum: {
      href: "/workbench",
      title: "Open Bitcoin Lab",
      body: "An address that has never sent a transaction has not published its public key. When you do spend, miners still check secp256k1. The post-quantum signature stays off chain, behind a 32-byte commitment.",
    },
    structure: {
      href: "/workbench",
      title: "Open Bitcoin Lab",
      body: "Gather a multisig off chain, so the individual signatures are not published. A break then degrades to whoever holds the bundle, not to the whole network. Do not rush a migration to do this.",
    },
  },
};

export default function Home() {
  const [bench, setBench] = useState<Bench | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [job, setJob] = useState<Job>("btc");
  const [worry, setWorry] = useState<Worry>("quantum");
  const pick = advice[job][worry];

  function go() {
    setBusy(true);
    setError(null);
    setTimeout(() => {
      try {
        setBench(runBench());
      } catch (err) {
        setError(err instanceof Error ? err.message : "Bench failed");
      } finally {
        setBusy(false);
      }
    }, 30);
  }

  useEffect(() => {
    go();
  }, []);

  return (
    <div className="space-y-8">
      <section className="grid gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(16rem,0.8fr)] lg:items-end">
        <div>
          <p className="font-mono text-[11px] tracking-wide text-brass">QRCLIB · HYBRID POST-QUANTUM CRYPTO</p>
          <h1 className="mt-3 max-w-3xl text-3xl font-medium tracking-tight sm:text-4xl">
            Bitcoin Lab first. Then the locks behind it.
          </h1>
          <p className="mt-4 max-w-2xl text-base leading-relaxed text-muted">
            QRCLib is a post-quantum library and a browser lab. The Bitcoin Lab classifies scripts you paste, shows
            published migration bounds, commits 32 bytes without changing consensus, and reviews coin hygiene. Miners
            still check secp256k1. None of these tools makes coins quantum-safe.
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <LabCta size="hero" />
            <a
              href="#tools"
              className="inline-flex min-h-12 items-center border border-line bg-panel px-4 text-sm text-paper hover:border-brass"
            >
              Jump to Tools 01–04
            </a>
          </div>
        </div>
        <CryptoFirewall />
      </section>

      <section id="tools" className="space-y-3">
        <div>
          <p className="font-mono text-[11px] tracking-wide text-brass">BITCOIN LAB</p>
          <h2 className="mt-1 text-xl font-medium">Four tools. Open one and start.</h2>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {LAB_TOOLS.map((tool) => (
            <Link
              key={tool.id}
              href={`/workbench?tool=${tool.id}`}
              className="border border-line bg-panel p-4 hover:border-brass focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass-2"
            >
              <p className="font-mono text-[11px] text-brass">Tool {tool.id}</p>
              <p className="mt-2 text-lg font-medium text-paper">{tool.title}</p>
              <p className="mt-2 text-sm leading-relaxed text-muted">{tool.status}</p>
              <p className="mt-3 text-sm text-brass-2">{tool.action} →</p>
            </Link>
          ))}
        </div>
      </section>

      <section className="border border-line bg-panel p-4 sm:p-5">
        <p className="font-mono text-[11px] tracking-wide text-brass">PQCL LAB · {P2MR_V14.status}</p>
        <h2 className="mt-1 text-xl font-medium">Verified research, labelled honestly</h2>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted">
          Three panel-reviewed results sit in the Lab. P2MR {P2MR_V14.version} is {P2MR_V14.status} at claim level{" "}
          {P2MR_V14.claimLevel}, and JPEG {JPEG_V5.version} is {JPEG_V5.status} at claim level {JPEG_V5.claimLevel}. The
          hash-wallet result remains {HASH_WALLET_V10.status}. Research bounds stay research-only.
        </p>
        <ul className="mt-4 grid gap-3 md:grid-cols-3">
          <li className="border border-line bg-ink p-3">
            <p className="text-sm text-paper">{P2MR_V14.title}</p>
            <p className="mt-2 font-mono text-xs text-brass-2">
              {P2MR_V14.version} · {P2MR_V14.status}
            </p>
            <p className="mt-2 text-xs leading-relaxed text-muted">
              Mainnet snapshot at block {P2MR_V14.snapshotBlock}: {P2MR_V14.strictlyExposed} strict-reuse outputs.
            </p>
          </li>
          <li className="border border-line bg-ink p-3">
            <p className="text-sm text-paper">{HASH_WALLET_V10.title}</p>
            <p className="mt-2 font-mono text-xs text-brass-2">
              {HASH_WALLET_V10.version} · {HASH_WALLET_V10.status}
            </p>
            <p className="mt-2 text-xs leading-relaxed text-muted">
              TLA+ invariants. Defects {HASH_WALLET_V10.defects} caught.
            </p>
          </li>
          <li className="border border-line bg-ink p-3">
            <p className="text-sm text-paper">{JPEG_V5.title}</p>
            <p className="mt-2 font-mono text-xs text-brass-2">
              {JPEG_V5.version} · {JPEG_V5.status}
            </p>
            <p className="mt-2 text-xs leading-relaxed text-muted">
              ML-DSA-65 R_0 = {JPEG_V5.mldsaR0}, R_5 = {JPEG_V5.mldsaR5}. SLH-DSA-128f {JPEG_V5.slhdsa}. SHRINCS
              stateless {JPEG_V5.shrincsStateless}.
            </p>
          </li>
        </ul>
        <Link href="/workbench#lab-progress" className="mt-4 inline-flex min-h-11 items-center text-sm text-brass-2">
          Read the verified Lab progress →
        </Link>
      </section>

      <Panel eyebrow="CRYPTO PAGES" title="What are you actually doing?">
        <Choice
          label="Job"
          value={job}
          options={[
            ["btc", "Work on Bitcoin coins"],
            ["agree", "Agree on a secret"],
            ["sign", "Sign a message"],
            ["hide", "Hide numbers"],
          ]}
          onChange={setJob}
        />
        <Choice
          label="Worry"
          value={worry}
          options={[
            ["quantum", "A quantum computer"],
            ["structure", "A shortcut in the math"],
          ]}
          onChange={setWorry}
        />
        <Reading>{pick.body}</Reading>
        {pick.href === "/workbench" ? (
          <LabCta />
        ) : (
          <Link href={pick.href} className="inline-flex min-h-11 items-center border border-brass bg-brass px-4 text-sm text-ink">
            {pick.title}
          </Link>
        )}
      </Panel>

      <Panel eyebrow="LIBRARY PAGES" title="The other pages">
        <ul className="grid gap-3 sm:grid-cols-2">
          {tour.map(([href, label, line]) => (
            <li key={href} className="border border-line bg-ink p-3">
              <Link href={href} className="text-sm text-brass-2">
                {label}
              </Link>
              <p className="mt-1 text-sm leading-relaxed text-muted">{line}</p>
            </li>
          ))}
        </ul>
      </Panel>

      <Panel eyebrow="IN THIS BROWSER" title="A key agreement, then a signature">
        <Note>
          Pressing the button creates an X-Wing key, encapsulates a secret, decapsulates it, and signs
          a short message. It then flips one bit of the signature. Keys are thrown away when the function returns.
          The first run on a phone can take a few seconds. That is ML-DSA key generation, not a stall.
        </Note>
        {bench ? (
          <>
            <dl className="grid grid-cols-2 gap-3 font-mono text-xs sm:grid-cols-4">
              <Stat label="Shared secret" value={bench.matched ? "match" : "mismatch"} ok={bench.matched} />
              <Stat label="Flipped bit" value={bench.tamperRejected ? "rejected" : "accepted"} ok={bench.tamperRejected} />
              <Stat label="X-Wing" value={`${bench.kemMs.toFixed(0)} ms`} ok />
              <Stat label="Hybrid sign" value={`${bench.signMs.toFixed(0)} ms`} ok />
            </dl>
            <Reading>
              {bench.matched
                ? "Match means both sides computed the same 32-byte secret. It was never placed in the ciphertext."
                : "Mismatch means the two sides disagreed. That is a bug, not a feature."}{" "}
              {bench.tamperRejected
                ? "Rejected means changing one bit of the signature made verification fail."
                : "The flipped signature was accepted. That should not happen."}{" "}
              The times are this browser, not a server.
            </Reading>
          </>
        ) : (
          <p className="font-mono text-xs text-brass">{busy ? "Generating keys and signing…" : "Idle"}</p>
        )}
        {error ? <p className="text-sm text-alarm">{error}</p> : null}
        <Action onClick={go} disabled={busy}>
          {busy ? "Running" : "Run again"}
        </Action>
      </Panel>

      <Panel eyebrow="SIZES" title="The hybrid is mostly the lattice half">
        <Size label="Ed25519 signature" bytes={64} max={3373} />
        <Size label="ML-DSA-65 signature" bytes={3309} max={3373} />
        <Size label="Hybrid signature" bytes={3373} max={3373} />
        <Size label="X25519 public key" bytes={32} max={1216} />
        <Size label="X-Wing public key" bytes={1216} max={1216} />
        <Note>
          A Bitcoin OP_RETURN output holds 80 bytes. The hybrid signature is 3,373 bytes, so it cannot go in the
          transaction. The hash signature is larger still, 17,088 bytes. The Bitcoin Lab puts a 32-byte hash of
          the attestation on chain instead.
        </Note>
      </Panel>
    </div>
  );
}

function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: [T, string][];
  onChange: (next: T) => void;
}) {
  return (
    <div>
      <p className="mb-2 text-xs text-muted">{label}</p>
      <div className="flex flex-wrap gap-2">
        {options.map(([id, text]) => (
          <button
            key={id}
            type="button"
            onClick={() => onChange(id)}
            className={
              value === id
                ? "min-h-11 border border-brass bg-brass px-3 text-sm text-ink"
                : "min-h-11 border border-line bg-ink px-3 text-sm text-paper"
            }
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

function Stat({ label, value, ok }: { label: string; value: string; ok: boolean }) {
  return (
    <div className="border border-line bg-ink p-3">
      <dt className="text-muted">{label}</dt>
      <dd className={ok ? "mt-1 text-brass-2" : "mt-1 text-alarm"}>{value}</dd>
    </div>
  );
}

function Size({ label, bytes, max }: { label: string; bytes: number; max: number }) {
  const width = Math.max(2, Math.round((bytes / max) * 100));
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between gap-3 text-xs text-muted">
        <span>{label}</span>
        <span className="font-mono">{bytes} B</span>
      </div>
      <div className="h-2 bg-panel-2">
        <div className="h-2 bg-brass" style={{ width: `${width}%` }} />
      </div>
    </div>
  );
}
