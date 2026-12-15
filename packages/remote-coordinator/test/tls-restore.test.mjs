import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { request as httpsRequest } from "node:https";
import { request as httpRequest } from "node:http";
import { connect as netConnect } from "node:net";
import { mkdtempSync, writeFileSync, existsSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateKeyPairSync, sign as cryptoSign, randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { createIngressServer } from "../src/ingress-server.mjs";
import { buildLaunchPlan, createSupervisor } from "../src/supervisor.mjs";
import { createEncryptedBackup } from "../src/backup.mjs";

// --- Minimal pure-Node self-signed cert builder (test-only; no openssl on
// --- device, no key material committed). Client in tests uses
// --- rejectUnauthorized:false, so chain trust is irrelevant here.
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
function intBytes(buf) { return tlv(0x02, (buf[0] & 0x80 ? Buffer.concat([Buffer.from([0]), buf]) : buf)); }

function selfSignedPair() {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const spki = publicKey.export({ type: "spki", format: "der" });
  const now = new Date();
  const later = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  // SAN extension: dNSName localhost + iPAddress 127.0.0.1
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

function rawRequest(requestFn, port, path, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = requestFn({ host: "127.0.0.1", port, path, method: "GET", headers, rejectUnauthorized: false }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString("utf8") }));
    });
    req.on("error", reject);
    req.end();
  });
}

async function startStub() {
  const server = createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ upstream: true, path: req.url }));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { server, port: server.address().port };
}

test("TLS ingress: https terminates at ingress, auth still enforced, plain HTTP to TLS port fails", async () => {
  const up = await startStub();
  const { key, cert } = selfSignedPair();
  const ing = createIngressServer({ upstreamPort: up.port, authToken: "tls-token", tls: { key, cert }, rateLimit: { max: 50, windowMs: 60_000 } });
  const port = await ing.listen(0);
  try {
    const unauth = await rawRequest(httpsRequest, port, "/api/info");
    assert.equal(unauth.status, 401);

    const ok = await rawRequest(httpsRequest, port, "/api/info", { Authorization: "Bearer tls-token" });
    assert.equal(ok.status, 200);
    assert.equal(JSON.parse(ok.body).upstream, true);

    const health = await rawRequest(httpsRequest, port, "/healthz");
    assert.equal(health.status, 200);

    await assert.rejects(() => rawRequest(httpRequest, port, "/healthz"));
  } finally {
    await ing.close();
    up.server.close();
  }
});

test("supervisor restoreSnapshot: verified restore writes session DB; guards refuse unsafe cases", () => {
  const dir = mkdtempSync(join(tmpdir(), "coord-restore-"));
  try {
    // fake "session" DB with a marker row
    const srcPath = join(dir, "session.db");
    const db = new DatabaseSync(srcPath);
    db.exec("CREATE TABLE sessions (id TEXT PRIMARY KEY, title TEXT)");
    db.prepare("INSERT INTO sessions (id, title) VALUES (?,?)").run("s1", "hello");
    db.close();

    const key = randomBytes(32);
    const payload = join(dir, "session.enc.json");
    const manifest = createEncryptedBackup(srcPath, payload, key, {
      snapshotId: "sess-1", writerWorkerId: "w1", fencingEpoch: 3, now: 1700000400000,
    });

    const plan = buildLaunchPlan({ binaryPath: "/opt/opencode" });
    let runningChild = null;
    const sup = createSupervisor({
      plan,
      spawnImpl: () => { runningChild = { pid: 777, on() {}, kill() {} }; return runningChild; },
      preflightImpl: () => ({ ok: true, reported: "opencode 2.5.1" }),
    });

    // happy path while STOPPED
    const target = join(dir, "restored-session.db");
    const r = sup.restoreSnapshot({ payloadPath: payload, key, manifest, targetPath: target });
    assert.equal(r.sha256, manifest.sha256);
    assert.equal(existsSync(target), true);
    const db2 = new DatabaseSync(target, { readOnly: true });
    assert.equal(db2.prepare("SELECT title FROM sessions WHERE id='s1'").get().title, "hello");
    db2.close();
    assert.ok(sup.events.some((e) => e.event === "snapshot.restored"));

    // refuse overwrite without force
    assert.throws(() => sup.restoreSnapshot({ payloadPath: payload, key, manifest, targetPath: target }), /overwrite/);

    // tampered manifest hash refused
    assert.throws(
      () => sup.restoreSnapshot({ payloadPath: payload, key, manifest: { ...manifest, sha256: "0".repeat(64) }, targetPath: join(dir, "x.db") }),
      /integrity/,
    );

    // refuse while RUNNING (live-writer protection)
    sup.start();
    assert.equal(sup.state, "RUNNING");
    assert.throws(
      () => sup.restoreSnapshot({ payloadPath: payload, key, manifest, targetPath: join(dir, "y.db") }),
      /RUNNING/,
    );
    sup.stop();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
