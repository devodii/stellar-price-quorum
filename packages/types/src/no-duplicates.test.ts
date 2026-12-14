import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const spec = parse(readFileSync(join(root, 'spec/quorum.openapi.yaml'), 'utf8')) as {
  components: { schemas: Record<string, { enum?: unknown[]; type?: string }> };
};

const enumValues = Object.values(spec.components.schemas)
  .filter((s) => s.type === 'string' && Array.isArray(s.enum))
  .flatMap((s) => s.enum as string[]);

const distinctive = [...new Set(enumValues)].filter(
  (v) => v.includes('_') || ['median', 'mainnet', 'testnet', 'sample'].includes(v),
);

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (name === 'node_modules' || name === 'dist' || name === 'generated') return [];
    if (statSync(path).isDirectory()) return sources(path);
    return path.endsWith('.ts') && !path.endsWith('.test.ts') ? [path] : [];
  });
}

const files = readdirSync(join(root, 'packages')).flatMap((pkg) => {
  try {
    return sources(join(root, 'packages', pkg, 'src'));
  } catch {
    return [];
  }
});

describe('spec types are never re-declared by hand', () => {
  it('finds source files to scan', () => {
    expect(files.length).toBeGreaterThan(5);
  });

  it('no string literal repeats a distinctive spec enum value', () => {
    const hits: string[] = [];
    for (const file of files) {
      const lines = readFileSync(file, 'utf8').split('\n');
      lines.forEach((line, i) => {
        for (const value of distinctive) {
          if (new RegExp(`['"\`]${value}['"\`]`).test(line))
            hits.push(`${relative(root, file)}:${i + 1} ${value}`);
        }
      });
    }
    expect(hits).toEqual([]);
  });

  it('no hand written union of spec enum values', () => {
    const hits: string[] = [];
    const union = new RegExp(`(?:'[a-z_]+'\\s*\\|\\s*)+'[a-z_]+'`, 'g');
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      for (const match of text.matchAll(union)) {
        const parts = match[0].split('|').map((p) => p.trim().replace(/'/g, ''));
        if (parts.filter((p) => enumValues.includes(p)).length >= 2)
          hits.push(`${relative(root, file)} ${match[0]}`);
      }
    }
    expect(hits).toEqual([]);
  });
});
