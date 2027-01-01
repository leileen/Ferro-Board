import { useEffect, useRef, useState } from 'react';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { EditorState, RangeSetBuilder } from '@codemirror/state';
import { CODE_LANGUAGES } from './codeLanguages';
import {
  Decoration,
  type DecorationSet,
  EditorView,
  keymap,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
} from '@codemirror/view';
import { tags } from '@lezer/highlight';

/**
 * Pure composition-safety guard for Vietnamese IME (UniKey/EVKey, Telex/VNI).
 * Live-preview syntax hiding is suppressed whenever:
 *  - An IME composition session is active (so diacritics/combining marks never drop or jump cursor)
 *  - The line currently contains the user's cursor (so raw syntax stays visible while editing)
 */
export function shouldUpdateLiveDecorations(
  isComposing: boolean,
  isFocusedActiveLine: boolean,
): boolean {
  if (isComposing) return false;
  if (isFocusedActiveLine) return false;
  return true;
}

class CheckboxWidget extends WidgetType {
  constructor(
    readonly checked: boolean,
    readonly pos: number,
  ) {
    super();
  }

  eq(other: CheckboxWidget) {
    return other.checked === this.checked && other.pos === this.pos;
  }

  toDOM(view: EditorView) {
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = this.checked;
    input.style.cursor = 'pointer';
    input.style.marginRight = '6px';
    input.style.verticalAlign = 'middle';
    input.style.accentColor = 'var(--fb-primary)';
    input.addEventListener('mousedown', (e) => {
      e.preventDefault();
      const next = this.checked ? '[ ]' : '[x]';
      view.dispatch({
        changes: { from: this.pos, to: this.pos + 3, insert: next },
      });
    });
    return input;
  }
}

class CopyCodeWidget extends WidgetType {
  constructor(readonly code: string) {
    super();
  }

  eq(other: CopyCodeWidget) {
    return other.code === this.code;
  }

  toDOM() {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = 'Copy';
    btn.style.fontSize = '10px';
    btn.style.padding = '1px 7px';
    btn.style.marginLeft = '8px';
    btn.style.borderRadius = 'var(--fb-radius-badge)';
    btn.style.border = '1px solid var(--fb-outline-variant)';
    btn.style.background = 'var(--fb-surface-container-high)';
    btn.style.color = 'var(--fb-on-surface-variant)';
    btn.style.cursor = 'pointer';
    btn.addEventListener('mousedown', (e) => {
      e.preventDefault();
      void navigator.clipboard?.writeText(this.code);
      btn.textContent = 'Copied';
      window.setTimeout(() => {
        btn.textContent = 'Copy';
      }, 1400);
    });
    return btn;
  }
}

