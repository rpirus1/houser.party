/**
 * "Existing entries stay byte-identical" (P-01d): a track file is a list of `  - id: …` blocks.
 * After any run, every block that was in the file before must still be in it, character for
 * character (only its position may change: `normalize-tracks` moves approved ones first). No YAML
 * parse, so it also catches a re-serialisation that would reformat an entry.
 */

/** The text of each track block, keyed by id, in file order. */
export function trackBlocks(text: string): Map<string, string> {
  const out = new Map<string, string>();
  const lines = text.split(/\r?\n/);
  let id: string | undefined;
  let buf: string[] = [];
  const flush = () => {
    if (id !== undefined) out.set(id, buf.join('\n').replace(/\n+$/, ''));
  };
  for (const line of lines) {
    const m = /^ {2}- id:\s*(.*)$/.exec(line);
    if (m) {
      flush();
      id = (m[1] as string).trim();
      buf = [line];
    } else if (id !== undefined) {
      buf.push(line);
    }
  }
  flush();
  return out;
}

/** Ids whose block changed or vanished; empty when every existing entry is intact. */
export function changedEntries(before: string, after: string): string[] {
  const was = trackBlocks(before);
  const now = trackBlocks(after);
  return [...was].filter(([id, block]) => now.get(id) !== block).map(([id]) => id);
}

export function assertEntriesIntact(slug: string, before: string, after: string): void {
  if (trackBlocks(before).size === 0 && /^\s*-\s/m.test(before)) {
    throw new Error(
      `${slug}: the track file has entries in a layout this check cannot read. Refusing to write.`,
    );
  }
  const bad = changedEntries(before, after);
  if (bad.length > 0) {
    throw new Error(
      `${slug}: ${bad.length} existing entr${bad.length === 1 ? 'y' : 'ies'} would change (${bad
        .slice(0, 3)
        .join(', ')}${bad.length > 3 ? ', …' : ''}). Refusing to write.`,
    );
  }
}
