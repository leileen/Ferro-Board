import { describe, expect, it } from 'vitest';

import {
  extractTaskCodes,
  filterSlashCommands,
  parseMarkdownToDocument,
  serializeDocumentToMarkdown,
} from '@/features/docs/markdownSerializer';

describe('v1.2.0 Stage 3 — Markdown Block Serializer', () => {
  it('round-trips YAML frontmatter verbatim when untouched and preserves all block types', () => {
    const raw = `---
title: Architecture Spec
tags: [v1.2, docs]
custom_quote: "don't touch"
---
# Spec Heading

## Details

> [!TIP]
> Remember [[FB-42]]

<details>
<summary>Open notes</summary>

Hidden body text
</details>

- [ ] First todo [[FB-43]]
- [x] Done todo

\`\`\`rust
fn main() {}
\`\`\`

| Name | Role |
| --- | --- |
| Neo | Dev |

![diagram](ferro-att://0123456789abcdef0123456789abcdef.webp)
`;

    const parsed = parseMarkdownToDocument(raw);
    expect(parsed.frontmatterDirty).toBe(false);
    expect(parsed.frontmatterRaw).toContain('custom_quote: "don\'t touch"');
    expect(parsed.blocks.some((b) => b.type === 'callout' && b.calloutKind === 'TIP')).toBe(true);
    expect(parsed.blocks.some((b) => b.type === 'toggle' && b.text === 'Open notes')).toBe(true);
    expect(parsed.blocks.some((b) => b.type === 'checklist' && !b.checked)).toBe(true);
    expect(parsed.blocks.some((b) => b.type === 'code' && b.language === 'rust')).toBe(true);
    expect(parsed.blocks.some((b) => b.type === 'table')).toBe(true);
    expect(parsed.blocks.some((b) => b.type === 'image')).toBe(true);

    const out = serializeDocumentToMarkdown(parsed);
    expect(out.startsWith(parsed.frontmatterRaw!)).toBe(true);
    expect(out).toContain('> [!TIP]');
    expect(out).toContain('<details>');
    expect(out).toContain('[[FB-42]]');
    expect(out).toContain('```rust');
    expect(out).toContain('ferro-att://0123456789abcdef0123456789abcdef.webp');
  });

  it('filters slash commands and extracts [[CODE]] task references', () => {
    expect(filterSlashCommands('call').some((c) => c.type === 'callout')).toBe(true);
    expect(filterSlashCommands('task').some((c) => c.type === 'task')).toBe(true);
    expect(extractTaskCodes('Ship [[FB-12]] and check [[DOC-9]] plus [[FB-12]]')).toEqual([
      'FB-12',
      'DOC-9',
    ]);
  });
});
