# arbiter

[从登记公钥到批准一次请求](docs/approval-flow.md) · A walkthrough in Chinese

The static page displays the request and uses a passkey to sign both decisions.
The [Arbiter Firefox extension](extension/) delivers replies because
[ntfy.sh rejects direct publishing from other sites](https://docs.ntfy.sh/publish/#publishing-from-a-website).
The caller must verify the signature and check expiry before acting.

On the phone, subscribe to the caller's notification topic in the ntfy app.
Open links in Firefox with Arbiter 0.3.1 installed and access granted to
`arbiter.wenxinwang.me` and `ntfy.sh`. Upgrade from 0.2.0, which takes over
the page, or 0.3.0, which cannot relay a signed rejection. The computer
needs no extension. Update the caller first. An old caller may accept
unsigned rejections even when the phone signs them.

Run `node --test test.mjs relay.test.mjs` with Node 24 for offline tests
with a simulated browser, passkey and network. To package for signing,
zip the contents of `extension/` with `manifest.json` at the archive root.

## Follow one request through [index.html](index.html)

Change the target or add a condition. The page shows every extra field
as plain text. The example request and both replies use fictitious data.

```json
{
  "id": "demo",
  "expires": 2000000000,
  "reply": "https://ntfy.sh/arbiter-reply-0123456789abcdef01234567",
  "credentials": ["AQI"],
  "目标": "测试机乙",
  "用途": "读取日志"
}
```

1. `approve()` unpacks the original bytes. `readRequest()` separates the
   four required fields below from the conditions to show.
2. `showRequest()` displays the conditions, ID, expiry, reply address and
   a short digest. Only the credential list stays hidden.
3. Both buttons call `sign()` with user verification required. The WebAuthn
   challenge depends on the decision. The extension POSTs one of these replies.

```json
{"type":"approve","id":"demo","credentialId":"AQI","authenticatorData":"-w","clientDataJSON":"_w","signature":"AwQ"}
```

```json
{"type":"reject","id":"demo","credentialId":"AQI","authenticatorData":"-w","clientDataJSON":"AA","signature":"BQY"}
```

## What the caller supplies

| Required field | Meaning |
| --- | --- |
| id | Fresh unpredictable request ID using letters A–Z, a–z, digits, underscores or hyphens |
| expires | Expiry in whole Unix seconds, checked on load, on click and after signing |
| reply | `https://ntfy.sh/arbiter-reply-` followed by 12 fresh random bytes encoded as 24 lowercase hex digits |
| credentials | Nonempty list of registered credential IDs in unpadded base64url, used only to select passkeys |

Use a single `#r=` parameter containing unpadded base64url of the raw
DEFLATE-compressed UTF-8 JSON (at most 64 KiB before compression).
Keep secrets out of the link. Anyone with the link can read the request.

Supply at least one more field. Use a flat object with unique, nonblank,
single-line names. Values can be text, lists of text or decimal integers
from 0 through 9007199254740991 without fractions or exponents.

For registration, put a fresh reply address of the same form after
`#register=`. The reply contains `type` (`register`), `credentialId` and
`publicKey` (base64url of the DER SubjectPublicKeyInfo). Compare the first
16 characters of the base64url SHA-256 digest of those DER bytes on the
phone and computer before saving the key.

Listen on the temporary reply topic for this operation only. Keep each
reply within 4096 UTF-8 bytes including the JSON envelope. A successful
send means ntfy accepted the message. A retry may deliver it twice.

## What the caller must check

The browser lays out text normally. Different strings can look alike.
Use unambiguous names and values for permissions, identities and deadlines.
Treat free-form explanations as unverified. Do not use this page to review
scripts where exact whitespace or character order matters.

Verify the source, save the exact request bytes and authorize only the
terms shown. Protect the page and key registration. Check the
[WebAuthn assertion](https://www.w3.org/TR/webauthn-3/#sctn-verifying-assertion)
against the saved request, registered key, expected origin and RP ID.
Require user presence and verification for both decisions. Recompute the
challenge using the original UTF-8 JSON bytes, including any whitespace.

| Reply type | WebAuthn challenge (32 bytes) |
| --- | --- |
| `approve` | SHA-256 of the original bytes |
| `reject` | SHA-256 of ASCII `arbiter:reject`, one zero byte (0x00) and the original bytes, concatenated in that order |

Ignore unknown types, unmatched IDs and missing or invalid signatures.
Keep waiting until the first valid decision or expiry. A valid rejection
ends the wait. Only an unexpired, verified approval can authorize action,
and it can do so only once.
