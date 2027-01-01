export type DocBlockType =
  | 'paragraph'
  | 'heading1'
  | 'heading2'
  | 'heading3'
  | 'bullet_list'
  | 'numbered_list'
  | 'checklist'
  | 'toggle'
  | 'quote'
  | 'divider'
  | 'callout'
  | 'code'
  | 'table'
  | 'image';

export interface DocBlock {
  id: string;
  type: DocBlockType;
  text: string;
  checked?: boolean;
  open?: boolean;
  body?: string; // toggle inner body
  calloutKind?: 'NOTE' | 'TIP' | 'WARNING' | 'IMPORTANT';
  language?: string; // code block language
  rows?: string[][]; // table cells
  alt?: string; // image alt
  src?: string; // image src (ferro-att://...)
}

export interface FrontmatterField {
  key: string;
  value: string;
}

export interface ParsedDocument {
  frontmatterRaw: string | null;
  frontmatterFields: FrontmatterField[];
  frontmatterDirty: boolean;
  blocks: DocBlock[];
}

export interface SlashCommandItem {
  id: string;
  type: DocBlockType | 'task';
  label: string;
  description: string;
  keywords: string[];
}

export const SLASH_COMMANDS: SlashCommandItem[] = [
  { id: 'p', type: 'paragraph', label: 'Text', description: 'Plain paragraph', keywords: ['text', 'p', 'paragraph'] },
  { id: 'h1', type: 'heading1', label: 'Heading 1', description: 'Large section heading', keywords: ['h1', 'heading', 'title'] },
  { id: 'h2', type: 'heading2', label: 'Heading 2', description: 'Medium section heading', keywords: ['h2', 'heading', 'sub'] },
  { id: 'h3', type: 'heading3', label: 'Heading 3', description: 'Small section heading', keywords: ['h3', 'heading'] },
  { id: 'bullet', type: 'bullet_list', label: 'Bullet List', description: 'Unordered list item', keywords: ['ul', 'bullet', 'list'] },
  { id: 'numbered', type: 'numbered_list', label: 'Numbered List', description: 'Ordered list item', keywords: ['ol', 'number', 'list'] },
  { id: 'todo', type: 'checklist', label: 'To-do Checklist', description: 'Track tasks with checkboxes', keywords: ['todo', 'check', 'checkbox', 'task'] },
  { id: 'toggle', type: 'toggle', label: 'Toggle List', description: 'Collapsible details block', keywords: ['toggle', 'collapse', 'details'] },
  { id: 'quote', type: 'quote', label: 'Quote', description: 'Block quote callout', keywords: ['quote', 'blockquote'] },
  { id: 'callout', type: 'callout', label: 'Callout Box', description: 'Highlighted note/tip/warning', keywords: ['callout', 'note', 'tip', 'warning'] },
  { id: 'code', type: 'code', label: 'Code Block', description: 'Syntax-highlighted code', keywords: ['code', 'snippet', 'fence'] },
  { id: 'table', type: 'table', label: 'Table', description: 'Simple GFM data table', keywords: ['table', 'grid'] },
  { id: 'divider', type: 'divider', label: 'Divider', description: 'Horizontal separator line', keywords: ['hr', 'divider', 'line'] },
  { id: 'image', type: 'image', label: 'Image', description: 'Embed image (or paste Ctrl+V)', keywords: ['img', 'image', 'photo'] },
  { id: 'task', type: 'task', label: 'Create / Link Task', description: 'Create real task & embed [[CODE]]', keywords: ['task', 'ferro', 'link', 'chip'] },
];

export function filterSlashCommands(query: string): SlashCommandItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return SLASH_COMMANDS;
  return SLASH_COMMANDS.filter(
    (cmd) =>
      cmd.label.toLowerCase().includes(q) ||
      cmd.keywords.some((k) => k.includes(q)),
  );
}

let blockCounter = 1;
export function createBlockId(): string {
  blockCounter += 1;
  return `blk-${Date.now().toString(36)}-${blockCounter.toString(36)}`;
}

export function createEmptyBlock(type: DocBlockType = 'paragraph'): DocBlock {
  switch (type) {
    case 'table':
      return {
        id: createBlockId(),
        type: 'table',
        text: '',
        rows: [
          ['Column 1', 'Column 2'],
          ['', ''],
        ],
      };
    case 'callout':
      return { id: createBlockId(), type: 'callout', text: '', calloutKind: 'NOTE' };
    case 'toggle':
      return { id: createBlockId(), type: 'toggle', text: 'Toggle title', body: '', open: true };
    case 'code':
      return { id: createBlockId(), type: 'code', text: '', language: 'typescript' };
    case 'checklist':
      return { id: createBlockId(), type: 'checklist', text: '', checked: false };
    case 'image':
      return { id: createBlockId(), type: 'image', text: '', alt: 'image', src: '' };
    default:
      return { id: createBlockId(), type, text: '' };
  }
}

