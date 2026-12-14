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
  const contract = schema['x-soroban'];
  const variants = enumVariants(name);
  if (contract === 'contracterror') {
    const body = variants.map((v) => `    ${v.variant} = ${v.value},`).join('\n');
    return [
      '#[cfg_attr(feature = "soroban", soroban_sdk::contracterror)]',
      '#[derive(Copy, Clone, Debug, Eq, PartialEq)]',
      '#[repr(u32)]',
      `pub enum ${ident} {\n${body}\n}`,
    ].join('\n');
  }
  const body = variants
    .map((v) => `    #[cfg_attr(feature = "serde", serde(rename = ${JSON.stringify(v.value)}))]\n    ${v.variant},`)
    .join('\n');
  return [
    ...(contract === 'contracttype' ? ['#[cfg_attr(feature = "soroban", soroban_sdk::contracttype)]'] : []),
    '#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]',
    '#[derive(Clone, Copy, Debug, Eq, PartialEq)]',
    `pub enum ${ident} {\n${body}\n}`,
  ].join('\n');
}

function isNullable(prop: Schema): prop is Schema & { oneOf: [Schema, Schema] } {
  return prop.oneOf?.length === 2 && prop.oneOf.some((s) => s.type === 'null');
}

function refType(ref: string): string {
  const target = schemas[refName(ref)];
  if (target?.type === 'string' && !target.enum) return 'String';
  return rustName(refName(ref));
}

function serdeType(prop: Schema, where: string): string {
  if (prop['x-rust-type']) return prop['x-rust-type'];
  if (isNullable(prop)) return `Option<${serdeType(prop.oneOf.find((s) => s.type !== 'null')!, where)}>`;
  if (prop.$ref) return refType(prop.$ref);
  if (prop.type === 'array' && prop.items) return `Vec<${serdeType(prop.items, where)}>`;
  if (prop.type === 'string') return 'String';
  if (prop.type === 'boolean') return 'bool';
  if (prop.type === 'integer') throw new Error(`${where}: integers need x-rust-type`);
  throw new Error(`${where}: cannot map to a rust type`);
}

function serdeStruct(name: string, schema: Schema): string {
  const { properties, required } = objectProperties(schema);
  const fields = Object.entries(properties).map(([field, prop]) => {
    const where = `${name}.${field}`;
    const type = serdeType(prop, where);
    if (required.has(field)) return `    pub ${field}: ${type},`;
    const optional = type.startsWith('Option<') ? type : `Option<${type}>`;
    return `    #[serde(default, skip_serializing_if = "Option::is_none")]\n    pub ${field}: ${optional},`;
  });
  return [
    '#[derive(Clone, Debug, Eq, PartialEq, serde::Serialize, serde::Deserialize)]',
    '#[serde(deny_unknown_fields)]',
    `pub struct ${rustName(name)} {\n${fields.join('\n')}\n}`,
  ].join('\n');
}

function contractType(prop: Schema, where: string): string {
  if (prop['x-rust-type']) return prop['x-rust-type'];
  if (prop.$ref) return rustName(refName(prop.$ref));
  if (prop.type === 'array' && prop.items) return `Vec<${contractType(prop.items, where)}>`;
  throw new Error(`${where}: cannot map to a soroban type, add x-rust-type`);
}

function contractStruct(name: string, schema: Schema): string {
  const { properties, required } = objectProperties(schema);
  const fields = Object.entries(properties).map(([field, prop]) => {
    if (!required.has(field)) throw new Error(`${name}.${field}: soroban fields must be required`);
    return `    pub ${field}: ${contractType(prop, `${name}.${field}`)},`;
  });
  return [
    '#[soroban_sdk::contracttype]',
    '#[derive(Clone, Debug, Eq, PartialEq)]',
    `pub struct ${rustName(name)} {\n${fields.join('\n')}\n}`,
  ].join('\n');
}

function gated(feature: string, module: string, imports: string, blocks: string[]): string {
  if (blocks.length === 0) return '';
  return [
    `#[cfg(feature = "${feature}")]`,
    `mod ${module} {`,
    '    use super::*;',
    `    ${imports}`,
    '',
    blocks.join('\n\n').replace(/^(?=.)/gm, '    '),
    '}',
    '',
    `#[cfg(feature = "${feature}")]`,
    `pub use ${module}::*;`,
  ].join('\n');
}

const emitsEnum = (s: Schema) =>
  s['x-soroban'] === 'contracterror' || (isStringEnum(s) && (s['x-rust'] === 'enum' || s['x-soroban'] !== undefined));
const emitsDto = (s: Schema) => s['x-rust'] === 'serde' && !isStringEnum(s);
const emitsContractStruct = (s: Schema) => s['x-soroban'] === 'contracttype' && s.type === 'object';

const blocksFor = (keep: (s: Schema) => boolean, emit: (name: string, s: Schema) => string): string[] =>
  Object.entries(schemas)
    .filter(([, schema]) => keep(schema))
    .map(([name, schema]) => emit(name, schema));

export function emitRust(): string {
  const sections = [
    Object.entries(constants)
      .map(([name, c]) => constantLine(name, c))
      .join('\n'),
    blocksFor(emitsEnum, enumBlock).join('\n\n'),
    gated('serde', 'dto', 'use alloc::{string::String, vec::Vec};', blocksFor(emitsDto, serdeStruct)),
    gated('soroban', 'contract', 'use soroban_sdk::{Address, Vec};', blocksFor(emitsContractStruct, contractStruct)),
  ].filter(Boolean);
  return `// ${GENERATED_HEADER}\n\n${sections.join('\n\n')}\n`.replace(/\n{3,}/g, '\n\n');
}
