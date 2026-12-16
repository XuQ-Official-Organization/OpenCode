// Test-only self-signed certificate minting (pure Node DER). No openssl on
// device and no key material is committed; clients use rejectUnauthorized.

import { generateKeyPairSync, sign as cryptoSign, randomBytes } from "node:crypto";

function derLen(n) {
  if (n < 128) return Buffer.from([n]);
  const bytes = [];
  let v = n;
  while (v > 0) { bytes.unshift(v & 0xff); v >>= 8; }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}
const tlv = (tag, content) => Buffer.concat([Buffer.from([tag]), derLen(content.length), content]);
const seq = (...parts) => tlv(0x30, Buffer.concat(parts));
const set = (...parts) => tlv(0x31, Buffer.concat(parts));
const OID_SHA256_RSA = Buffer.from([0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x0b]);
const NULL = Buffer.from([0x05, 0x00]);
const algId = () => seq(OID_SHA256_RSA, NULL);
const nameCN = () => seq(set(seq(Buffer.from([0x06, 0x03, 0x55, 0x04, 0x03]), tlv(0x0c, Buffer.from("localhost", "utf8")))));
function utcTime(d) {
  const p = (n) => String(n).padStart(2, "0");
  const s = `${p(d.getUTCFullYear() % 100)}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`;
  return tlv(0x17, Buffer.from(s, "ascii"));
}
const intBytes = (buf) => {
  // DER INTEGERs must use the shortest positive encoding. Random serials can
  // start with 0x00; retaining an unnecessary leading zero is rejected by
  // OpenSSL as illegal padding on some generated certificates.
  let value = Buffer.from(buf);
  while (value.length > 1 && value[0] === 0x00 && (value[1] & 0x80) === 0) {
    value = value.subarray(1);
  }
  if (value[0] & 0x80) value = Buffer.concat([Buffer.from([0]), value]);
  return tlv(0x02, value);
};

export function selfSignedPair() {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const spki = publicKey.export({ type: "spki", format: "der" });
  const now = new Date();
  const later = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const sanValue = seq(tlv(0x82, Buffer.from("localhost", "ascii")), tlv(0x87, Buffer.from([127, 0, 0, 1])));
  const sanExt = seq(Buffer.from([0x06, 0x03, 0x55, 0x1d, 0x11]), tlv(0x04, sanValue));
  const bcExt = seq(Buffer.from([0x06, 0x03, 0x55, 0x1d, 0x13]), tlv(0x04, seq(tlv(0x01, Buffer.from([0xff])))));
  const extensions = tlv(0xa3, seq(sanExt, bcExt));
  const tbs = seq(
    tlv(0xa0, intBytes(Buffer.from([2]))),
    intBytes(randomBytes(8)),
    algId(),
    nameCN(),
    seq(utcTime(now), utcTime(later)),
    nameCN(),
    spki,
    extensions,
  );
  const signature = cryptoSign("sha256", tbs, privateKey);
  const certDer = seq(tbs, algId(), tlv(0x03, Buffer.concat([Buffer.from([0]), signature])));
  const certPem = `-----BEGIN CERTIFICATE-----\n${certDer.toString("base64").replace(/.{64}/g, "$&\n").trimEnd()}\n-----END CERTIFICATE-----\n`;
  const keyPem = privateKey.export({ type: "pkcs8", format: "pem" });
  return { key: keyPem, cert: certPem };
}