export function splitFrontmatter(md: string): { raw: string | null; body: string } {
  const startLen = md.startsWith('---\r\n') ? 5 : md.startsWith('---\n') ? 4 : 0;
  if (startLen === 0) return { raw: null, body: md };
  const rest = md.slice(startLen);
  const lines = rest.match(/[^\n]*\n|[^\n]+/g) ?? [];
  let offset = 0;
  for (const line of lines) {
    const clean = line.replace(/\r?\n$/, '');
    if (clean === '---' || clean === '...') {
      const end = startLen + offset + line.length;
      return { raw: md.slice(0, end), body: md.slice(end) };
    }
    offset += line.length;
  }
  return { raw: null, body: md };
}

export function parseFrontmatterFields(raw: string | null): FrontmatterField[] {
  if (!raw) return [];
  const inner = raw
    .replace(/^---\r?\n/, '')
    .replace(/\r?\n(---|\.\.\.)\r?\n?$/, '');
  const fields: FrontmatterField[] = [];
  for (const line of inner.split(/\r?\n/)) {
    const idx = line.indexOf(':');
    if (idx <= 0) continue;
    const key = line.slice(0, idx).trim();
    const value = line.slice(idx + 1).trim();
    if (key) fields.push({ key, value });
  }
  return fields;
}

export function extractTaskCodes(text: string): string[] {
  const out: string[] = [];
  const re = /\[\[([A-Za-z0-9_]{1,12}-\d+)\]\]/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    const code = match[1];
    if (!out.includes(code)) out.push(code);
  }
  return out;
}

