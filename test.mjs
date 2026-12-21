import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { deflateRawSync } from "node:zlib";

const html = readFileSync(new URL("index.html", import.meta.url), "utf8");
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const bridge = readFileSync(new URL("extension/bridge.js", import.meta.url), "utf8");
const background = readFileSync(new URL("extension/relay.js", import.meta.url), "utf8");
const origin = "https://arbiter.wenxinwang.me/";
const demo = {
  id: "demo", expires: Math.floor(Date.now() / 1000) + 3600,
  credentials: ["AQI"], reply: "https://ntfy.sh/arbiter-reply-0123456789abcdef01234567",
  目标: "测试机甲",
};

function pack(input) {
  const json = typeof input === "string" ? input : JSON.stringify(input);
  return deflateRawSync(json).toString("base64url");
}

class Element {
  children = [];
  constructor(tag) { this.tag = tag; }
  append(...items) { this.children.push(...items); }
  replaceChildren(...items) { this.children = items; }
  set textContent(text) { this.replaceChildren(text); }
  get textContent() { return this.children.map(c => c.textContent ?? c).join(""); }
  get nodes() { return [this, ...this.children.flatMap(c => c.nodes ?? [])]; }
}

async function openPage(packed = pack(demo), {
  cancel, failPost, now = Date.now, onSign, register, missing, denied,
  base = origin, framed = false,
} = {}) {
  const app = new Element("div");
  const signs = [], posts = [], creates = [];
  async function create({ publicKey }) {
    creates.push(publicKey);
    return { rawId: Uint8Array.of(1, 2).buffer,
             response: { getPublicKey: () => Uint8Array.of(3, 4).buffer } };
  }
  async function get({ publicKey }) {
    signs.push(publicKey);
    onSign?.();
    if (cancel) throw new DOMException("Cancelled", "NotAllowedError");
    return {
      rawId: Uint8Array.of(1, 2).buffer,
      response: {
        authenticatorData: Uint8Array.of(251).buffer,
        clientDataJSON: Uint8Array.of(255).buffer,
        signature: Uint8Array.of(3, 4).buffer,
      },
    };
  }
  const document = Object.assign(new EventTarget(), {
    getElementById: () => app, createElement: tag => new Element(tag),
  });
  const window = new EventTarget();
  window.top = framed ? {} : window;
  const location = new URL(base + (register ? "#register=" : "#r=") + packed);
  const dom = { document, window, location, CustomEvent };
  let receive;
  const sender = { id: "test", frameId: 0, url: location.href };
  const runtime = {
    id: sender.id, onMessage: { addListener(fn) { receive = fn; } },
    sendMessage: message => receive(message, sender),
  };
  runInNewContext(background, {
    browser: { runtime, permissions: { contains: async () => !denied } },
    TextEncoder, AbortSignal,
    async fetch(url, { method, body }) {
      posts.push({ url, method, body: JSON.parse(body) });
      if (failPost && posts.length === 1) return new Response(null, { status: 503 });
      return Response.json({ id: "sent", topic: new URL(url).pathname.slice(1), message: body });
    },
  });
  if (!missing) runInNewContext(bridge, { ...dom, browser: { runtime } });

  // Page and content script share the DOM but not globals or network access.
  await runInNewContext(script, {
    ...dom, Date: class extends Date { static now() { return now(); } },
    atob, btoa, Blob, crypto, DecompressionStream, TextDecoder, TextEncoder, URLSearchParams,
    setTimeout: setImmediate, clearTimeout: clearImmediate,
    navigator: { credentials: { create, get } },
  });
  const buttons = () => app.nodes.filter(e => e.tag === "button" && !e.disabled && !e.hidden);
  return {
    app, signs, creates, posts, buttons,
    click: name => buttons().find(b => b.textContent === name).onclick(),
    hasStatus: cls => app.nodes.some(e => e.className?.split(/\s+/).includes(cls)),
  };
}

test("shows the target from the request", async () => {
  const page = await openPage();
  assert.match(page.app.textContent, /目标/);
  assert.match(page.app.textContent, /测试机甲/);
  assert.match(page.app.textContent, /未经核实/);
  assert.ok(page.app.textContent.includes(demo.reply));
});

