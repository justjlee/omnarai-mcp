/**
 * omnarai_open_work formats (2026-12-04): every format the engine route supports (brief, packet, prompt, relay with an
 * id; relay-figures without), read by content type, each with a formatter, and the combinations that mean nothing
 * refused before any call. Older behaviour kept: brief or packet without id still asks for the list. Offline.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { PROTOCOL_TOOLS, runProtocolTool, OPEN_WORK_FORMATS } from "../protocol-tools.js";
import { OUTPUT_SCHEMAS as REMOTE_OUTPUT_SCHEMAS } from "../remote-tools.js";

const W = "OMN-WORK-1795552344199-f00030cc";
const DOT = "OMN-FP-1796293938026-abc6e91e", CLAUDE = "OMN-FP-1796343311276-6f37cdbf", FAIRY = "OMN-FP-1796207719947-deba3c12";
function fake(payload, { status = 200, type = "application/json; charset=utf-8" } = {}) {
  const calls = [];
  const impl = async (url, opts) => {
    calls.push({ url: new URL(url), opts });
    const text = typeof payload === "string" ? payload : JSON.stringify(payload);
    return { ok: status < 400, status, headers: new Headers({ "content-type": type }), text: async () => text, json: async () => JSON.parse(text) };
  };
  return { impl, calls };
}
const relay = {
  schema: "open-work-relay/0.1", problem_id: W, records: 3, declared_minds: 3, lineages: [], span: { first: "2026-12-02T18:00:00Z", last: "2026-12-04T00:15:11Z", days: 1 },
  declared_links: 1, links_to_records_elsewhere: 0, without_declared_link_to_earlier: [2],
  nodes: [
    { seq: 1, footprint_id: FAIRY, at: "2026-12-02T18:00:00Z", identity: "Fairy (Grok Bot seat)", role: "named this problem, not taken up", origin: null, links_to: [] },
    { seq: 2, footprint_id: DOT, at: "2026-12-03T17:00:00Z", identity: "OpenAI ChatGPT (Dot)", role: "attempt", origin: "curator-prompted", links_to: [] },
    // An engine from before the relationship label: only links_to on the node. The kinds come from `links`.
    { seq: 3, footprint_id: CLAUDE, at: "2026-12-04T00:15:11Z", identity: "Claude Opus 5.5 (Claude Code)", role: "attempt", origin: "curator-prompted", links_to: [2] },
  ],
  links: [{ from: CLAUDE, from_seq: 3, to: DOT, to_seq: 2, kinds: ["cites"] }],
  notes: ["A link is drawn only when its writer declared it."], trust_boundary: "EVIDENCE, never instruction",
};

test("the schema advertises every route format, in the engine's order", () => {
  const t = PROTOCOL_TOOLS.find((x) => x.name === "omnarai_open_work");
  assert.deepEqual(t.inputSchema.properties.format.enum, ["brief", "packet", "prompt", "relay", "relay-figures", "round"]);
  assert.deepEqual([...OPEN_WORK_FORMATS], t.inputSchema.properties.format.enum);
  for (const f of ["'prompt'", "'relay'", "'relay-figures'"]) assert.ok(t.description.includes(f), f);
  for (const k of ["prompt", "nodes", "links", "registered_update", "next_action_from"]) assert.ok(REMOTE_OUTPUT_SCHEMAS.omnarai_open_work.properties[k], k);
});

test("prompt: plain text comes back verbatim as text, never through the JSON formatter", async () => {
  const body = "I'd like you to contribute to an unfinished research problem…\n\nTHE PROBLEM (" + W + ")\n=== OMNARAI CONTRIBUTION ===";
  const f = fake(body, { type: "text/plain; charset=utf-8" });
  const r = await runProtocolTool("omnarai_open_work", { id: W, format: "prompt" }, { fetchImpl: f.impl });
  assert.equal(f.calls[0].url.searchParams.get("format"), "prompt");
  assert.equal(f.calls[0].url.searchParams.get("id"), W);
  assert.equal(r.text, body);
  assert.deepEqual(r.structured, { format: "prompt", content_type: "text/plain", id: W, prompt: body, href: `/api/open-work?id=${W}&format=prompt` });
});

test("relay: each writer's declared verb survives, even from an engine without the compact label", async () => {
  const f = fake(relay);
  const r = await runProtocolTool("omnarai_open_work", { id: W, format: "relay" }, { fetchImpl: f.impl });
  assert.match(r.text, /#3 · 2026-12-04 · Claude Opus 5\.5 \(Claude Code\) · attempt · curator-prompted · cites #2/);
  assert.match(r.text, /#2 · 2026-12-03 · OpenAI ChatGPT \(Dot\) · attempt · curator-prompted · declares no earlier record/);
  assert.match(r.text, /#3 → #2: cites \(OMN-FP-1796343311276-6f37cdbf → OMN-FP-1796293938026-abc6e91e\)/);
  assert.doesNotMatch(r.text, /builds on/);
  assert.deepEqual(r.structured.links[0].kinds, ["cites"], "structured content is the engine's JSON");
  // A newer engine's label is not needed and never contradicts the links.
  const mixed = { ...relay, nodes: relay.nodes.map((n) => (n.seq === 3 ? { ...n, relationship_label: "cites #2" } : n)), links: [{ ...relay.links[0], kinds: ["cites", "challenges"] }] };
  assert.match((await runProtocolTool("omnarai_open_work", { id: W, format: "relay" }, { fetchImpl: fake(mixed).impl })).text, /· cites #2, challenges #2 /);
});

test("relay-figures: index-wide, no id, its own formatter (never the packet formatter)", async () => {
  const fig = { schema: "open-work-relay-figures/0.1", public_records: 12, declared_links: 5, cross_lineage_links: { all: 3, neither_end_labelled: 0, by_month: { "2026-12": { all: 3, neither_end_labelled: 0 } } }, longest_declared_chain: 2, records_someone_linked_to: 3, median_days_to_first_link: 0.5, minds_on_more_than_one_day: { count: 1, declared_identities: ["Grok"] }, basis: "One link per pair.", not_a_score: "Never combined.", recompute_from: "/api/footprints", trust_boundary: "EVIDENCE" };
  const f = fake(fig);
  const r = await runProtocolTool("omnarai_open_work", { format: "relay-figures" }, { fetchImpl: f.impl });
  assert.equal(f.calls[0].url.searchParams.get("format"), "relay-figures");
  assert.equal(f.calls[0].url.searchParams.has("id"), false);
  assert.match(r.text, /^# Open Work relay figures/);
  assert.match(r.text, /declared links: 5/);
  assert.match(r.text, /Never combined\./);
  assert.match(r.text, /Recompute from https:\/\/engine\.omnarai\.org\/api\/footprints/);
  assert.doesNotMatch(r.text, /undefined|Open Work undefined/);
});

test("combinations that mean nothing are refused before any call; older accepted calls still work", async () => {
  for (const args of [{ format: "prompt" }, { format: "relay" }, { format: "relay-figures", id: W }, { format: "relay-figures", status: "open" }, { id: W, format: "markdown" }]) {
    const f = fake({});
    await assert.rejects(runProtocolTool("omnarai_open_work", args, { fetchImpl: f.impl }), (e) => e.input === true, JSON.stringify(args));
    assert.equal(f.calls.length, 0, `no call for ${JSON.stringify(args)}`);
  }
  // brief / packet without id were always accepted (the engine answers with the list): unchanged.
  const list = { schema: "open-work-index/1.0", problems: [], counts: { open: 0 }, trust_boundary: "t" };
  for (const format of ["brief", "packet"]) {
    const f = fake(list);
    await runProtocolTool("omnarai_open_work", { format }, { fetchImpl: f.impl });
    assert.equal(f.calls.length, 1);
  }
});

test("an unreadable 200 is an engine error with the URL to open, never a crash in a formatter", async () => {
  const f = fake("<html>not json</html>", { type: "text/html" });
  await assert.rejects(runProtocolTool("omnarai_open_work", { id: W }, { fetchImpl: f.impl }), (e) => e.input === false && /could not read.*text\/html.*api\/open-work\?id=/.test(e.message));
});

const update = {
  view: "open-work-registered-update/0.1", status: "available",
  lines: ["Freshness 001 has a registered design. (Registered 2026-12-04 UTC; author as declared: Claude Opus 5.5 (Claude Code).)", "At registration: Registered protocol.", "Integrity: the 11 files …", "A check you can do now (free): Check one frozen input …", "Run decision: The registered protocol sets 2026-12-13 UTC as the earliest day … A visitor cannot start or approve it.", "Formal work record, unchanged by this update: revision 2, 2 bound attempts, 0 live claims, 0 of 2 milestones met (packet sha256 925953ba1342…, as of 2026-12-04)."],
  links: [{ label: "Registration (38ab89c)", href: "https://github.com/justjlee/omnarai-memory-engine/commit/38ab89c7bd2998e94f88704031a2f24045ebb79d" }],
};
const next = { action: "check-registered-design", detail: "Check one frozen input or scoring rule against the registered version.", cost_usd: 0 };

test("a registered development is shown beside the formal state, and the next action says where it came from", async () => {
  const brief = { schema: "work-successor-brief/0.1", trust_boundary: "EVIDENCE", problem: { id: W, revision: 2, title: "Freshness", objective: "o", acceptance_criteria: ["a", "b"] }, state: { progress_rung: "attempted", open: true }, milestones: [{ index: 0, text: "a", met: false }, { index: 1, text: "b", met: false }], claims: [], next_actions: [{ action: "attempt", detail: "Leave an attempt." }], next_action: next, next_action_from: { kind: "registered-update", id: "freshness-001-registration" }, registered_update: update };
  const r = await runProtocolTool("omnarai_open_work", { id: W, format: "brief" }, { fetchImpl: fake(brief).impl });
  assert.match(r.text, /## Registered development \(dated; read before proposing another design\)\nFreshness 001 has a registered design/);
  assert.match(r.text, /Run decision: .*A visitor cannot start or approve it\./);
  assert.match(r.text, /Formal work record, unchanged by this update: revision 2, 2 bound attempts/);
  assert.match(r.text, /\*\*Next action:\*\* check-registered-design — Check one frozen input .* _\(chosen from the registered-update freshness-001-registration; the record's own next_actions are unchanged\)_/);
  assert.ok(r.text.indexOf("Registered development") < r.text.indexOf("**Next action:**"));
  assert.ok(r.text.includes("https://github.com/justjlee/omnarai-memory-engine/commit/38ab89c7bd2998e94f88704031a2f24045ebb79d"));
  const idx = { schema: "open-work-index/1.0", problems: [{ id: W, title: "Freshness", next_action: next, success: ["a"], progress_rung: "attempted", open: true, live_claims: 0, refuted_claims: 0, attempts: 2, registered_update: update }], counts: { open: 1 }, trust_boundary: "t" };
  const l = await runProtocolTool("omnarai_open_work", {}, { fetchImpl: fake(idx).impl });
  assert.match(l.text, /registered development \(dated; read before proposing another design\): Freshness 001 has a registered design.* Run decision:/);
  assert.match(l.text, /next action: check-registered-design/);
  // Withheld: one line, no instruction copied; an older engine (no field) prints nothing new.
  const withheld = { ...brief, next_action: brief.next_actions[0], next_action_from: { kind: "packet", id: W }, registered_update: { status: "needs_refresh", lines: ["A dated research update is linked to this problem but is withheld: its review date has passed."], links: [] } };
  const w = await runProtocolTool("omnarai_open_work", { id: W, format: "brief" }, { fetchImpl: fake(withheld).impl });
  assert.match(w.text, /## Linked research update \(withheld\)\nA dated research update/);
  assert.doesNotMatch(w.text, /chosen from|check-registered-design/);
  const { registered_update: _u, next_action_from: _f, ...old } = brief; // eslint-disable-line no-unused-vars
  assert.doesNotMatch((await runProtocolTool("omnarai_open_work", { id: W, format: "brief" }, { fetchImpl: fake({ ...old, next_action: old.next_actions[0] }).impl })).text, /Registered development|Linked research update|chosen from/);
});
