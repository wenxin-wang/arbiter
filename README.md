# arbiter

[从登记公钥到批准一次请求](docs/approval-flow.md) · A walkthrough in Chinese

A request travels in the URL fragment. The static page shows the request
and posts the reply to the ntfy topic it names. For approvals the page
uses a passkey to sign the SHA-256 digest of the exact request bytes.
The caller verifies the signature.

The walkthrough describes the design for signed approvals and rejections.
This page and the [original prototype in uraj](https://github.com/wenxin-wang/uraj/tree/main/exp/sudo-tiers-approval_20261116)
still use unsigned rejections.
