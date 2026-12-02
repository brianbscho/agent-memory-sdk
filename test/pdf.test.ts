import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { AgentMemory } from "agent-memory-sdk";
import { extractPdfPages } from "../example/pdf.ts";

test("cites the original PDF page after a blank page", async () => {
  const bytes = await readFile(new URL("./fixtures/resume.pdf", import.meta.url));
  const pages = await extractPdfPages(bytes);
  assert.deepEqual(pages, ["Sample resume", "", "Built searchable archives at Cedar Studio."]);

  const memory = new AgentMemory(":memory:");
  try {
    memory.addSource("resume.pdf", pages);
    const [hit] = memory.recall("Cedar Studio");
    assert.equal(hit.source, "resume.pdf");
    assert.equal(hit.page, 3);
  } finally {
    memory.close();
  }
});