test("shows a changed target, long multiline text, markup, lists and integers literally", async () => {
  const details = {
    目标: "测试机乙", 用途: "读取日志: " + "x".repeat(4096) + "\n<b>literal</b>",
    步骤: ["inspect", "repair"], 次数: 0, 编号: Number.MAX_SAFE_INTEGER,
  };
  const page = await openPage(pack({ ...demo, ...details }));
  const text = page.app.textContent;
  assert.doesNotMatch(text, /测试机甲/);
  for (const [key, value] of Object.entries(details)) {
    assert.ok(text.includes(key), "missing label " + key);
    for (const item of [value].flat())
      assert.ok(text.includes(item), "missing value for " + key);
  }
  assert.equal(page.buttons().length, 2);
});

test("keeps ordinary formatting and separates list items", async () => {
  const note = "a\t😀\u00a0b\n\n第二行";
  const page = await openPage(pack({ ...demo, note, argv: ["A", "א", "ב", "B"] }));
  assert.ok(page.app.textContent.includes(note));
  const items = page.app.nodes.filter(e => e.tag === "li");
  assert.deepEqual(items.map(e => e.textContent), ['"A"', '"א"', '"ב"', '"B"']);
  assert.equal(page.buttons().length, 2);
});

test("approval signs the exact JSON bytes and posts the assertion", async () => {
  const raw = JSON.stringify({ ...demo, credentials: ["AQI", "-_8"] }, null, 2) + "\n";
  const page = await openPage(pack(raw));
  assert.equal(page.signs.length, 0);
  await page.click("批准");
  assert.equal(page.signs.length, 1);
  const [key] = page.signs;
  assert.deepEqual(Buffer.from(key.challenge), createHash("sha256").update(raw).digest());
  assert.equal(key.rpId, "arbiter.wenxinwang.me");
  assert.equal(key.userVerification, "required");
  assert.deepEqual(Array.from(key.allowCredentials, c => [c.type, ...new Uint8Array(c.id)]),
                   [["public-key", 1, 2], ["public-key", 251, 255]]);
  assert.deepEqual(page.posts, [{ url: demo.reply, method: "POST", body: {
    type: "approve", id: "demo", credentialId: "AQI",
    authenticatorData: "-w", clientDataJSON: "_w", signature: "AwQ",
  } }]);
  assert.match(page.app.textContent, /回复已发出/);
});

test("rejection posts only the decision and id without signing", async () => {
  const page = await openPage();
  await page.click("拒绝");
  assert.equal(page.signs.length, 0);
  assert.deepEqual(page.posts, [{
    url: demo.reply, method: "POST", body: { type: "reject", id: "demo" },
  }]);
  assert.match(page.app.textContent, /回复已发出/);
});

// With a lossy decoder this would be accepted as a string containing U+FFFD.
const invalidText = Buffer.concat([Buffer.from('{"extra":"'), Buffer.from([255]),
                                   Buffer.from('",' + JSON.stringify(demo).slice(1))]);
const duplicate = '{"\\u0069d":"other",' + JSON.stringify(demo).slice(1);
for (const [reason, packed] of [
  ["corrupt deflate", "_w"],
  ["broken JSON", pack("{")],
  ["invalid UTF-8", deflateRawSync(invalidText).toString("base64url")],
  ["large request", pack({ ...demo, text: "x".repeat(65536) })],
  ["empty name", pack({ ...demo, "": "x" })],
  ["missing content", pack({id: demo.id, expires: demo.expires, credentials: demo.credentials, reply: demo.reply})],
  ["multiple requests", pack(demo) + "&r=" + pack(demo)],
  ["empty credential list", pack({ ...demo, credentials: [] })],
  ["malformed credential", pack({ ...demo, credentials: ["!"] })],
  ["unexpected destination", pack({ ...demo, reply: "https://example.org/example" })],
  ["rounded decimal", pack('{"n":1.0000000000000001,' + JSON.stringify(demo).slice(1))],
  ["duplicate key after unescaping", pack(duplicate)],
  ["expired request", pack({ ...demo, expires: 1 })],
  ...["id", "expires", "credentials", "reply"].map(key =>
    ["missing " + key, pack({ ...demo, [key]: undefined })]),
  ["numeric id", pack({ ...demo, id: 1 })],
  ["string expiry", pack({ ...demo, expires: String(demo.expires) })],
  ["non-string credential", pack({ ...demo, credentials: [1] })],
  ["non-string reply", pack({ ...demo, reply: [demo.reply] })],
  ...[{}, null, true, -1, 1.5, 2 ** 53, ["a", 1]].map(value =>
    ["invalid detail " + JSON.stringify(value), pack({ ...demo, extra: value })]),
]) {
  test("blocks " + reason, async () => {
    const page = await openPage(packed);
    assert.ok(page.hasStatus("bad"));
    assert.equal(page.buttons().length, 0);
    assert.equal(page.signs.length, 0);
    assert.equal(page.posts.length, 0);
  });
}

