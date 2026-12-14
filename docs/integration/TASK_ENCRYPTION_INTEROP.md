# Task Encryption Interoperability

This document defines the sender-side format for creating encrypted GitHub task issues for the AûXQént bridge. The GitHub repository is public; never send plaintext objectives, acceptance criteria, source snippets, or credentials in the issue title or body.

## Required device public key

Obtain the current X25519 public key from either:
- the public GitHub issue created after the user explicitly types `PUBLISH KEY`; or
- the public key copied from the guided Termux `connect` output.

The matching private key remains inside the bridge's encrypted local task store. Do not request, publish, or transmit the private key.

## Python sender reference

The following uses the Python `cryptography` package. It produces the same envelope accepted by the Node bridge.

```python
import os, json, base64, secrets, time
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey, X25519PublicKey
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

SCHEMA = "auxqent.task.enc.v1"
ALGORITHM = "x25519-hkdf-sha256-aes-256-gcm"
INFO = b"auxqent-task-payload-v1"
REPOSITORY = "XuQ-Official-Organization/OpenCode"

# Load the public PEM copied from the bridge or read from its public-key issue.
recipient_public_pem = """-----BEGIN PUBLIC KEY-----
PASTE_PUBLIC_KEY_BODY_HERE
-----END PUBLIC KEY-----
"""
recipient_public = serialization.load_pem_public_key(recipient_public_pem.encode())
assert isinstance(recipient_public, X25519PublicKey)

now_ms = int(time.time() * 1000)
metadata = {
    "id": "task_" + secrets.token_hex(12),
    "issuedAt": now_ms,
    "expiresAt": now_ms + 10 * 60 * 1000,
    "nonce": "nonce_" + secrets.token_hex(16),
    "action": "task.plan",
    "repository": REPOSITORY,
}

payload = {
    "title": "Short non-sensitive task title",
    "objective": "Task objective goes here; this field is encrypted.",
    "acceptanceCriteria": ["Criterion one", "Criterion two"],
    "constraints": ["Do not execute production changes"],
}

ephemeral_private = X25519PrivateKey.generate()
ephemeral_public_pem = ephemeral_private.public_key().public_bytes(
    serialization.Encoding.PEM,
    serialization.PublicFormat.SubjectPublicKeyInfo,
).decode()

salt = os.urandom(16)
iv = os.urandom(12)
encryption_header = {
    "algorithm": ALGORITHM,
    "ephemeralPublicKey": ephemeral_public_pem,
    "salt": base64.b64encode(salt).decode(),
    "iv": base64.b64encode(iv).decode(),
}

aad_object = {
    "metadata": {"schema": SCHEMA, **metadata},
    "encryption": encryption_header,
}
aad = json.dumps(
    aad_object, sort_keys=True, separators=(",", ":"), ensure_ascii=False
).encode()

shared_secret = ephemeral_private.exchange(recipient_public)
key = HKDF(
    algorithm=hashes.SHA256(),
    length=32,
    salt=salt,
    info=INFO,
).derive(shared_secret)

plaintext = json.dumps(
    payload, separators=(",", ":"), ensure_ascii=False
).encode()
ciphertext_and_tag = AESGCM(key).encrypt(iv, plaintext, aad)
ciphertext = ciphertext_and_tag[:-16]
tag = ciphertext_and_tag[-16:]

issue_body = {
    "schema": SCHEMA,
    **metadata,
    "encryption": {
        **encryption_header,
        "tag": base64.b64encode(tag).decode(),
        "ciphertext": base64.b64encode(ciphertext).decode(),
    },
}

print(json.dumps(issue_body, ensure_ascii=False, separators=(",", ":")))
```

## Create the GitHub Issue

- Use the exact repository `XuQ-Official-Organization/OpenCode`.
- Use a generic title, for example `AûXQént Task task_<id>`. Do not put the objective in the title.
- Add the `auxqent-task` label.
- Paste only the JSON emitted by the Python reference into the issue body.
- Create the issue using the same GitHub account that was authorized during bridge Device Flow. The issue author ID must match the bridge's local allowlist.
- Do not add plaintext task context in comments. The bridge's acknowledgement comment contains only a task ID and receipt state.

## Cryptographic contract

- Key agreement: X25519, fresh ephemeral sender keypair for every task.
- KDF: HKDF-SHA256, 32-byte key, salt is 16 random bytes, info is `auxqent-task-payload-v1`.
- AEAD: AES-256-GCM, 12-byte IV, 16-byte authentication tag.
- AAD: canonical JSON with sorted keys and compact separators over the complete task metadata (including schema) and encryption algorithm, ephemeral public key, salt, and IV.
- Payload: JSON object, at most 32 KiB.
- Issue body: strict encrypted schema only; plaintext legacy task bodies are rejected.

A Python-generated interoperability vector is included in the automated tests. The live device key, public-key issue, task label, GitHub actor identity, and end-to-end round trip still require real-device verification.
