import {
  GENERATED_HEADER,
  constants,
  enumVariant,
  enumVariants,
  isStringEnum,
  objectProperties,
  refName,
  rustName,
  schemas,
  type Constant,
  type Schema,
} from './spec.js';

const isEnumConstant = (c: Constant) => c.type in schemas;

function constantLine(name: string, c: Constant): string {
  if (c.type === 'str') return `pub const ${name}: &str = ${JSON.stringify(c.value)};`;
  if (isEnumConstant(c)) {
    return `pub const ${name}: ${rustName(c.type)} = ${rustName(c.type)}::${enumVariant(c.type, String(c.value))};`;
  }
  return `pub const ${name}: ${c.type} = ${c.value};`;
}

function enumBlock(name: string, schema: Schema): string {
  const ident = rustName(name);
  const variants = enumVariants(name);
  if (schema['x-soroban'] === 'contracterror') {
    const body = variants.map((v) => `    ${v.variant} = ${v.value},`).join('\n');
    return `#[soroban_sdk::contracterror]\n#[derive(Copy, Clone, Debug, Eq, PartialEq)]\n#[repr(u32)]\npub enum ${ident} {\n${body}\n}`;
  }
  const body = variants.map((v) => `    ${v.variant},`).join('\n');
  const attribute = schema['x-soroban'] ? '#[soroban_sdk::contracttype]\n' : '';
  return `${attribute}#[derive(Clone, Copy, Debug, Eq, PartialEq)]\npub enum ${ident} {\n${body}\n}`;
}

function fieldType(prop: Schema, where: string): string {
  if (prop['x-rust-type']) return prop['x-rust-type'];
  if (prop.$ref) return rustName(refName(prop.$ref));
  if (prop.type === 'array' && prop.items) return `Vec<${fieldType(prop.items, where)}>`;
  throw new Error(`${where}: cannot map to a soroban type, add x-rust-type`);
}

function structBlock(name: string, schema: Schema): string {
  const { properties, required } = objectProperties(schema);
  const fields = Object.entries(properties).map(([field, prop]) => {
    if (!required.has(field)) throw new Error(`${name}.${field}: soroban fields must be required`);
    return `    pub ${field}: ${fieldType(prop, `${name}.${field}`)},`;
  });
  return `#[soroban_sdk::contracttype]\n#[derive(Clone, Debug, Eq, PartialEq)]\npub struct ${rustName(name)} {\n${fields.join('\n')}\n}`;
}

const emitsEnum = (s: Schema) => isStringEnum(s) && (s['x-rust'] === 'enum' || s['x-soroban'] !== undefined);
const emitsStruct = (s: Schema) => s['x-soroban'] === 'contracttype' && s.type === 'object';

const blocksFor = (keep: (s: Schema) => boolean, emit: (name: string, s: Schema) => string): string[] =>
  Object.entries(schemas)
    .filter(([, schema]) => keep(schema))
    .map(([name, schema]) => emit(name, schema));

export function emitRust(): string {
  const errors = Object.entries(schemas)
    .filter(([, s]) => s['x-soroban'] === 'contracterror')
    .map(([name, s]) => enumBlock(name, s));
  const sections = [
    'use soroban_sdk::{Address, Vec};',
    Object.entries(constants).map(([name, c]) => constantLine(name, c)).join('\n'),
    [...blocksFor(emitsEnum, enumBlock), ...errors].join('\n\n'),
    blocksFor(emitsStruct, structBlock).join('\n\n'),
  ];
  return `// ${GENERATED_HEADER}\n\n${sections.join('\n\n')}\n`;
}
