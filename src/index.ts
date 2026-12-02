import { DatabaseSync } from "node:sqlite";

export type Evidence = {
  kind: "document" | "memory";
  source: string;
  page: number | null;
  text: string;
};

// Drop common question words before building an OR query for SQLite FTS5.
const stopwords = new Set(
  "a an and are as at be by can do does for from how i in is it me my of on or our should that the their there these this to us was we what when where which who why will with would you your".split(" "),
);

function keywords(text: string) {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return [...new Set(words.filter((word) => !stopwords.has(word)))];
}

function* passages(text: string) {
  let start = 0;
  while (start < text.length) {
    let end = Math.min(start + 1500, text.length);
    if (end < text.length) {
      const space = text.lastIndexOf(" ", end);
      if (space > start + 1000) end = space;
    }
    const passage = text.slice(start, end).trim();
    if (passage) yield passage;
    if (end === text.length) break;
    start = end - 150;
  }
}

export class AgentMemory {
  private readonly db: DatabaseSync;
  private readonly insertPassage;
  private readonly deleteSource;
  private readonly sources;
  private readonly search;
  private readonly linked;

  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec(`
      CREATE VIRTUAL TABLE IF NOT EXISTS passages USING fts5(
        kind UNINDEXED, source, page UNINDEXED, text, tokenize='porter unicode61'
      )
    `);
    this.insertPassage = this.db.prepare("INSERT INTO passages (kind, source, page, text) VALUES (?, ?, ?, ?)");
    this.deleteSource = this.db.prepare("DELETE FROM passages WHERE kind = ? AND source = ?");
    this.sources = this.db.prepare("SELECT DISTINCT kind, source FROM passages ORDER BY kind, source");
    this.search = this.db.prepare(`
      SELECT kind, source, page, text FROM passages
      WHERE passages MATCH ? AND kind = ? ORDER BY rank, rowid LIMIT ?
    `);
    this.linked = this.db.prepare(`
      SELECT kind, source, page, text FROM passages
      WHERE passages MATCH ? AND kind = 'document'
        AND (source != ? OR page IS NOT ? OR text != ?)
      ORDER BY rank, rowid
    `);
  }

  /** Pass plain text or one string per PDF page, including blank pages. */
  addSource(name: string, content: string | readonly string[]) {
    this.write("document", name, content);
  }

  /** Reusing a key replaces its previous memory. */
  remember(key: string, text: string) {
    this.write("memory", key, text);
  }

  private write(kind: Evidence["kind"], name: string, content: string | readonly string[]) {
    const source = name.trim();
    if (!source) throw new Error("Give the source a name.");
    const pages = typeof content === "string" ? [content] : content;
    this.db.exec("BEGIN");
    try {
      this.deleteSource.run(kind, source);
      let count = 0;
      for (const [index, page] of pages.entries()) {
        for (const text of passages(page)) {
          this.insertPassage.run(kind, source, typeof content === "string" ? null : index + 1, text);
          count++;
        }
      }
      if (!count) throw new Error("No readable text found.");
      this.db.exec("COMMIT");
    } catch (error) {
      if (this.db.isTransaction) this.db.exec("ROLLBACK");
      throw error;
    }
  }

  listSources() {
    const rows = this.sources.all() as Pick<Evidence, "kind" | "source">[];
    return rows.map((row) => ({ ...row }));
  }

  /** Return relevant saved notes and document passages with their origins. */
  recall(question: string): Evidence[] {
    const terms = keywords(question).slice(0, 32);
    if (!terms.length) return [];
    const match = (words: string[]) => words.map((word) => '"' + word + '"').join(" OR ");
    const memories = this.search.all(match(terms), "memory", 2) as Evidence[];
    // A saved clarification can supply a document term missing from the question.
    const expanded = new Set(terms);
    for (const memory of memories) {
      for (const word of keywords(memory.text).slice(0, 12)) expanded.add(word);
    }
    const documents = this.search.all(match([...expanded]), "document", 5) as Evidence[];
    const seed = documents[0];
    const reference = seed && referenceToFollow(seed.text, expanded);
    if (reference) {
      const rows = this.linked.iterate('text : "' + reference + '"', seed.source, seed.page, seed.text);
      for (const row of rows) {
        const hit = row as Evidence;
        // FTS treats "POL-108" and "POL 108" alike. The actual identifier must match.
        if (!hit.text.toUpperCase().match(referenceTokens)?.includes(reference)) continue;
        const alreadyIncluded = documents.some((item) =>
          item.source === hit.source && item.page === hit.page && item.text === hit.text
        );
        if (!alreadyIncluded) {
          if (documents.length === 5) documents.pop();
          documents.push(hit);
        }
        break;
      }
    }
    return [...memories, ...documents].map((row) => ({ ...row }));
  }

  close() {
    this.db.close();
  }
}

const referenceTokens = /[\p{L}\p{N}_-]+/gu;

function referenceToFollow(text: string, terms: Set<string>) {
  const references = new Set<string>();
  for (const sentence of text.split(/[.!?;]+|\n\s*\n/u)) {
    if (!keywords(sentence).some((word) => terms.has(word))) continue;
    for (const token of sentence.match(referenceTokens) ?? []) {
      if (/^[A-Z]{2,}-?\d+(?:-\d+)*$/.test(token)) references.add(token);
    }
  }
  if (references.size !== 1) return;
  const [reference] = references;
  if (!keywords(reference).every((word) => terms.has(word))) return reference;
}
