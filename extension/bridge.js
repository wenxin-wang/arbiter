// Use string detail across Firefox's page/content-script boundary.
// Any script on the page can ask. The background checks each message.
document.addEventListener("arbiter:relay", async event => {
  if (window !== window.top || location.href.split("#")[0] !== "https://arbiter.wenxinwang.me/" ||
      typeof event.detail !== "string") return;
  let request;
  try {
    request = JSON.parse(event.detail);
  } catch {
    return;
  }
  if (typeof request?.id !== "string") return;
  let result;
  try {
    result = await browser.runtime.sendMessage(request.message);
  } catch {
    result = "无法联系 Arbiter 扩展后台。";
  }
  document.dispatchEvent(new CustomEvent("arbiter:result:" + request.id, {detail: result}));
});
