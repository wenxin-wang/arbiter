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
