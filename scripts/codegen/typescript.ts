import { createClient } from '@hey-api/openapi-ts';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  GENERATED_HEADER,
  constants,
  enumVariant,
  enumVariants,
  root,
  schemas,
  specPath,
  upperSnake,
  type Constant,
} from './spec.js';

export const tsOut = join(root, 'packages/types/src/generated');

const isEnumConstant = (c: Constant) => c.type in schemas;

function constantLine(name: string, c: Constant): string[] {
  const doc = `/** ${c.description} */`;
  if (isEnumConstant(c)) {
    return [doc, `export const ${name}: ${c.type} = ${c.type}.${upperSnake(enumVariant(c.type, String(c.value)))};`];
  }
  return [doc, `export const ${name} = ${JSON.stringify(c.value)};`];
}

function subsetLines(): string[] {
  return Object.entries(schemas).flatMap(([name, schema]) =>
    Object.entries(schema['x-subsets'] ?? {}).map(([subset, values]) => {
      values.forEach((v) => enumVariant(name, v));
      return `export const ${upperSnake(name)}_${subset.toUpperCase()}: readonly ${name}[] = ${JSON.stringify(values)};`;
    }),
  );
}

function variantMapLines(): string[] {
  return Object.entries(schemas)
    .filter(([, s]) => s['x-soroban'] && s.type === 'string')
    .flatMap(([name]) => {
      const pairs = enumVariants(name);
      const forward = pairs.map((p) => `${JSON.stringify(p.value)}: ${JSON.stringify(p.variant)}`).join(', ');
      const backward = pairs.map((p) => `${JSON.stringify(p.variant)}: ${JSON.stringify(p.value)}`).join(', ');
      const key = upperSnake(name);
      return [
        `/** On-chain variant name of each ${name} value. */`,
        `export const ${key}_VARIANT = { ${forward} } as const satisfies Record<${name}, string>;`,
        `/** ${name} value of each on-chain variant name. */`,
        `export const ${key}_FROM_VARIANT = { ${backward} } as const satisfies Record<string, ${name}>;`,
      ];
    });
}

function emitConstants(): string {
  const enumTypes = new Set(Object.values(constants).filter(isEnumConstant).map((c) => c.type));
  const typeOnly = Object.entries(schemas)
    .filter(([name, s]) => (s['x-subsets'] || s['x-soroban']) && !enumTypes.has(name))
    .map(([name]) => `type ${name}`);
  const imports = [...typeOnly, ...enumTypes];
  return [
    `// ${GENERATED_HEADER}`,
    '',
    `import { ${imports.join(', ')} } from './types.gen.js';`,
    '',
    ...Object.entries(constants).flatMap(([n, c]) => constantLine(n, c)),
    ...subsetLines(),
    ...variantMapLines(),
    '',
  ].join('\n');
}

export async function emitTypescript(): Promise<void> {
  rmSync(tsOut, { recursive: true, force: true });
  await createClient({
    input: specPath,
    output: { path: tsOut },
    plugins: [{ name: '@hey-api/typescript', enums: 'javascript' }, 'zod'],
  });
  rmSync(join(tsOut, 'index.ts'), { force: true });
  const zodPath = join(tsOut, 'zod.gen.ts');
  writeFileSync(zodPath, readFileSync(zodPath, 'utf8').replaceAll('z.object(', 'z.strictObject('));
  writeFileSync(join(tsOut, 'constants.gen.ts'), emitConstants());
}
