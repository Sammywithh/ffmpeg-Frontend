import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  inspectEngineStatus,
  parseEncodersOutput,
  parseFfmpegVersion,
  parseHwaccelsOutput,
  resolveAsarUnpacked,
  resolveSingleBinary,
  type ResolverDeps
} from '@core/ffmpeg-resolver';

function createMockDeps(overrides: Partial<ResolverDeps> = {}): ResolverDeps {
  return {
    platform: 'linux',
    env: { PATH: '/usr/bin:/usr/local/bin' },
    existsSync: () => false,
    isExecutable: () => false,
    getBundledFfmpeg: () => '/app/resources/app.asar.unpacked/node_modules/ffmpeg-static/ffmpeg',
    getBundledFfprobe: () => '/app/resources/app.asar.unpacked/node_modules/ffprobe-static/ffprobe',
    runCommand: async () => ({ stdout: '', stderr: '', code: 0 }),
    ...overrides
  };
}

describe('resolveAsarUnpacked', () => {
  it('rewrites app.asar path segments across POSIX and Windows', () => {
    expect(resolveAsarUnpacked('/opt/app/resources/app.asar/node_modules/ffmpeg-static/ffmpeg')).toBe(
      '/opt/app/resources/app.asar.unpacked/node_modules/ffmpeg-static/ffmpeg'
    );
    expect(resolveAsarUnpacked('C:\\Program Files\\App\\resources\\app.asar\\bin\\ffmpeg.exe')).toBe(
      'C:\\Program Files\\App\\resources\\app.asar.unpacked\\bin\\ffmpeg.exe'
    );
  });
});

describe('resolveSingleBinary', () => {
  it('prefers system binary in auto mode when available, otherwise falls back to bundled', () => {
    const sysPath = path.join('/usr/bin', 'ffmpeg');
    const bundledPath = '/app/resources/app.asar.unpacked/node_modules/ffmpeg-static/ffmpeg';

    const withSystem = resolveSingleBinary(
      'ffmpeg',
      'auto',
      '',
      createMockDeps({
        isExecutable: (p) => p === sysPath || p === bundledPath
      })
    );
    expect(withSystem.source).toBe('system');
    expect(withSystem.path).toBe(sysPath);

    const bundledFallback = resolveSingleBinary(
      'ffmpeg',
      'auto',
      '',
      createMockDeps({
        isExecutable: (p) => p === bundledPath
      })
    );
    expect(bundledFallback.source).toBe('bundled');
    expect(bundledFallback.path).toBe(bundledPath);
  });

  it('respects explicit system, bundled, and custom modes', () => {
    const sysPath = path.join('/usr/bin', 'ffmpeg');
    const bundledPath = '/app/resources/app.asar.unpacked/node_modules/ffmpeg-static/ffmpeg';
    const customPath = '/opt/custom/ffmpeg';
    const deps = createMockDeps({
      isExecutable: (p) => p === sysPath || p === bundledPath || p === customPath
    });

    expect(resolveSingleBinary('ffmpeg', 'bundled', customPath, deps).source).toBe('bundled');
    expect(resolveSingleBinary('ffmpeg', 'system', customPath, deps).source).toBe('system');
    expect(resolveSingleBinary('ffmpeg', 'custom', customPath, deps)).toMatchObject({
      source: 'custom',
      path: customPath
    });
  });
});

describe('capability output parsing & inspection', () => {
  it('extracts version, encoders, and hwaccels', () => {
    expect(parseFfmpegVersion('ffmpeg version 8.0.1-ubuntu Copyright (c) 2000-2025')).toBe(
      '8.0.1-ubuntu'
    );

    const encoders = parseEncodersOutput(
      [
        'Encoders:',
        ' V..... libx264              libx264 H.264 / AVC',
        ' V....D h264_nvenc           NVIDIA NVENC H.264 encoder',
        ' V....D h264_vaapi           H.264/AVC (VAAPI)',
        ' A....D aac                  AAC (Advanced Audio Coding)'
      ].join('\n')
    );
    expect(encoders).toEqual(['libx264', 'h264_nvenc', 'h264_vaapi', 'aac']);

    const hwaccels = parseHwaccelsOutput(
      'Hardware acceleration methods:\ncuda\nvaapi\n\n'
    );
    expect(hwaccels).toEqual(['cuda', 'vaapi']);
  });

  it('filters out vaapi encoders when /dev/dri/renderD128 is absent on Linux', async () => {
    const sysPath = path.join('/usr/bin', 'ffmpeg');
    const deps = createMockDeps({
      isExecutable: (p) => p === sysPath,
      existsSync: () => false,
      runCommand: async (_bin, args) => {
        if (args.includes('-version')) {
          return { stdout: 'ffmpeg version 8.0.1', stderr: '', code: 0 };
        }
        if (args.includes('-encoders')) {
          return {
            stdout: ' V....D h264_nvenc  NVENC\n V....D h264_vaapi  VAAPI\n',
            stderr: '',
            code: 0
          };
        }
        return { stdout: 'Hardware acceleration methods:\ncuda\n', stderr: '', code: 0 };
      }
    });

    const status = await inspectEngineStatus(
      { binaryMode: 'auto', customFfmpegPath: '', customFfprobePath: '' },
      deps
    );
    expect(status.hardwareEncoders).toEqual(['h264_nvenc']);
  });
});
