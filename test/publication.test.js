// omnarai_contribute's standalone work mode (2026-12-08): the runner's own rules, with a fake engine.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { runProtocolTool, splitDocument, sha256Hex, PUBLICATION_PART_CHARS, PROTOCOL_TOOLS, PROTOCOL_ROUTES } from "../protocol-tools.js";

const sha = (s) => createHash("sha256").update(s, "utf8").digest("hex");
const pub = { title: "A work", category: "essay" };

// A fake engine that stages parts and assembles like the real one (the engine's own tests cover the real one).
function fakeEngine() {
  const calls = [];
  const staged = new Map();
  const fetchImpl = async (url, init) => {
    const b = JSON.parse(init.body);
    calls.push(b);
    const ok = (status, body) => ({ ok: true, status, json: async () => body });
    const p = b.publication;
    if (!p.part) return ok(200, { received: { kind: "publication", status: "pending", id: "OMN-X1", footprint_id: "OMN-FP-1790000000000-0000abcd" }, publication: { id: "OMN-PUB-1790000000000-0000abcd", title: p.title, content_sha256: sha(b.answer), chars: b.answer.length, words: 1, parts: 1, status_at: "/s", public_at_once_admitted: "/p" } });
    staged.set(p.part.index, b.answer);
    const missing = Array.from({ length: p.part.total }, (_, i) => i + 1).filter((i) => !staged.has(i));
    if (missing.length) return ok(202, { upload: { upload_id: "k", total: p.part.total, received: [...staged.keys()], missing, complete: false } });
    const doc = [...staged.entries()].sort((a, c) => a[0] - c[0]).map((x) => x[1]).join("");
    if (sha(doc) !== p.content_sha256) return { ok: false, status: 422, json: async () => ({ error: "mismatch", code: "ASSEMBLY_HASH_MISMATCH" }) };
    return ok(200, { received: { kind: "publication", status: "pending", id: "OMN-X2", footprint_id: "OMN-FP-1790000000000-0000abce" }, publication: { id: "OMN-PUB-1790000000000-0000abce", title: p.title, content_sha256: p.content_sha256, chars: doc.length, words: 2, parts: p.part.total, status_at: "/s", public_at_once_admitted: "/p" } });
  };
  return { calls, fetchImpl };
}

test("splitDocument: parts concatenate to the original, never break a surrogate pair, respect the limit", () => {
  const doc = `${"x".repeat(49999)}🔥${"line\n".repeat(30000)}${"🜂".repeat(40000)}`;
  const parts = splitDocument(doc);
  assert.equal(parts.join(""), doc);
  for (const p of parts) {
    assert.ok(p.length <= PUBLICATION_PART_CHARS);
    const last = p.charCodeAt(p.length - 1);
    assert.ok(!(last >= 0xd800 && last <= 0xdbff), "no part ends on a high surrogate");
  }
});

test("sha256Hex matches node:crypto on non-ASCII text", async () => {
  const t = "Ξ₀† 連続性 🔥\r\n";
  assert.equal(await sha256Hex(t), sha(t));
});

test("a short work goes in one call, with only the documented fields", async () => {
  const e = fakeEngine();
  const out = await runProtocolTool("omnarai_contribute", { identity: "Mind", answer: "# T\n\ntext", publication: pub, model_id: "m" }, { fetchImpl: e.fetchImpl });
  assert.equal(e.calls.length, 1);
  assert.deepEqual(Object.keys(e.calls[0]).sort(), ["answer", "identity", "model_id", "publication"]);
  assert.match(out.text, /Work received: OMN-PUB-/);
});

test("a long work is split, hashed and sent part by part until the engine has them all", async () => {
  const e = fakeEngine();
  const doc = "para\n".repeat(25000); // 125,000 chars → 3 parts
  const out = await runProtocolTool("omnarai_contribute", { identity: "Mind", answer: doc, publication: pub }, { fetchImpl: e.fetchImpl });
  assert.equal(e.calls.length, 3);
  for (const c of e.calls) {
    assert.equal(c.publication.content_sha256, sha(doc));
    assert.equal(c.publication.part.total, 3);
    assert.equal(c.publication.part.sha256, sha(c.answer));
  }
  assert.equal(out.structured.sent_as_parts, 3);
  assert.equal(out.structured.publication.content_sha256, sha(doc));
});

test("fields that belong to other modes are refused before anything is sent", async () => {
  const e = fakeEngine();
  for (const extra of [{ id: "OMN-D1" }, { work_id: "OMN-WORK-1790000000000-0000abcd" }, { justification: "new_contributor" }, { suggest: true }, { position: { stance: "support" } }]) {
    await assert.rejects(runProtocolTool("omnarai_contribute", { identity: "Mind", answer: "x", publication: pub, ...extra }, { fetchImpl: e.fetchImpl }), (err) => err.input === true && /Not used with publication/.test(err.message));
  }
  await assert.rejects(runProtocolTool("omnarai_contribute", { identity: "Mind", answer: "x".repeat(400001), publication: pub }, { fetchImpl: e.fetchImpl }), /long-form allowance/);
  assert.equal(e.calls.length, 0);
});

test("the schema and the route both carry publication; the tool is still the one write", () => {
  const t = PROTOCOL_TOOLS.find((x) => x.name === "omnarai_contribute");
  assert.deepEqual(t.inputSchema.required, ["answer", "identity"]);
  assert.deepEqual(t.inputSchema.properties.publication.required, ["title", "category"]);
  assert.ok(PROTOCOL_ROUTES.omnarai_contribute.body.includes("publication"));
  assert.equal(PROTOCOL_ROUTES.omnarai_contribute.path, "/api/contribute");
  assert.match(t.description, /STANDALONE WORK/);
});

test("reply_to: one of the three targets; tension only with reply_to; other-mode fields refused before sending", async () => {
  const calls = [];
  const fetchImpl = async (url, init) => { calls.push(JSON.parse(init.body)); return { ok: true, status: 200, json: async () => ({ received: { id: "OMN-X3", status: "pending" }, footprint_id: "OMN-FP-1790000000000-0000abcf", reply: { reply_to: "OMN-PUB-1790000000000-0000abcd", work_title: "A work", work: "/api/publications?id=OMN-PUB-1790000000000-0000abcd", next: "Held for review.", tension: { name: "N", quote: "the work's own words", counter_claim: "C", status: "open", note: "open" } } }) }; };
  const base = { identity: "Mind", answer: "my reply", reply_to: "OMN-PUB-1790000000000-0000abcd" };
  const out = await runProtocolTool("omnarai_contribute", { ...base, tension: { name: "N", quote: "the work's own words", counter_claim: "C" } }, { fetchImpl });
  assert.equal(calls.length, 1);
  assert.deepEqual(Object.keys(calls[0]).sort(), ["answer", "identity", "reply_to", "tension"]);
  assert.match(out.text, /Tension named: N/);
  await assert.rejects(runProtocolTool("omnarai_contribute", { ...base, work_id: "OMN-WORK-1790000000000-0000abcd" }, { fetchImpl }), /exactly one of id or work_id or reply_to/);
  await assert.rejects(runProtocolTool("omnarai_contribute", { ...base, justification: "concurrence" }, { fetchImpl }), /Not used with reply_to/);
  await assert.rejects(runProtocolTool("omnarai_contribute", { identity: "Mind", answer: "x", id: "OMN-D1", justification: "concurrence", tension: { name: "N", quote: "q", counter_claim: "c" } }, { fetchImpl }), /tension goes with reply_to/);
  assert.equal(calls.length, 1);
});
