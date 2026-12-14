#!/usr/bin/env node
import { serve } from '@hono/node-server';
import { handler } from './handler.js';

const port = Number(process.env['PORT'] || 3333);

serve({ fetch: handler, port }, () => {
  console.log(`price-quorum mcp listening on http://localhost:${port}/mcp`);
});
