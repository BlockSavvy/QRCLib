import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fromHex } from "./psbt.ts";
import {
  equalBytes,
  generateHybridSign,
  generateXwing,
  mailboxOffer,
  mailboxPacket,
  MAILBOX_HEADER_LEN,
  MAILBOX_MAGIC,
  MAILBOX_OFFER_TYPE,
  MAILBOX_PACKET_TYPE,
  openMailboxFrame,
  openMailboxOffer,
  openMailboxPacket,
  sessionKey,
  SIZES,
} from "./pq.ts";

const vector = JSON.parse(
  readFileSync(new URL("../../tests/vectors/mailbox_frame.json", import.meta.url), "utf8"),
) as {
  public_key_hex: string;
  offer_type: number;
  packet_type: number;
  offer_payload_hex: string;
  offer_wire_hex: string;
  packet_payload_hex: string;
  packet_wire_hex: string;
};

test("QRM2 frames match the Python mailbox vector", () => {
  const publicKey = fromHex(vector.public_key_hex);
  const cases = [
    {
      kind: MAILBOX_OFFER_TYPE,
      payload: fromHex(vector.offer_payload_hex),
      wire: fromHex(vector.offer_wire_hex),
    },
    {
      kind: MAILBOX_PACKET_TYPE,
      payload: fromHex(vector.packet_payload_hex),
      wire: fromHex(vector.packet_wire_hex),
    },
  ];
  for (const item of cases) {
    assert.equal(item.kind, item.kind === MAILBOX_OFFER_TYPE ? vector.offer_type : vector.packet_type);
    assert.ok(equalBytes(item.wire.subarray(0, MAILBOX_MAGIC.length), MAILBOX_MAGIC));
    assert.equal(item.wire[MAILBOX_MAGIC.length], item.kind);
    assert.deepEqual(openMailboxFrame(item.wire, item.kind, publicKey), item.payload);
    const forged = new Uint8Array(item.wire);
    forged[MAILBOX_MAGIC.length] ^= 0x03;
    const other = item.kind === MAILBOX_OFFER_TYPE ? MAILBOX_PACKET_TYPE : MAILBOX_OFFER_TYPE;
    assert.throws(() => openMailboxFrame(forged, other, publicKey));
    assert.throws(() => openMailboxFrame(item.wire.subarray(1), item.kind, publicKey), /unsupported mailbox version/);
  }
  assert.throws(
    () => openMailboxFrame(fromHex(vector.packet_wire_hex), MAILBOX_OFFER_TYPE, publicKey),
    /unexpected mailbox message type/,
  );
});

test("a packet is not opened as an offer", () => {
  const kem = generateXwing();
  const alice = generateHybridSign();
  const bob = generateHybridSign();
  const offer = mailboxOffer(alice, kem.publicKey);
  const shared = openMailboxOffer(offer.wire, alice.publicKey, kem.secretKey);
  assert.ok(equalBytes(shared, offer.shared));
  const key = sessionKey(shared);
  const boundary = SIZES.xwingCt - (12 + 16);
  for (const size of [0, 1, boundary - 1, boundary, boundary + 1, 100, 4096]) {
    const plaintext = new Uint8Array(size);
    const wire = mailboxPacket(alice, key, plaintext);
    assert.throws(() => openMailboxOffer(wire, alice.publicKey, kem.secretKey), /unexpected mailbox message type/);
    assert.ok(equalBytes(openMailboxPacket(alice.publicKey, key, wire), plaintext));
    assert.ok(wire.length > MAILBOX_HEADER_LEN);
  }
  assert.throws(() => openMailboxPacket(bob.publicKey, key, offer.wire), /unexpected mailbox message type/);
});
