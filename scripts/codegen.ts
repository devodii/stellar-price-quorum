import { createClient } from '@hey-api/openapi-ts';
import { readFileSync, rmSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const specPath = join(root, 'spec/quorum.openapi.yaml');
const tsOut = join(root, 'packages/types/src/generated');
const rustOut = join(root, 'crates/types/src/generated.rs');

type Schema = {
  maximum?: number;
  maxItems?: number;
  'x-subsets'?: Record<string, string[]>;
  'x-rust'?: 'plain';
  type?: string;
  enum?: Array<string | number>;
  $ref?: string;
  items?: Schema;
  required?: string[];
  properties?: Record<string, Schema>;
  'x-enum-varnames'?: string[];
  'x-soroban'?: 'contracttype' | 'contracterror';
  'x-soroban-type'?: string;
  'x-rust-name'?: string;
};

type Constant = { value: number | string; type: string; description: string };

type Spec = {
  components: { schemas: Record<string, Schema> };
  'x-quorum-constants': Record<string, Constant>;
};

const spec = parse(readFileSync(specPath, 'utf8')) as Spec;
const schemas = spec.components.schemas;

const rustName = (name: string) => schemas[name]?.['x-rust-name'] ?? name;

function refName(ref: string): string {
  return ref.replace('#/components/schemas/', '');
}

function rustType(prop: Schema, where: string): string {
  if (prop['x-soroban-type']) return prop['x-soroban-type'];
  if (prop.$ref) return rustName(refName(prop.$ref));
  if (prop.type === 'array' && prop.items) return `Vec<${rustType(prop.items, where)}>`;
  throw new Error(`${where}: cannot map to a soroban type, add x-soroban-type`);
}

function sorobanImports(source: string): string {
  const wanted = ['contracterror', 'contracttype', 'Address', 'Vec'].filter((n) =>
    new RegExp(`\\b${n}\\b`).test(source),
  );
  return `use soroban_sdk::{${wanted.join(', ')}};`;
}

function enumVariant(typeName: string, value: string): string {
  const schema = schemas[typeName];
  const index = schema?.enum?.indexOf(value) ?? -1;
  const name = schema?.['x-enum-varnames']?.[index];
  if (!name) throw new Error(`${value} is not a value of ${typeName}`);
  return name;
}

const isEnumConst = (c: Constant) => c.type in schemas;

function rustConstType(c: Constant): string {
  return c.type === 'str' ? '&str' : rustName(c.type);
}

function rustConstValue(c: Constant): string {
  if (c.type === 'str') return JSON.stringify(c.value);
  if (isEnumConst(c)) return `${rustName(c.type)}::${enumVariant(c.type, String(c.value))}`;
  return String(c.value);
}

function checkSpecAgreesWithConstants(): void {
  const constants = spec['x-quorum-constants'];
  const bps = schemas.RouterAssetConfig?.properties?.max_deviation_bps?.maximum;
  const maxItems = schemas.RouterAssetConfig?.properties?.sources?.maxItems;
  if (bps !== constants.BPS_SCALE?.value) throw new Error('max_deviation_bps maximum must equal BPS_SCALE');
  if (maxItems !== constants.MAX_SOURCES?.value) throw new Error('sources maxItems must equal MAX_SOURCES');
}

function emitRust(): string {
  const blocks: string[] = [];
  for (const [name, schema] of Object.entries(schemas)) {
    const kind = schema['x-soroban'] ?? (schema['x-rust'] === 'plain' ? 'plain' : undefined);
    if (!kind) continue;
    const ident = rustName(name);
    const names = schema['x-enum-varnames'];
    if (kind === 'contracterror') {
      if (!schema.enum || !names) throw new Error(`${name}: error enums need enum and x-enum-varnames`);
      const variants = names.map((n, i) => `    ${n} = ${schema.enum![i]},`).join('\n');
      blocks.push(
        `#[contracterror]\n#[derive(Copy, Clone, Debug, Eq, PartialEq)]\n#[repr(u32)]\npub enum ${ident} {\n${variants}\n}`,
      );
    } else if (kind === 'plain') {
      const variants = (schema['x-enum-varnames'] ?? []).map((n) => `    ${n},`).join('\n');
      blocks.push(`#[derive(Clone, Copy, Debug, Eq, PartialEq)]\npub enum ${ident} {\n${variants}\n}`);
    } else if (schema.type === 'string' && schema.enum) {
      if (!names || names.length !== schema.enum.length) throw new Error(`${name}: x-enum-varnames must match enum`);
      const variants = names.map((n) => `    ${n},`).join('\n');
      blocks.push(
        `#[contracttype]\n#[derive(Clone, Copy, Debug, Eq, PartialEq)]\npub enum ${ident} {\n${variants}\n}`,
      );
    } else if (schema.type === 'object' && schema.properties) {
      const required = new Set(schema.required ?? []);
      const fields = Object.entries(schema.properties)
        .map(([field, prop]) => {
          if (!required.has(field)) throw new Error(`${name}.${field}: soroban fields must be required`);
          return `    pub ${field}: ${rustType(prop, `${name}.${field}`)},`;
        })
        .join('\n');
      blocks.push(`#[contracttype]\n#[derive(Clone, Debug, Eq, PartialEq)]\npub struct ${ident} {\n${fields}\n}`);
    } else {
      throw new Error(`${name}: unsupported x-soroban schema shape`);
    }
  }
  const constants = Object.entries(spec['x-quorum-constants'])
    .map(([n, c]) => `pub const ${n}: ${rustConstType(c)} = ${rustConstValue(c)};`)
    .join('\n');
  const body = [constants, ...blocks].join('\n\n');
  return [
    '// @generated by scripts/codegen.ts from spec/quorum.openapi.yaml. Do not edit by hand.',
    '',
    sorobanImports(body),
    '',
    body,
    '',
  ].join('\n');
}

const upperSnake = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toUpperCase();

function emitTsConstants(): string {
  const enumTypes = new Set(
    Object.values(spec['x-quorum-constants']).filter(isEnumConst).map((c) => c.type),
  );
  const imports = [
    ...Object.keys(schemas).filter((n) => schemas[n]?.['x-subsets'] || schemas[n]?.['x-soroban']),
    ...enumTypes,
  ];
  const lines: string[] = [];
  for (const [n, c] of Object.entries(spec['x-quorum-constants'])) {
    lines.push(`/** ${c.description} */`);
    if (isEnumConst(c)) {
      lines.push(`export const ${n}: ${c.type} = ${c.type}.${upperSnake(enumVariant(c.type, String(c.value)))};`);
    } else {
      lines.push(`export const ${n} = ${JSON.stringify(c.value)};`);
    }
  }
  for (const [name, schema] of Object.entries(schemas)) {
    for (const [subset, values] of Object.entries(schema['x-subsets'] ?? {})) {
      for (const v of values) enumVariant(name, v);
      lines.push(
        `export const ${upperSnake(name)}_${subset.toUpperCase()}: readonly ${name}[] = ${JSON.stringify(values)};`,
      );
    }
  }
  for (const [name, schema] of Object.entries(schemas)) {
    const names = schema['x-enum-varnames'];
    if (!schema['x-soroban'] || schema.type !== 'string' || !schema.enum || !names) continue;
    const forward = schema.enum.map((v, i) => `${JSON.stringify(v)}: ${JSON.stringify(names[i])}`).join(', ');
    const backward = schema.enum.map((v, i) => `${JSON.stringify(names[i])}: ${JSON.stringify(v)}`).join(', ');
    lines.push(`/** On-chain variant name of each ${name} value. */`);
    lines.push(`export const ${upperSnake(name)}_VARIANT = { ${forward} } as const satisfies Record<${name}, string>;`);
    lines.push(`/** ${name} value of each on-chain variant name. */`);
    lines.push(`export const ${upperSnake(name)}_FROM_VARIANT = { ${backward} } as const satisfies Record<string, ${name}>;`);
  }
  const header = '// @generated by scripts/codegen.ts from spec/quorum.openapi.yaml. Do not edit by hand.';
  const importLine = imports.length
    ? `import { ${[...new Set(imports)].map((i) => (enumTypes.has(i) ? i : `type ${i}`)).join(', ')} } from './types.gen.js';`
    : '';
  return [header, '', importLine, '', ...lines, ''].join('\n');
}

async function emitTs(): Promise<void> {
  rmSync(tsOut, { recursive: true, force: true });
  await createClient({
    input: specPath,
    output: { path: tsOut },
    plugins: [{ name: '@hey-api/typescript', enums: 'javascript' }, 'zod'],
  });
  rmSync(join(tsOut, 'index.ts'), { force: true });
  const zodPath = join(tsOut, 'zod.gen.ts');
  writeFileSync(zodPath, readFileSync(zodPath, 'utf8').replaceAll('z.object(', 'z.strictObject('));
  writeFileSync(join(tsOut, 'constants.gen.ts'), emitTsConstants());
}

checkSpecAgreesWithConstants();
await emitTs();
mkdirSync(dirname(rustOut), { recursive: true });
writeFileSync(rustOut, emitRust());
console.log(`generated ${readdirSync(tsOut).join(', ')} and ${rustOut.replace(root + '/', '')}`);