test("also checks the destination before registration", async () => {
  const page = await openPage("https://example.org/topic", { register: true });
  assert.ok(page.hasStatus("bad"));
  assert.equal(page.buttons().length, 0);
});

for (const when of ["before clicking", "while signing"]) {
  test("stops if the request expires " + when, async () => {
    const deadline = demo.expires * 1000;
    let clock = deadline - 1;
    const page = await openPage(pack(demo), {
      now: () => clock, onSign: () => { clock = deadline; },
    });
    if (when === "before clicking") clock = deadline;
    await page.click("批准");
    assert.equal(page.signs.length, when === "before clicking" ? 0 : 1);
    assert.equal(page.posts.length, 0);
    assert.ok(page.hasStatus("bad"));
  });
}

test("cancelling a signature leaves the choice open", async () => {
  const page = await openPage(undefined, { cancel: true });
  await page.click("批准");
  assert.equal(page.signs.length, 1);
  assert.equal(page.posts.length, 0);
  assert.ok(page.hasStatus("bad"));
  assert.equal(page.buttons().length, 2);
});

for (const [reason, options] of [
  ["missing extension", { missing: true }],
  ["missing permission", { denied: true }],
  ["iframe", { framed: true }],
  ["subpath", { base: origin + "other" }],
  ["other origin", { base: "https://example.test/" }],
]) {
  test("blocks both flows before using a passkey: " + reason, async () => {
    for (const register of [false, true]) {
      const page = await openPage(register ? demo.reply : pack(demo), { register, ...options });
      assert.ok(page.app.textContent.includes(demo.reply));
      assert.match(page.app.textContent, options.denied ? /ntfy\.sh/ : /Firefox/);
      assert.equal(page.buttons().length, 0);
      assert.equal(page.posts.length, 0);
    }
  });
}

test("neither flow accepts a notification topic", async () => {
  const reply = demo.reply.replace("reply-", "");
  for (const register of [false, true]) {
    const page = await openPage(register ? reply : pack({ ...demo, reply }), { register });
    assert.match(page.app.textContent, /回复地址无效/);
    assert.equal(page.buttons().length, 0);
  }
});

for (const button of ["批准", "拒绝", "创建 passkey"]) {
  test("retries the same reply after a failed send: " + button, async () => {
    const register = button === "创建 passkey";
    const page = await openPage(register ? demo.reply : pack(demo), { register, failPost: true });
    await page.click(button);
    assert.match(page.app.textContent, /503/);
    assert.ok(!page.hasStatus("ok"));
    assert.equal(page.buttons().length, 1);
    if (register) {
      assert.deepEqual(page.posts[0], { url: demo.reply, method: "POST", body: {
        type: "register", credentialId: "AQI", publicKey: "AwQ",
      } });
      const fp = createHash("sha256").update(Buffer.from([3, 4])).digest("base64url").slice(0, 16);
      assert.ok(page.app.textContent.includes(fp));
    }
    await page.click("重发同一份回复");
    assert.ok(page.hasStatus("ok"));
    assert.equal(page.buttons().length, 0);
    assert.equal(page.posts.length, 2);
    assert.deepEqual(page.posts[0], page.posts[1]);
    assert.equal(page.signs.length, button === "批准" ? 1 : 0);
    assert.equal(page.creates.length, register ? 1 : 0);
  });
}

test("does not resend expired approvals", async () => {
  let clock = demo.expires * 1000 - 1;
  const page = await openPage(undefined, { failPost: true, now: () => clock });
  await page.click("批准");
  clock++;
  await page.click("重发同一份回复");
  assert.equal(page.posts.length, 1);
  assert.match(page.app.textContent, /已过期/);
});

test("an oversized reply has not been sent and cannot be retried", async () => {
  const page = await openPage(pack({ ...demo, id: "x".repeat(4000) }));
  await page.click("批准");
  assert.match(page.app.textContent, /超过 4096 字节，未发送/);
  assert.equal(page.posts.length, 0);
  assert.equal(page.buttons().length, 0);
});
