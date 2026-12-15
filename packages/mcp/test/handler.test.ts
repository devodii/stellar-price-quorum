import { Network, Scenario } from '@stellar-price-quorum/types';
import { describe, expect, it } from 'vitest';
import { buildQuorumConfig, handler, renderTestTemplate } from '../src/handler.js';

async function rpc(method: string, params?: unknown) {
  const response = await handler(
    new Request('http://localhost/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    }),
  );
  const text = await response.text();
  const data = text.startsWith('event:') ? text.split('\n').find((l) => l.startsWith('data:'))!.slice(5) : text;
  return JSON.parse(data) as { result?: any; error?: unknown };
}

const call = (name: string, args: unknown) => rpc('tools/call', { name, arguments: args });

describe('mcp handler', () => {
  it('lists the six tools', async () => {
    const { result } = await rpc('tools/list');
    expect(result.tools.map((t: { name: string }) => t.name).sort()).toEqual([
      'get_price',
      'list_feeds',
      'mock_set',
      'router_config',
      'snapshot',
      'test_template',
    ]);
  });

  it('list_feeds returns only verified oracles that serve the asset', async () => {
    const { result } = await call('list_feeds', { asset: 'XLM', network: Network.MAINNET });
    const ids = result.structuredContent.feeds.map((f: { id: string }) => f.id);
    expect(ids).toContain('reflector-cex');
    expect(ids).toContain('redstone');
    expect(ids).not.toContain('reflector-fx');
  });

  it('router_config returns a quorum.yaml built from the registry', async () => {
    const { result } = await call('router_config', { assets: ['XLM'], network: Network.MAINNET });
    expect(result.structuredContent.yaml).toContain('reflector-cex');
    expect(result.structuredContent.yaml).toContain('min_sources: 2');
  });

  it('test_template returns rust for each scenario', async () => {
    const { result } = await call('test_template', {
      scenarios: [Scenario.STALE, Scenario.BROKEN],
      oracle_arg_name: 'feed',
    });
    expect(result.structuredContent.code).toContain('feed.stale_by');
    expect(result.structuredContent.code).toContain('feed.set_broken(true)');
  });

  it('rejects input that does not match the schema', async () => {
    const response = await call('get_price', { asset: 'XLM' });
    expect(response.error ?? response.result?.isError).toBeTruthy();
  });

  it('mock_set refuses without a secret key', async () => {
    const saved = process.env['QUORUM_SECRET_KEY'];
    delete process.env['QUORUM_SECRET_KEY'];
    const { result } = await call('mock_set', { mock_address: `C${'A'.repeat(55)}`, asset: 'XLM', price: '0.1' });
    if (saved !== undefined) process.env['QUORUM_SECRET_KEY'] = saved;
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('QUORUM_SECRET_KEY');
  });
});

describe('templates and configs', () => {
  it('deduplicates scenarios', () => {
    const code = renderTestTemplate([Scenario.ZERO, Scenario.ZERO], 'oracle');
    expect(code.match(/#\[test\]/g)).toHaveLength(1);
  });

  it('refuses assets no verified oracle serves', () => {
    expect(() => buildQuorumConfig({ assets: ['NOPE'], network: Network.MAINNET })).toThrow(/no verified oracle/);
  });

  it('lowers min sources to the number of oracles available', () => {
    const config = buildQuorumConfig({ assets: ['BTC'], network: Network.MAINNET, min_sources: 5 });
    expect(config.assets['BTC']?.min_sources).toBe(config.assets['BTC']?.sources.length);
  });
});
