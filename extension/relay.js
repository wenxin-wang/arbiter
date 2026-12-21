"use strict";

function exact(value, ...keys) {
  return Object.prototype.toString.call(value) === "[object Object]" &&
    Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function validReply(reply) {
  function fields(...names) {
    return exact(reply, "type", ...names) && names.every(name =>
      typeof reply[name] === "string" && /^[A-Za-z0-9_-]+$/.test(reply[name]));
  }
  switch (reply?.type) {
    case "register":
      return fields("credentialId", "publicKey");
    case "approve":
      return fields("id", "credentialId", "authenticatorData", "clientDataJSON", "signature");
    case "reject":
      return fields("id");
    default:
      return false;
  }
}

// Only the bundled top-level content script can submit a reply.
browser.runtime.onMessage.addListener(async (message, sender) => {
  if (sender?.id !== browser.runtime.id || sender.frameId !== 0 ||
      typeof sender.url !== "string" || sender.url.split("#")[0] !== "https://arbiter.wenxinwang.me/") {
    return "来源不符";
  }
  const check = exact(message, "check") && message.check === true;
  const {url, reply} = message ?? {};
  let body, topic;
  if (!check) {
    topic = typeof url === "string" && /^https:\/\/ntfy\.sh\/(arbiter-reply-[0-9a-f]{24})$/.exec(url)?.[1];
    if (!exact(message, "url", "reply") || !topic || !validReply(reply)) return "回传格式不符";
    body = JSON.stringify(reply);
    if (new TextEncoder().encode(body).length > 4096) return "回执超过 4096 字节";
  }
  try {
    if (!await browser.permissions.contains({origins: ["https://ntfy.sh/*"]})) {
      return "请给扩展授予 ntfy.sh 访问权限";
    }
  } catch {
    return "无法检查 ntfy.sh 访问权限";
  }
  if (check) return "ok";

  try {
    const response = await fetch(url, {
      method: "POST", body, credentials: "omit", redirect: "error",
      cache: "no-store", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(15000)
    });
    if (!response.ok) return "ntfy.sh 返回 HTTP " + response.status;
    const receipt = await response.json();
    if (typeof receipt?.id !== "string" || !receipt.id ||
        receipt.topic !== topic || receipt.message !== body) return "回执内容不符";
    return "ok";
  } catch (e) {
    if (e?.name === "TimeoutError") return "ntfy.sh 请求超时";
    if (e?.name === "SyntaxError") return "ntfy.sh 回执格式无效";
    return "ntfy.sh 请求失败";
  }
});
