import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const script = readFileSync(new URL("extension/relay.js", import.meta.url), "utf8");
const page = "https://arbiter.wenxinwang.me/";
const sender = {id: "test", frameId: 0, url: page + "#demo"};
const topic = "arbiter-reply-" + "0abcdef1".repeat(3);
const url = "https://ntfy.sh/" + topic;
const replies = [
  {type: "register", credentialId: "AQI", publicKey: "AwQ"},
  {type: "approve", id: "test_1-A", credentialId: "AQI", authenticatorData: "-w",
   clientDataJSON: "_w", signature: "AwQ"},
  {type: "reject", id: "demo", credentialId: "AQI", authenticatorData: "-w",
   clientDataJSON: "AA", signature: "BAY"},
];
const message = {url, reply: replies[2]};

function relay({permission = () => true, respond = receipt => Response.json(receipt)} = {}) {
  let listener;
  const checks = [], posts = [];
  const browser = {
    runtime: {id: sender.id, onMessage: {addListener(fn) { listener = fn; }}},
    permissions: {async contains(options) {
      checks.push(structuredClone(options));
      return permission();
    }},
  };
  runInNewContext(script, {
    browser, TextEncoder, AbortSignal: {timeout: ms => ms},
    async fetch(target, options) {
      posts.push(structuredClone({target, ...options}));
      return respond({id: "sent", topic, message: options.body});
    },
  });
  return {checks, posts, send: (data, from = sender) => listener(data, from)};
}

test("only the extension's top frame at the exact approval page can check or send", async () => {
  const {send, checks, posts} = relay();
  for (const change of [{id: "other"}, {frameId: 1}, {frameId: undefined}, {url: null},
                        {url: [page]}, {url: page + "path"}, {url: page + "?query"},
                        {url: "https://arbiter.wenxinwang.me.example/"}]) {
    for (const data of [message, {check: true}])
      assert.equal(await send(data, {...sender, ...change}), "来源不符");
  }
  assert.equal(checks.length, 0);
  assert.equal(await send({check: true}, {...sender, url: page}), "ok");
  assert.deepEqual(checks, [{origins: ["https://ntfy.sh/*"]}]);
  assert.equal(posts.length, 0);
});

test("missing permission and permission errors stop both operations", async () => {
  for (const [permission, error] of [
    [() => false, "请给扩展授予 ntfy.sh 访问权限"],
    [() => { throw new Error("offline"); }, "无法检查 ntfy.sh 访问权限"],
  ]) {
    const {send, posts} = relay({permission});
    assert.equal(await send({check: true}), error);
    assert.equal(await send(message), error);
    assert.equal(posts.length, 0);
  }
});

test("send exactly the three page reply shapes with restricted POST options", async () => {
  const {send, posts, checks} = relay();
  for (const reply of replies) {
    assert.equal(await send({url, reply}), "ok");
    assert.deepEqual(checks.pop(), {origins: ["https://ntfy.sh/*"]});
    assert.deepEqual(posts.pop(), {
      target: url, method: "POST", body: JSON.stringify(reply), credentials: "omit",
      redirect: "error", cache: "no-store", referrerPolicy: "no-referrer", signal: 15000,
    });
  }
});

test("reject malformed messages, destinations and reply fields before checking permissions", async () => {
  const {send, checks, posts} = relay();
  const invalid = [{url, reply: {type: "reject", id: "demo"}}, null, [], {},
                   {check: 1}, {...message, check: true}, {...message, extra: 1},
                   Object.assign([], message), {topic, reply: message.reply}];
  for (const bad of [[url], topic, url.toUpperCase(), url.slice(0, -1), url + "0", url + "/",
                     url + "?q", url + "#f", url.replace("https:", "http:"), url.replace("sh/", "sh.example/"),
                     url.replace("reply", "other"), url.replace("abc", "ABC")])
    invalid.push({url: bad, reply: message.reply});
  for (const reply of [null, [], {type: "other", id: "demo"}, Object.assign([], message.reply)])
    invalid.push({url, reply});
  for (const reply of replies) {
    invalid.push({url, reply: {...reply, extra: "A"}});
    for (const key of Object.keys(reply)) {
      const {[key]: _, ...rest} = reply;
      invalid.push({url, reply: rest});
      for (const bad of ["", "a=", "a+", "a/", "a\n", 1, null, [reply[key]]])
        invalid.push({url, reply: {...reply, [key]: bad}});
    }
  }
  for (const data of invalid) assert.equal(await send(data), "回传格式不符");
  assert.equal(checks.length, 0);
  assert.equal(posts.length, 0);
});

test("4096 bytes includes the JSON envelope", async () => {
  const {send, posts} = relay();
  const reply = {...message.reply, id: ""};
  reply.id = "a".repeat(4096 - Buffer.byteLength(JSON.stringify(reply)));
  assert.equal(await send({url, reply}), "ok");
  reply.id += "a";
  assert.equal(await send({url, reply}), "回执超过 4096 字节");
  assert.equal(posts.length, 1);
});

test("network, timeout, HTTP and receipt failures return short errors", async () => {
  for (const [respond, error] of [
    [() => { throw new TypeError("offline"); }, "ntfy.sh 请求失败"],
    [() => { throw new DOMException("timeout", "TimeoutError"); }, "ntfy.sh 请求超时"],
    [() => new Response(null, {status: 503}), "ntfy.sh 返回 HTTP 503"],
    [() => new Response("invalid"), "ntfy.sh 回执格式无效"],
    [() => Response.json(null), "回执内容不符"],
  ]) assert.equal(await relay({respond}).send(message), error);
  for (const change of [{id: ""}, {id: true}, {topic: "other"}, {message: "different"}]) {
    const {send} = relay({respond: receipt => Response.json({...receipt, ...change})});
    assert.equal(await send(message), "回执内容不符");
  }
});
