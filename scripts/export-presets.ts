import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadRegistry, renderPresets } from '../packages/core/src/index.js';

const out = fileURLToPath(new URL('../crates/testkit/presets.json', import.meta.url));
writeFileSync(out, renderPresets(loadRegistry()));
console.log(`wrote ${out}`);