export function parseMarkdownToDocument(md: string): ParsedDocument {
  const { raw, body } = splitFrontmatter(md);
  const frontmatterFields = parseFrontmatterFields(raw);
  const lines = body.replace(/\r\n/g, '\n').split('\n');
  const blocks: DocBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Skip single trailing empty line
    if (line === '' && i === lines.length - 1 && blocks.length > 0) {
      break;
    }

    // Fenced code block
    const fence = line.match(/^```([\w+-]*)\s*$/);
    if (fence) {
      const language = fence[1] || 'plaintext';
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      blocks.push({
        id: createBlockId(),
        type: 'code',
        language,
        text: codeLines.join('\n'),
      });
      i += 1;
      continue;
    }

    // Toggle block (<details><summary>...</summary>...</details>)
    if (line.trim().toLowerCase().startsWith('<details')) {
      const summaryLines: string[] = [];
      let title = 'Toggle';
      i += 1;
      while (i < lines.length && !lines[i].trim().toLowerCase().startsWith('</details>')) {
        const sMatch = lines[i].match(/<summary>(.*?)<\/summary>/i);
        if (sMatch) {
          title = sMatch[1].trim();
        } else {
          summaryLines.push(lines[i]);
        }
        i += 1;
      }
      blocks.push({
        id: createBlockId(),
        type: 'toggle',
        text: title,
        body: summaryLines.join('\n').trim(),
        open: true,
      });
      i += 1;
      continue;
    }

    // Callout box (> [!NOTE|TIP|WARNING|IMPORTANT])
    const calloutMatch = line.match(/^>\s*\[!(NOTE|TIP|WARNING|IMPORTANT)\]\s*(.*)$/i);
    if (calloutMatch) {
      const kind = calloutMatch[1].toUpperCase() as 'NOTE' | 'TIP' | 'WARNING' | 'IMPORTANT';
      const textParts: string[] = [];
      if (calloutMatch[2].trim()) textParts.push(calloutMatch[2].trim());
      i += 1;
      while (i < lines.length && lines[i].startsWith('>')) {
        textParts.push(lines[i].replace(/^>\s?/, ''));
        i += 1;
      }
      blocks.push({
        id: createBlockId(),
        type: 'callout',
        calloutKind: kind,
        text: textParts.join('\n').trim(),
      });
      continue;
    }

    // Simple GFM Table
    if (line.trim().startsWith('|') && i + 1 < lines.length && /^\|[\s:-]+\|/.test(lines[i + 1].trim())) {
      const parseRow = (r: string) =>
        r
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((cell) => cell.trim());
      const rows: string[][] = [parseRow(line)];
      i += 2; // skip header + separator
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        rows.push(parseRow(lines[i]));
        i += 1;
      }
      blocks.push({ id: createBlockId(), type: 'table', text: '', rows });
      continue;
    }

    // Divider
    if (/^(-{3,}|\*{3,}|_{3,})\s*$/.test(line.trim())) {
      blocks.push({ id: createBlockId(), type: 'divider', text: '' });
      i += 1;
      continue;
    }

    // Image
    const imgMatch = line.trim().match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
    if (imgMatch) {
      blocks.push({
        id: createBlockId(),
        type: 'image',
        text: '',
        alt: imgMatch[1],
        src: imgMatch[2],
      });
      i += 1;
      continue;
    }

    // Headings
    if (line.startsWith('### ')) {
      blocks.push({ id: createBlockId(), type: 'heading3', text: line.slice(4) });
      i += 1;
      continue;
    }
    if (line.startsWith('## ')) {
      blocks.push({ id: createBlockId(), type: 'heading2', text: line.slice(3) });
      i += 1;
      continue;
    }
    if (line.startsWith('# ')) {
      blocks.push({ id: createBlockId(), type: 'heading1', text: line.slice(2) });
      i += 1;
      continue;
    }

    // Checklist
    const chk = line.match(/^[-*]\s+\[([ xX])\]\s+(.*)$/);
    if (chk) {
      blocks.push({
        id: createBlockId(),
        type: 'checklist',
        checked: chk[1].toLowerCase() === 'x',
        text: chk[2],
      });
      i += 1;
      continue;
    }

    // Bullet list
    const bul = line.match(/^[-*]\s+(.*)$/);
    if (bul) {
      blocks.push({ id: createBlockId(), type: 'bullet_list', text: bul[1] });
      i += 1;
      continue;
    }

    // Numbered list
    const num = line.match(/^\d+\.\s+(.*)$/);
    if (num) {
      blocks.push({ id: createBlockId(), type: 'numbered_list', text: num[1] });
      i += 1;
      continue;
    }

    // Quote
    if (line.startsWith('> ')) {
      blocks.push({ id: createBlockId(), type: 'quote', text: line.slice(2) });
      i += 1;
      continue;
    }

    // Skip empty blank lines between blocks
    if (line.trim() === '') {
      i += 1;
      continue;
    }

    blocks.push({ id: createBlockId(), type: 'paragraph', text: line });
    i += 1;
  }

  if (blocks.length === 0) {
    blocks.push(createEmptyBlock('paragraph'));
  }

  return {
    frontmatterRaw: raw,
    frontmatterFields,
    frontmatterDirty: false,
    blocks,
  };
}

export function serializeDocumentToMarkdown(doc: ParsedDocument): string {
  // CRITICAL: Preserve raw YAML frontmatter byte-for-byte when untouched!
  let fm = '';
  if (doc.frontmatterDirty && doc.frontmatterFields.length > 0) {
    fm = `---\n${doc.frontmatterFields.map((f) => `${f.key}: ${f.value}`).join('\n')}\n---\n`;
  } else if (doc.frontmatterRaw) {
    fm = doc.frontmatterRaw;
  }

  const parts: string[] = [];
  let orderedIdx = 0;

  for (const b of doc.blocks) {
    if (b.type === 'numbered_list') {
      orderedIdx += 1;
    } else {
      orderedIdx = 0;
    }

    switch (b.type) {
      case 'heading1':
        parts.push(`# ${b.text}`);
        break;
      case 'heading2':
        parts.push(`## ${b.text}`);
        break;
      case 'heading3':
        parts.push(`### ${b.text}`);
        break;
      case 'bullet_list':
        parts.push(`- ${b.text}`);
        break;
      case 'numbered_list':
        parts.push(`${orderedIdx}. ${b.text}`);
        break;
      case 'checklist':
        parts.push(`- [${b.checked ? 'x' : ' '}] ${b.text}`);
        break;
      case 'toggle':
        parts.push(`<details>\n<summary>${b.text}</summary>\n\n${b.body ?? ''}\n</details>`);
        break;
      case 'quote':
        parts.push(`> ${b.text}`);
        break;
      case 'divider':
        parts.push('---');
        break;
      case 'callout': {
        const kind = b.calloutKind ?? 'NOTE';
        const lines = (b.text || '').split('\n').map((l) => `> ${l}`);
        parts.push(`> [!${kind}]\n${lines.join('\n')}`);
        break;
      }
      case 'code':
        parts.push(`\`\`\`${b.language ?? ''}\n${b.text}\n\`\`\``);
        break;
      case 'table': {
        const rows = b.rows && b.rows.length > 0 ? b.rows : [['Col 1', 'Col 2']];
        const header = `| ${rows[0].join(' | ')} |`;
        const sep = `| ${rows[0].map(() => '---').join(' | ')} |`;
        const bodyRows = rows.slice(1).map((r) => `| ${r.join(' | ')} |`);
        parts.push([header, sep, ...bodyRows].join('\n'));
        break;
      }
      case 'image':
        parts.push(`![${b.alt ?? 'image'}](${b.src ?? ''})`);
        break;
      default:
        parts.push(b.text);
        break;
    }
  }

  return `${fm}${parts.join('\n\n')}\n`;
}
