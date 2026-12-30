import { LanguageDescription } from '@codemirror/language';
import { describe, expect, it } from 'vitest';

import { CODE_LANGUAGES } from '@/features/task-panel/codeLanguages';

describe('lazy-loaded CodeMirror language registry', () => {
  it('matches common language names and aliases', () => {
    const names = [
      'rust',
      'rs',
      'typescript',
      'ts',
      'python',
      'sql',
      'json',
      'css',
      'html',
      'sh',
      'toml',
    ];

    for (const name of names) {
      expect(
        LanguageDescription.matchLanguageName(CODE_LANGUAGES, name),
        `Expected language match for ${name}`,
      ).toBeTruthy();
    }
  });

  it('dynamically loads the Rust language pack on demand', async () => {
    const rustDesc = LanguageDescription.matchLanguageName(
      CODE_LANGUAGES,
      'rust',
    );
    expect(rustDesc).toBeTruthy();
    const support = await rustDesc!.load();
    expect(support.language.name).toBe('rust');
  });
});
