import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { emitRust } from './rust.js';
import { checkSpecAgreesWithConstants, root } from './spec.js';
import { emitTypescript } from './typescript.js';

const rustOut = join(root, 'crates/types/src/generated.rs');

checkSpecAgreesWithConstants();
await emitTypescript();
mkdirSync(dirname(rustOut), { recursive: true });
writeFileSync(rustOut, emitRust());
