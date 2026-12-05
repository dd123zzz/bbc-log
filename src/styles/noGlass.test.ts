/// <reference types="node" />
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(import.meta.dirname, '..');

function cssFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return cssFiles(p);
    return p.endsWith('.css') ? [p] : [];
  });
}

const ALPHA_BG =
  /rgba?\([^)]*,[^)]*,[^)]*,[^)]*\)|hsla\(|#[0-9a-f]{8}\b|#[0-9a-f]{4}\b|color-mix\(/i;

function violations(file: string): string[] {
  const out: string[] = [];
  const lines = readFileSync(file, 'utf8').split('\n');
  let selector = '';
  lines.forEach((line, i) => {
    const where = `${file}:${i + 1}`;
    if (line.includes('{')) selector = line.slice(0, line.indexOf('{'));
    if (/backdrop-filter/.test(line)) out.push(`${where} backdrop-filter`);
    if (/(^|[\s;{])filter\s*:[^;]*blur\(/.test(line)) out.push(`${where} filter: blur`);
    const m = /(^|[\s;{])background(-color)?\s*:\s*([^;}]*)/.exec(line);
    if (m && !/scrim/.test(selector) && ALPHA_BG.test(m[3])) {
      out.push(`${where} translucent background: ${m[3].trim()}`);
    }
  });
  return out;
}

describe('Solid Glass guard', () => {
  it('finds css files', () => {
    expect(cssFiles(SRC).length).toBeGreaterThan(5);
  });

  it('has no blur and no translucent surface backgrounds', () => {
    const all = cssFiles(SRC).flatMap(violations);
    expect(all, all.join('\n')).toEqual([]);
  });

  it('detects violations (self-check)', () => {
    const tmp = ['.a { background: rgba(0,0,0,.5); }'].join('\n');
    expect(ALPHA_BG.test(tmp)).toBe(true);
  });

  it('defines every design token', () => {
    const css = readFileSync(join(SRC, 'styles/tokens.css'), 'utf8');
    for (const t of [
      '--bg',
      '--surface-1',
      '--surface-2',
      '--surface-3',
      '--text-1',
      '--text-2',
      '--hairline',
      '--highlight',
      '--accent',
      '--on-accent',
      '--frozen',
      '--positive',
      '--negative',
      '--elev-1',
      '--elev-2',
      '--r-card',
      '--r-sheet',
      '--r-control',
      '--r-input',
    ]) {
      expect(css, t).toMatch(new RegExp(`${t}\\s*:`));
    }
  });
});