function buildLiveDecorations(view: EditorView, composing: boolean): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  if (composing || view.composing) {
    return builder.finish();
  }

  const doc = view.state.doc;
  const cursorLine = doc.lineAt(view.state.selection.main.head).number;
  const hasFocus = view.hasFocus;

  const ranges: { from: number; to: number; deco: Decoration }[] = [];

  for (let i = 1; i <= doc.lines; i++) {
    const line = doc.line(i);
    const text = line.text;
    const isActiveLine = hasFocus && i === cursorLine;

    // Fenced code block start: add copy button widget
    if (text.trimStart().startsWith('```') && i < doc.lines) {
      let endLine = i + 1;
      const bodyLines: string[] = [];
      while (endLine <= doc.lines) {
        const nextText = doc.line(endLine).text;
        if (nextText.trimStart().startsWith('```')) break;
        bodyLines.push(nextText);
        endLine++;
      }
      if (endLine <= doc.lines) {
        ranges.push({
          from: line.to,
          to: line.to,
          deco: Decoration.widget({
            widget: new CopyCodeWidget(bodyLines.join('\n')),
            side: 1,
          }),
        });
        for (let k = i; k <= endLine; k++) {
          const codeLine = doc.line(k);
          ranges.push({
            from: codeLine.from,
            to: codeLine.from,
            deco: Decoration.line({ class: 'fb-md-code-line' }),
          });
        }
        i = endLine;
        continue;
      }
    }

    // Headings
    const headingMatch = /^(#{1,4})\s+/.exec(text);
    if (headingMatch) {
      const level = headingMatch[1].length;
      ranges.push({
        from: line.from,
        to: line.from,
        deco: Decoration.line({ class: `fb-md-h${level}` }),
      });
      if (shouldUpdateLiveDecorations(composing || view.composing, isActiveLine)) {
        ranges.push({
          from: line.from,
          to: line.from + headingMatch[0].length,
          deco: Decoration.replace({}),
        });
      }
    }

    // Checkboxes (- [ ] / - [x])
    const checkMatch = /^(\s*[-*]\s+)(\[[ xX]\])/.exec(text);
    if (checkMatch && shouldUpdateLiveDecorations(composing || view.composing, isActiveLine)) {
      const boxStart = line.from + checkMatch[1].length;
      const checked = checkMatch[2].toLowerCase() === '[x]';
      ranges.push({
        from: boxStart,
        to: boxStart + 3,
        deco: Decoration.replace({
          widget: new CheckboxWidget(checked, boxStart),
        }),
      });
    }

    // Inline formatting only when not on active line and not composing
    if (shouldUpdateLiveDecorations(composing || view.composing, isActiveLine)) {
      // Bold **text**
      for (const m of text.matchAll(/\*\*([^*]+)\*\*/g)) {
        if (m.index === undefined) continue;
        const from = line.from + m.index;
        const to = from + m[0].length;
        ranges.push({ from, to: from + 2, deco: Decoration.replace({}) });
        ranges.push({ from: from + 2, to: to - 2, deco: Decoration.mark({ class: 'fb-md-bold' }) });
        ranges.push({ from: to - 2, to, deco: Decoration.replace({}) });
      }
      // Italic *text* (excluding **bold**)
      for (const m of text.matchAll(/(?<!\*)\*([^*]+)\*(?!\*)/g)) {
        if (m.index === undefined) continue;
        const from = line.from + m.index;
        const to = from + m[0].length;
        ranges.push({ from, to: from + 1, deco: Decoration.replace({}) });
        ranges.push({ from: from + 1, to: to - 1, deco: Decoration.mark({ class: 'fb-md-italic' }) });
        ranges.push({ from: to - 1, to, deco: Decoration.replace({}) });
      }
      // Inline code `code`
      for (const m of text.matchAll(/`([^`]+)`/g)) {
        if (m.index === undefined) continue;
        const from = line.from + m.index;
        const to = from + m[0].length;
        ranges.push({ from, to: from + 1, deco: Decoration.replace({}) });
        ranges.push({ from: from + 1, to: to - 1, deco: Decoration.mark({ class: 'fb-md-inline-code' }) });
        ranges.push({ from: to - 1, to, deco: Decoration.replace({}) });
      }
    }
  }

  // RangeSetBuilder requires sorted order by (from, startSide, to)
  ranges.sort((a, b) => a.from - b.from || a.to - b.to);
  for (const r of ranges) {
    builder.add(r.from, r.to, r.deco);
  }
  return builder.finish();
}

function createLivePreviewPlugin() {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      composing = false;

      constructor(view: EditorView) {
        this.decorations = buildLiveDecorations(view, false);
      }

      update(update: ViewUpdate) {
        if (update.view.composing) {
          this.composing = true;
          return;
        }
        if (
          this.composing ||
          update.docChanged ||
          update.selectionSet ||
          update.focusChanged ||
          update.viewportChanged
        ) {
          this.composing = false;
          this.decorations = buildLiveDecorations(update.view, false);
        }
      }
    },
    {
      decorations: (v) => v.decorations,
      eventHandlers: {
        compositionstart() {
          this.composing = true;
        },
        compositionend(_e, view) {
          this.composing = false;
          view.dispatch({});
        },
      },
    },
  );
}

const ferroHighlight = HighlightStyle.define([
  { tag: tags.keyword, color: 'var(--fb-primary)', fontWeight: '600' },
  { tag: tags.string, color: 'var(--fb-success)' },
  { tag: tags.comment, color: 'var(--fb-on-surface-variant)', fontStyle: 'italic' },
  { tag: tags.number, color: 'var(--fb-warning)' },
  { tag: tags.bool, color: 'var(--fb-warning)' },
  { tag: tags.typeName, color: 'var(--fb-primary)' },
  { tag: tags.function(tags.variableName), color: 'var(--fb-on-surface)', fontWeight: '600' },
  { tag: tags.macroName, color: 'var(--fb-warning)' },
  { tag: tags.propertyName, color: 'var(--fb-on-surface)' },
  { tag: tags.heading, fontWeight: '700', color: 'var(--fb-on-surface)' },
  { tag: tags.link, color: 'var(--fb-primary)', textDecoration: 'underline' },
]);

const editorTheme = EditorView.theme({
  '&': {
    backgroundColor: 'var(--fb-input-bg)',
    color: 'var(--fb-on-surface)',
    border: '1px solid var(--fb-input-border)',
    borderRadius: 'var(--fb-radius-input)',
    fontSize: '13px',
    minHeight: '180px',
  },
  '&.cm-focused': {
    outline: 'none',
    borderColor: 'var(--fb-primary)',
    boxShadow: '0 0 0 3px var(--fb-focus-ring-soft)',
  },
  '.cm-scroller': {
    fontFamily: 'var(--fb-font-sans)',
    lineHeight: '1.6',
    padding: '10px 12px',
  },
  '.cm-content': {
    caretColor: 'var(--fb-primary)',
  },
  '.fb-md-h1': { fontSize: '1.25em', fontWeight: '700' },
  '.fb-md-h2': { fontSize: '1.12em', fontWeight: '700' },
  '.fb-md-h3': { fontSize: '1.03em', fontWeight: '600' },
  '.fb-md-h4': { fontWeight: '600' },
  '.fb-md-bold': { fontWeight: '700' },
  '.fb-md-italic': { fontStyle: 'italic' },
  '.fb-md-inline-code': {
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    fontSize: '0.9em',
    padding: '1px 4px',
    borderRadius: '4px',
    backgroundColor: 'var(--fb-surface-container-high)',
  },
  '.fb-md-code-line': {
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    fontSize: '0.88em',
    backgroundColor: 'var(--fb-surface-container-high)',
    paddingLeft: '8px',
    paddingRight: '8px',
  },
});

interface WikilinkOption {
  code: string;
  title: string;
}

interface MarkdownEditorProps {
  value: string;
  livePreview: boolean;
  placeholder?: string;
  onChange: (value: string) => void;
  onFocusChange?: (focused: boolean) => void;
  onPasteImage?: (file: File) => Promise<string | null>;
  wikilinkOptions?: WikilinkOption[];
}

export function MarkdownEditor({
  value,
  livePreview,
  placeholder,
  onChange,
  onFocusChange,
  onPasteImage,
  wikilinkOptions = [],
}: MarkdownEditorProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  const onFocusRef = useRef(onFocusChange);
  const onPasteImageRef = useRef(onPasteImage);
  const wikilinkOptionsRef = useRef(wikilinkOptions);
  const isComposingRef = useRef(false);

  const [wikiMenu, setWikiMenu] = useState<{ query: string; from: number; to: number } | null>(null);

  onChangeRef.current = onChange;
  onFocusRef.current = onFocusChange;
  onPasteImageRef.current = onPasteImage;
  wikilinkOptionsRef.current = wikilinkOptions;

  const insertWikilink = (code: string) => {
    const view = viewRef.current;
    if (!view || !wikiMenu) return;
    const insertText = `[[${code}]]`;
    view.dispatch({
      changes: { from: wikiMenu.from, to: wikiMenu.to, insert: insertText },
      selection: { anchor: wikiMenu.from + insertText.length },
    });
    setWikiMenu(null);
    view.focus();
  };

  useEffect(() => {
    const parent = containerRef.current;
    if (!parent) return;

    const extensions = [
      history(),
      keymap.of([...defaultKeymap, ...historyKeymap]),
      markdown({ base: markdownLanguage, codeLanguages: CODE_LANGUAGES }),
      syntaxHighlighting(ferroHighlight),
      EditorView.lineWrapping,
      editorTheme,
      EditorView.domEventHandlers({
        compositionstart: () => {
          isComposingRef.current = true;
          return false;
        },
        compositionend: (_event, view) => {
          isComposingRef.current = false;
          onChangeRef.current(view.state.doc.toString());
          return false;
        },
        paste: (event, view) => {
          const handler = onPasteImageRef.current;
          if (!handler) return false;
          const items = event.clipboardData?.items;
          if (!items) return false;
          for (let i = 0; i < items.length; i++) {
            const item = items[i];
            if (item.type.startsWith('image/')) {
              const file = item.getAsFile();
              if (!file) continue;
              event.preventDefault();
              void handler(file).then((snippet) => {
                if (!snippet) return;
                const pos = view.state.selection.main.head;
                const insert = `\n${snippet}\n`;
                view.dispatch({
                  changes: { from: pos, to: pos, insert },
                  selection: { anchor: pos + insert.length },
                });
              });
              return true;
            }
          }
          return false;
        },
      }),
      EditorView.updateListener.of((update) => {
        if (update.focusChanged) {
          onFocusRef.current?.(update.view.hasFocus);
          if (!update.view.hasFocus) {
            setTimeout(() => setWikiMenu(null), 160);
          }
        }
        if (update.docChanged && !isComposingRef.current && !update.view.composing) {
          onChangeRef.current(update.state.doc.toString());
        }
        if (
          (update.docChanged || update.selectionSet) &&
          !isComposingRef.current &&
          !update.view.composing &&
          wikilinkOptionsRef.current.length > 0
        ) {
          const head = update.state.selection.main.head;
          const line = update.state.doc.lineAt(head);
          const before = line.text.slice(0, head - line.from);
          const m = /\[\[([A-Za-z0-9_ -]*)$/.exec(before);
          if (m) {
            setWikiMenu({
              query: m[1],
              from: head - m[0].length,
              to: head,
            });
          } else {
            setWikiMenu(null);
          }
        }
      }),
    ];

    if (livePreview) {
      extensions.push(createLivePreviewPlugin());
    }

    const state = EditorState.create({
      doc: value,
      extensions,
    });

    const view = new EditorView({ state, parent });
    viewRef.current = view;

    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // Recreate editor when toggling livePreview mode
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [livePreview]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view || isComposingRef.current || view.composing) return;
    const current = view.state.doc.toString();
    if (current !== value) {
      view.dispatch({
        changes: { from: 0, to: current.length, insert: value },
      });
    }
  }, [value]);

  const filteredWiki = wikiMenu
    ? wikilinkOptions
        .filter((opt) => {
          const q = wikiMenu.query.trim().toLowerCase();
          if (!q) return true;
          return (
            opt.code.toLowerCase().includes(q) ||
            opt.title.toLowerCase().includes(q)
          );
        })
        .slice(0, 6)
    : [];

  return (
    <div className="relative">
      <div
        ref={containerRef}
        data-placeholder={placeholder}
        aria-label="Markdown editor"
      />
      {wikiMenu && filteredWiki.length > 0 ? (
        <ul
          role="listbox"
          className="m-0 mt-1 flex max-h-44 list-none flex-col gap-0.5 overflow-y-auto rounded-[var(--fb-radius-input)] p-1 text-xs"
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            zIndex: 40,
            background: 'var(--fb-overlay-bg, var(--fb-surface-container-lowest))',
            border: '1px solid var(--fb-outline-variant)',
            boxShadow: 'var(--fb-shadow-elevated)',
          }}
        >
          {filteredWiki.map((opt) => (
            <li key={opt.code}>
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  insertWikilink(opt.code);
                }}
                className="fb-btn flex w-full cursor-pointer items-center gap-2 rounded-[var(--fb-radius-badge)] border-0 bg-transparent px-2.5 py-1.5 text-left hover:bg-[var(--fb-state-hover)]"
              >
                <span className="font-mono text-[10px] font-semibold" style={{ color: 'var(--fb-primary)' }}>
                  {opt.code}
                </span>
                <span className="truncate" style={{ color: 'var(--fb-on-surface)' }}>
                  {opt.title}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
