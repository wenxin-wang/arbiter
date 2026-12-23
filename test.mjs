import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { deflateRawSync } from "node:zlib";

const html = readFileSync(new URL("index.html", import.meta.url), "utf8");
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const demo = {
  id: "demo", expires: Math.floor(Date.now() / 1000) + 3600,
  credentials: ["AQI"], reply: "https://ntfy.sh/example", host: "demo", user: "alice", cwd: "/", argv: ["ls"],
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

async function openPage(packed = pack(demo), { cancel, failPost, now = Date.now, onSign } = {}) {
  const app = new Element("div");
  const signs = [], posts = [];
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
  async function fetch(url, { method, body }) {
    posts.push({ url, method, body: JSON.parse(body) });
    return new Response(null, { status: failPost ? 503 : 200 });
  }

  // The script's last expression is the promise returned by main().catch(...).
  await runInNewContext(script, {
    Date: class extends Date { static now() { return now(); } },
    atob, btoa, Blob, crypto, DecompressionStream, Response, TextDecoder, URLSearchParams,
    location: { hostname: "example.test", hash: "#r=" + packed },
    document: { getElementById: () => app, createElement: tag => new Element(tag) },
    navigator: { credentials: { get } }, fetch,
  });
  const buttons = () => app.nodes.filter(e => e.tag === "button" && !e.disabled);
  return {
    app, signs, posts, buttons,
    click: name => buttons().find(b => b.textContent === name).onclick(),
    hasStatus: cls => app.nodes.some(e => e.className?.split(/\s+/).includes(cls)),
  };
}

test("approval signs the exact JSON bytes and posts the assertion", async () => {
  const raw = JSON.stringify({ ...demo, credentials: ["AQI", "-_8"] }, null, 2) + "\n";
  const page = await openPage(pack(raw));
  assert.equal(page.signs.length, 0);
  await page.click("批准");
  assert.equal(page.signs.length, 1);
  const [key] = page.signs;
  assert.deepEqual(Buffer.from(key.challenge), createHash("sha256").update(raw).digest());
  assert.equal(key.rpId, "example.test");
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

for (const [reason, button, options] of [
  ["cancelled signature", "批准", { cancel: true }],
  ["failed approval POST", "批准", { failPost: true }],
  ["failed rejection POST", "拒绝", { failPost: true }],
]) {
  test("allows retry after " + reason, async () => {
    const page = await openPage(undefined, options);
    await page.click(button);
    assert.equal(page.signs.length, button === "批准" ? 1 : 0);
    assert.equal(page.posts.length, options.cancel ? 0 : 1);
    assert.ok(page.hasStatus("bad"));
    assert.ok(!page.hasStatus("ok"));
    assert.equal(page.buttons().length, 2);
  });
}
