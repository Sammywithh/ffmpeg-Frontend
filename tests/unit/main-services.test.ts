import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  MediaRegistry,
  createMediaResponse,
  parseHttpByteRange
} from '../../src/main/media-protocol';
import { SettingsStore } from '../../src/main/settings-store';
import { DEFAULT_ENCODE_OPTIONS, cloneOptions } from '@shared/presets';

let tmpDir = '';

beforeAll(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ffwb-main-test-'));
});

afterAll(async () => {
  if (tmpDir) {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

describe('MediaRegistry & HTTP Range streaming', () => {
  it('parses valid, open-ended, suffix, and invalid byte ranges', () => {
    expect(parseHttpByteRange('bytes=0-99', 1000)).toEqual({ start: 0, end: 99 });
    expect(parseHttpByteRange('bytes=500-', 1000)).toEqual({ start: 500, end: 999 });
    expect(parseHttpByteRange('bytes=-200', 1000)).toEqual({ start: 800, end: 999 });
    expect(parseHttpByteRange('bytes=1200-1500', 1000)).toBe('invalid');
    expect(parseHttpByteRange('bytes=200-100', 1000)).toBe('invalid');
    expect(parseHttpByteRange(null, 1000)).toBeNull();
  });

  it('denies unallowlisted tokens with 403 and streams allowlisted files with 206 Range', async () => {
    const sampleFile = path.join(tmpDir, 'sample.mp4');
    await fs.writeFile(sampleFile, Buffer.from('0123456789abcdef'));

    const registry = new MediaRegistry();
    const token = registry.registerInputFile(sampleFile);

    const denied = await createMediaResponse(new Request('media://unknown-token'), registry);
    expect(denied.status).toBe(403);

    const partial = await createMediaResponse(
      new Request(`media://${token}`, { headers: { range: 'bytes=4-9' } }),
      registry
    );
    expect(partial.status).toBe(206);
    expect(partial.headers.get('content-range')).toBe('bytes 4-9/16');
    expect(await partial.text()).toBe('456789');
  });
});

describe('SettingsStore', () => {
  it('persists settings and custom presets atomically and recovers from corrupt JSON', async () => {
    const cfgPath = path.join(tmpDir, 'config.json');
    const store = new SettingsStore(cfgPath);
    const updated = await store.updateSettings({ binaryMode: 'bundled', language: 'de', theme: 'dark' });
    expect(updated.binaryMode).toBe('bundled');
    expect(updated.language).toBe('de');

    const presetsAfterSave = await store.saveCustomPreset({
      id: 'custom-1',
      name: 'My Archive Profile',
      description: 'Test profile',
      category: 'custom',
      options: { ...cloneOptions(DEFAULT_ENCODE_OPTIONS), crf: 18 }
    });
    expect(presetsAfterSave.some((p) => p.id === 'custom-1' && !p.builtIn)).toBe(true);

    // Reload from disk with a new store instance
    const reloaded = new SettingsStore(cfgPath);
    expect((await reloaded.getSettings()).theme).toBe('dark');
    expect((await reloaded.getPresets()).some((p) => p.id === 'custom-1')).toBe(true);

    // Corrupt file should gracefully reset to defaults instead of throwing
    const badPath = path.join(tmpDir, 'corrupt.json');
    await fs.writeFile(badPath, '{not-valid-json', 'utf8');
    const badStore = new SettingsStore(badPath);
    expect((await badStore.getSettings()).binaryMode).toBe('auto');
  });
});
