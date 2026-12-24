# arbiter

[从登记公钥到批准一次请求](docs/approval-flow.md) · A walkthrough in Chinese

A static approval page. The caller sends a request in the URL fragment.
The page shows the request and sends the decision to ntfy. A successful
send only means ntfy accepted the reply. The caller checks the signature
and expiry and decides whether to act.

Run `node --test test.mjs` with Node 24 to try both buttons offline.
The tests use the page's script with a simulated browser, passkey and
network. They use real compression and hashing.

The walkthrough describes the design for signed approvals and rejections.
This page and the [original prototype in uraj](https://github.com/wenxin-wang/uraj/tree/main/exp/sudo-tiers-approval_20261116)
still use unsigned rejections.

## What the caller supplies

| Required field | Meaning |
| --- | --- |
| id | Fresh unpredictable request ID using letters A–Z, a–z, digits, underscores or hyphens |
| expires | Expiry in whole Unix seconds, checked on load, on click and after signing |
| reply | https://ntfy.sh/ followed by a topic using the same character set as the ID |
| credentials | Nonempty list of registered credential IDs in unpadded base64url, used only to select passkeys |

Use a single `#r=` parameter containing unpadded base64url of the raw
DEFLATE-compressed UTF-8 JSON (at most 64 KiB before compression).
The display still uses the original caller's fixed fields. Do not add
approval conditions the page does not show.

Supply at least one more field. Use a flat object with unique, nonblank,
single-line names. Values can be text, lists of text or decimal integers
from 0 through 9007199254740991 without fractions or exponents.

The existing `#register=` flow accepts the same ntfy reply address format.
