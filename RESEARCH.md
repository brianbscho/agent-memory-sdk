# How agent-memory research maps to v0.0.1

Suppose a user asks, “Where is Northstar based?” Two documents use the word *based*, and neither mentions *Northstar*. The relevant PDF calls the company *Hearth*. If the user saves a memory saying that Northstar means Hearth, the SDK gains a search term that distinguishes the two passages. The caller can inspect both the saved clarification and the passage supporting the answer.

This interaction explains the design. Documents supply source material, named memories supply context that may change how a question is interpreted, and `recall()` brings the two together. All three operations live in [the SDK](./src/index.ts). PDF parsing and answer generation belong to [the example application](./example/server.ts).

## What each paper contributes

The SDK stores document passages and explicitly saved memories. The papers explore what to retain, what to put in the model's context, and when one piece of evidence justifies looking for another.

### Generative Agents · retrieving experiences and reflecting on them

Park and colleagues studied how simulated people could use earlier experiences to guide later behavior. Each agent kept observations in a memory stream. Retrieval combined recency, importance and relevance. The agent could also synthesize observations into a reflection, retain links to its supporting memories, and retrieve the reflection later. This is how several individual encounters could influence a future plan. [Paper, sections 4.1–4.3](https://arxiv.org/abs/2304.03442)

The SDK keeps inspectable evidence. Each retrieved document passage carries its source, page when available, and the wording supplied to `addSource()`. Ranking uses lexical relevance. Episode synthesis and reflection are techniques a caller can study in the paper. [Passage creation and evidence fields](./src/index.ts#L3-L33)

### MemGPT · choosing what enters a limited context window

Packer and colleagues separated the text currently visible to the model from a larger external store. MemGPT gave the model functions to read and update memory and to fetch more material when a first search was insufficient. The paper applied this to long documents and conversations spanning multiple sessions. [Paper, section 2](https://arxiv.org/abs/2310.08560)

SQLite holds the collection across requests. The application calls `recall(question)` once before generating an answer. The SDK supplies at most two memory passages and five document passages, regardless of collection size. These limits bound the amount of evidence passed to the model. [SDK retrieval](./src/index.ts#L103-L133) · [Example answer generation](./example/server.ts#L25-L69)

### Mem0 · deciding what should survive a conversation

Chhikara and colleagues describe two decisions. First, extract candidate facts from a conversation. Then compare each candidate with related memories and decide whether to add, update, delete or leave a memory alone. For example, a newly stated preference can revise something learned in an earlier session. [Paper, section 2.1](https://arxiv.org/html/2504.19413v1)

In v0.0.1 the caller makes both decisions. Calling `remember("Northstar", "Hearth")` selects the fact and gives it a stable key. A later call with the same key replaces its value. In the example, **Save a memory** performs that write. Typing the same fact into ordinary chat only puts it in the current conversation. Two differently named memories can disagree because the SDK only reconciles matching keys. [Named writes](./src/index.ts#L70-L95) · [Memory form](./example/app.js#L78-L94)

### Zep / Graphiti · distinguishing current facts from historical ones

Rasmussen and colleagues represent entities and their relationships in a graph. They distinguish when a relationship held in the world from when the system learned about it. New evidence can end a relationship's validity while preserving the earlier fact for historical questions. This matters when “Who owns this account today?” and “Who owned it last March?” have different answers. [Paper, sections 2.1–2.2.3](https://arxiv.org/html/2501.13956v1)

The SDK answers the current-value case by keeping the latest value written under a key. Replacing `Northstar` removes its earlier value from recall. A historical answer therefore needs a separately retained source containing the relevant date and fact. Zep's validity intervals explain what it would take to answer that question from the memory record itself. [Replacement logic](./src/index.ts#L75-L95)

### SAG2 and SAG-Mem · following a clue in a retrieved passage

SAG2 studies document questions where the first passage contains a clue to a second passage. It scores candidate evidence, selects terms from promising passages, and searches again. SAG-Mem applies that pattern to conversational history. A useful search term can come from the material the system just read even when the user never mentioned it. [SAG2](https://arxiv.org/abs/2610.22588) · [SAG-Mem, section 3](https://arxiv.org/html/2611.33124v1)

The SDK adapts that idea with an exact identifier. Suppose `accounts.pdf` says “Northstar invoices use VX482” and page 2 of `delegations.pdf` says “VX482 — Dana Cho, signing authority.” A search for “Who approves Northstar invoices?” finds the account sheet. Reading `VX482` from that result gives SQLite a way to find the signer. The caller can cite the account sheet for the connection and the delegation sheet for the name. The papers use learned evidence scorers. The SDK selects the highest-ranked document passage with BM25 and applies the following rule locally. [Reference lookup](./src/index.ts#L113-L131)

1. Inspect sentences in that passage that share a term with the question or retrieved memories. Recognize codes beginning with at least two uppercase letters followed by digits, with optional hyphens as in `VX482` or `INV-2026-0042`.
2. Follow a code when there is exactly one distinct candidate and it contributes a new search term. Multiple competing codes or a code confined to an unrelated sentence leave the direct results in place.
3. Find the best other passage containing that exact identifier, ignoring case and preserving hyphens. If it is already present, keep its position. Otherwise, append it, keeping the first four direct hits when all five slots are occupied. The lookup ends there. [Identifier selection](./src/index.ts#L140-L153)

### Controlled retrieval studies · testing whether the evidence arrived

Zhou and colleagues compared six explicit memory systems with retrieval over raw conversations. They found cases where a system retained a fact yet failed to retrieve it for the question. That distinction informs the SDK's tests. For the invoice question, the test checks that the returned passages contain both the account page and the signer page within the five-document budget. It exercises retrieval directly without depending on an answer model. [Paper](https://arxiv.org/abs/2610.24671) · [Retrieval tests](./test/recall.test.ts)

## Follow one question through the code

```mermaid
flowchart TD
    Q["Question terms"] --> M["Search named memories"]
    Q --> D["Search document passages"]
    M -->|Words from matching memories| D
    M -->|Memory passages| E["Returned evidence"]
    D -->|Document passages| E
    D -->|One distinct reference| R["Look up identifier"]
    R -->|Matching passage| E
    E --> L["Local passage display"]
    E --> A["Model answer with citations"]
```

After running `npm install`, save this snippet as `walkthrough.mjs` in the package root and run `node walkthrough.mjs`. Passing an array simulates the output of PDF extraction, including a blank second page. The in-memory database keeps the experiment separate from the example app's collection.

```js
import { AgentMemory } from "agent-memory-sdk";

const memory = new AgentMemory(":memory:");
memory.addSource("offices.pdf", ["Regional directory.", "", "Hearth is based in Riga."]);
memory.addSource("partners.txt", "Juniper is based in Oslo.");

const question = "Where is Northstar based?";
// Use the alias alone first to isolate exactly what the saved memory changes.
console.log(memory.recall("Northstar"));
memory.remember("Northstar", "Hearth");
console.log(memory.recall("Northstar"));
console.log(memory.recall(question));
memory.remember("Northstar", "Juniper");
console.log(memory.recall("Northstar"));
memory.close();
```

| Call | What to look for in the returned evidence |
| --- | --- |
| Alias alone, before saving | An empty array. Neither the filenames nor the passage text contains *Northstar*. |
| Alias alone, after saving *Hearth* | The named memory comes first, then the Riga passage from `offices.pdf`, page 3. Its page number survives the blank page. |
| Full question, after saving *Hearth* | The Riga passage ranks ahead of the Oslo passage. Both can appear because *based* occurs in both. |
| Alias alone, after changing the value to *Juniper* | The named memory now contains *Juniper*, followed by the Oslo passage from `partners.txt`. Its page is `null`. |

**Writing.** The example's `upload()` reads TXT as a string. For a PDF it uses PDF.js to extract one string per page, including empty strings for blank pages. Inside the SDK, `write()` indexes each page separately, in chunks of up to 1,500 JavaScript string units with 150 units of overlap between adjacent chunks. A match near a chunk boundary can then appear with its surrounding words. A SQLite transaction replaces all passages for the same kind and source name together. If a replacement contains only whitespace, the write throws and the old passages remain searchable. [PDF extraction](./example/pdf.ts) · [Chunking](./src/index.ts#L20-L33) · [Transaction](./src/index.ts#L75-L95)

**Searching.** `keywords()` lowercases the question, extracts words and numbers, removes common English question words, and keeps up to 32 distinct terms. The first search matches any of those terms against saved memory names and text. Up to 12 terms from the text of each returned memory join the question terms in the document search. That query can now match *Hearth*. SQLite FTS5's default BM25 ranking considers how often a term occurs in a passage, its frequency across the collection, and passage length. Memory passages come first in the response. The Riga passage has no qualifying identifier, so this question finishes with the direct document results. [Search implementation](./src/index.ts#L103-L133) · [SQLite ranking reference](https://www.sqlite.org/fts5.html#the_bm25_function)

**Answering.** With local search, the page displays the returned passages directly. With an OpenAI key, `ask()` numbers the same evidence and asks the model to cite it. For the alias-only Riga example, `[1]` explains *which company* the user meant and `[2]` supports *where it is based*. The UI opens the extracted passage for each number. These numbers are positions in one response and can change on the next question. [Answer prompt](./example/server.ts#L25-L69) · [Citation display](./example/app.js#L114-L125)

## How to interpret a result

| Observation | What to check |
| --- | --- |
| A paraphrase misses a passage you know exists | Try the source's wording or a distinctive identifier. FTS5 uses word matching and English stemming. A saved alias can bridge different vocabulary when the question retrieves that memory. |
| A follow-up such as “Where is it?” fails after a successful answer | Retrieval receives only the current question. The example sends up to four prior messages to the answer model **after** retrieval succeeds. Restating the company name gives the search a term to use. |
| A cited answer appears wrong | Inspect the returned `Evidence[]` first. A missing clause points to extraction or retrieval. A correct clause paired with an unsupported answer points to generation. The example displays the model's citation numbers without validating each claim. |
| Several files mention the same project code | The follow-up returns the highest-ranked other passage containing that exact code. Read it to confirm that it supplies the fact you need. A shared code establishes a connection between passages. |
| A lookup works in a large collection, but a request for every matching clause is incomplete | The result limit counts **passages**. Several can come from the same document. A bounded context helps with targeted lookups, while exhaustive comparisons require more evidence than one call may return. |
| One very large PDF is slow to upload even though questions return few results | The example reads the entire extracted text of each PDF into memory before indexing its pages. The seven-passage cap applies at recall time. |

To see what the standalone SDK contributes, run the alias experiment with no model configured. The change from an empty result to a specific page happens entirely inside `remember()` and `recall()`. The optional model's first opportunity to affect the result is when it writes an answer from that evidence.
