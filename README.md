# arbiter

[从登记公钥到批准一次请求](docs/approval-flow.md) · A walkthrough in Chinese

A static approval page. The caller sends a request in the URL fragment.
The page shows the request and sends the decision to ntfy. A successful
send only means ntfy accepted the reply. The caller checks the signature
and expiry and decides whether to act.

Run `node --test test.mjs` with Node 24 to try both buttons offline.
The tests use the page's script with a simulated browser, passkey and
network. They use real compression and hashing.

## Follow one request through [index.html](index.html)

Change the target or add a condition. The page shows every extra field
as plain text. The example request and both replies use fictitious data.

```json
{
  "id": "demo",
  "expires": 2000000000,
  "reply": "https://ntfy.sh/example",
  "credentials": ["AQI"],
  "目标": "测试机乙",
  "用途": "读取日志"
}
```

1. `approve()` unpacks the original bytes. `readRequest()` separates the
   four required fields below from the conditions to show.
2. `showRequest()` displays the conditions, ID, expiry, reply address and
   a short digest. Only the credential list stays hidden.
3. Approve calls `sign()` with SHA-256 of the original bytes as the WebAuthn
   challenge. Even an extra space in the JSON changes it. Reject skips
   the passkey. The page POSTs one of these replies.

```json
{"type":"approve","id":"demo","credentialId":"AQI","authenticatorData":"-w","clientDataJSON":"_w","signature":"AwQ"}
```

```json
{"type":"reject","id":"demo"}
```

## What the caller supplies

| Required field | Meaning |
| --- | --- |
| id | Fresh unpredictable request ID using letters A–Z, a–z, digits, underscores or hyphens |
| expires | Expiry in whole Unix seconds, checked on load, on click and after signing |
| reply | https://ntfy.sh/ followed by a topic using the same character set as the ID |
| credentials | Nonempty list of registered credential IDs in unpadded base64url, used only to select passkeys |

Use a single `#r=` parameter containing unpadded base64url of the raw
DEFLATE-compressed UTF-8 JSON (at most 64 KiB before compression).
Keep secrets out of the link. Anyone with the link can read the request.

Supply at least one more field. Use a flat object with unique, nonblank,
single-line names. Values can be text, lists of text or decimal integers
from 0 through 9007199254740991 without fractions or exponents.

For registration, put the ntfy reply address after `#register=`. Compare the
public key fingerprints on the phone and computer before saving the key.

## What the caller must check

The browser lays out text normally. Different strings can look alike.
Use unambiguous names and values for permissions, identities and deadlines.
Treat free-form explanations as unverified. Do not use this page to review
scripts where exact whitespace or character order matters.

Verify the source, save the exact request bytes and authorize only the
terms shown. Protect the page and key registration. Check the
[WebAuthn assertion](https://www.w3.org/TR/webauthn-3/#sctn-verifying-assertion)
against the saved request, registered key, expected origin and RP ID.
Require user verification and accept an unexpired approval only once.
Rejections are unsigned.
