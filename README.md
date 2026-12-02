# Agent Memory SDK

A small TypeScript SDK for agents running on Node.js. Store documents and named memories in a SQLite file, then retrieve passages with their source names and PDF page numbers. The example app uses the same public API as an agent.

## Run the example

Use Node 24 or newer to run the example and tests. Node 22.18 or later in the 22.x series also works. If you use nvm, run `nvm install` from the repo root the first time. In a new terminal, run `nvm use` from the same directory to select Node 24 again. Otherwise, install [Node.js](https://nodejs.org/) with npm.

From the repo root, install dependencies and start the example. `npm install` includes the PDF parser. You can also run the tests before starting the server.

```sh
npm install
npm test
npm run example
```

Open [localhost:3000](http://localhost:3000). Upload a PDF or UTF-8 text file and ask a question about it. By default, **Local passage search** shows matching passages you can expand and read. It works without an API key or a `.env` file.

Files and saved memories share one local collection in `example/memory.sqlite`. **New chat** clears the conversation and keeps the collection. Use **Save a memory** for a fact or clarification you want to keep across chats. Saving the same memory name updates its value. Uploading the same filename replaces its passages, so use distinct filenames for documents you want to keep side by side.

### Enable OpenAI answers (optional)

1. Create a key on the [OpenAI API keys page](https://platform.openai.com/api-keys).
2. From the repo root, run `cp -n .env.example .env` to create a local configuration file. If you already have a `.env` beside `package.json`, use that file.
3. Open `.env`, paste your key after `OPENAI_API_KEY=`, and save. Git ignores this file. You can also set `OPENAI_MODEL` (default `gpt-6-luna`) or `PORT` (default `3000`) here.
4. If the example is running, stop it with Ctrl+C. Run `npm run example` and refresh the page. The chat header shows **Answers with gpt-6-luna** or your chosen model.

Ask a question about an uploaded file or saved memory. When the SDK finds matching passages, the example sends them, the question, and recent chat turns to OpenAI to generate an answer with numbered citations.

## Embed the SDK

Run `npm install` in this repo to build the SDK. Then install it from another project with `npm install /path/to/agent-memory-sdk`. The compiled SDK supports Node 22.16 or later in the 22.x series, or Node 24 or newer. It has no runtime package dependencies and needs no model key.

```ts
import { AgentMemory } from "agent-memory-sdk";

const memory = new AgentMemory("agent.sqlite");

// For a PDF, pass one extracted string per page in the original order.
memory.addSource("europe-contract.pdf", [
  "Agreement between Acme Europe and Cedar Studio.",
  "Acme Europe requires 45 days' written notice to cancel.",
]);
memory.addSource(
  "contacts.txt",
  "Send cancellation notices to the contracts team.",
);
memory.remember("Acme", "When I say Acme, I mean Acme Europe.");

const evidence = memory.recall("How much notice does Acme require?");
// Pass this evidence to your own agent. Each item has kind, source, page and text.
console.log(evidence);
memory.close();
```

## How recall works

The SDK splits text into overlapping passages within each page and indexes them with SQLite FTS5. It searches named memories first, uses their words alongside the question to find documents, and ranks passages using BM25.

If the best passage connects a question term to a single reference such as `VX482` or `POL-108`, the SDK can follow that reference once. For example, an account sheet can tell you which project code pays an invoice, while a delegation sheet tells you who signs for that code. Both passages fit in the same result. Each call returns up to two memory passages and five document passages.

Version 0.0.1 uses lexical matching with English stemming. Questions work best when they share names or terms with the source. PDF ingestion reads selectable text. Scans need OCR before upload. The SDK stores extracted text and page references. The app keeps ordinary chat turns only for the current chat.

## Try it

| Check                | What to do                                                                                                                                                   | What to look for                                                        |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------- |
| Page attribution     | Upload a PDF and ask about a distinctive clause on page 2.                                                                                                   | Expand the result to see the filename, page 2 and the original passage. |
| Cross-file reference | Upload one text file saying “Northstar invoices use VX482.” and another saying “VX482 — Dana Cho, signing authority.” Ask “Who approves Northstar invoices?” | The results include both files.                                         |
| Cross-chat recall    | Save the name `Acme` with the value `Acme means Acme Europe`, start a new chat, then ask about Acme.                                                         | The saved clarification appears alongside matching document passages.   |
| Correction           | Save a different value under `Acme` and repeat the question.                                                                                                 | The revised memory appears and its previous value is gone.              |
| Missing evidence     | Ask about a unique identifier absent from the collection.                                                                                                    | The example reports no matches.                                         |

## Research background

For a paper-by-paper mapping to the source and a runnable retrieval walkthrough, see [How agent-memory research maps to v0.0.1](./RESEARCH.md).

- [Generative Agents](https://arxiv.org/abs/2304.03442) explores retrieving observations and synthesizing them into reflections.
- [MemGPT](https://arxiv.org/abs/2310.08560) explores managing a small active context backed by larger external memory.
- [Mem0](https://arxiv.org/abs/2504.19413) explores extracting and updating durable facts from conversations. The SDK uses explicit named writes.
- [Zep / Graphiti](https://arxiv.org/abs/2501.13956) explores how relationships change over time. The SDK keeps the current value of each named memory.
- [SAG2](https://arxiv.org/abs/2610.22588) and [SAG-Mem](https://arxiv.org/abs/2611.33124) explore using evidence from a retrieved passage to find another source.
