import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { AgentMemory } from "agent-memory-sdk";

let memory: AgentMemory;
beforeEach(() => { memory = new AgentMemory(":memory:"); });
afterEach(() => { memory.close(); });

test("returns the account page and its signer within five document passages", () => {
  memory.remember("Polaris", "Northstar");
  memory.addSource("accounts.pdf", ["Northstar invoices use VX482."]);
  memory.addSource("delegations.pdf", ["Signing authority", "", "VX482 — Dana Cho."]);
  for (let i = 0; i < 8; i++) {
    memory.addSource("vendor-" + i + ".txt", "Invoices for other vendors.");
  }
  const hits = memory.recall("Who approves Polaris invoices?");
  assert.equal(hits[0].kind, "memory");
  const documents = hits.filter((hit) => hit.kind === "document");
  assert.equal(documents.length, 5);
  assert.equal(documents[0].source, "accounts.pdf");
  assert.deepEqual(documents.find((hit) => hit.source === "delegations.pdf"), {
    kind: "document", source: "delegations.pdf", page: 3, text: "VX482 — Dana Cho.",
  });
});

test("follows an exact hyphenated reference across PDF pages and wrapped lines", () => {
  memory.addSource("handbook.pdf", [
    "Northstar follows policy\nPOL-108.",
    "POL 108 — legacy spelling.",
    "POL-108-A — separate addendum.",
    "pol-108 — Send the signed form to Riga.",
  ]);
  assert.deepEqual(memory.recall("Northstar").map((hit) => hit.page), [1, 4]);
  memory.addSource("handbook.pdf", ["Northstar follows POL-109.", "POL-109 — Send the form to Oslo."]);
  assert.deepEqual(memory.recall("Northstar").map((hit) => hit.page), [1, 2]);
});

test("skips ambiguous codes and references confined to an unrelated sentence", () => {
  memory.addSource("registry.txt", "VX482 and BV230 are both in the register.");
  memory.addSource("account.txt", "Northstar uses VX482 or BV230.");
  assert.deepEqual(memory.recall("Northstar").map((hit) => hit.source), ["account.txt"]);
  memory.addSource("account.txt", "Northstar pays weekly. Archived ticket BV230.");
  assert.deepEqual(memory.recall("Northstar").map((hit) => hit.source), ["account.txt"]);
  assert.deepEqual(memory.recall("ZX998"), []);
});

test("keeps a direct match once and stops after one reference", () => {
  memory.addSource("account.txt", "Northstar uses VX482.");
  memory.addSource("registry.txt", "VX482 links to BV230.");
  memory.addSource("other.txt", "BV230 belongs to Acme.");
  assert.deepEqual(memory.recall("Northstar").map((hit) => hit.source), ["account.txt", "registry.txt"]);
  assert.deepEqual(memory.recall("Northstar VX482").map((hit) => hit.source), ["account.txt", "registry.txt"]);
});

test("preserves the previous source when a replacement fails", () => {
  memory.addSource("account.txt", "Northstar pays weekly.");
  assert.throws(() => memory.addSource("account.txt", "   "), /No readable text/);
  assert.equal(memory.recall("Northstar")[0].text, "Northstar pays weekly.");
  memory.addSource("account.txt", "Northstar pays monthly.");
  assert.equal(memory.recall("Northstar")[0].text, "Northstar pays monthly.");
});
