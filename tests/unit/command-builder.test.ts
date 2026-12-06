import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildFfmpegCommand,
  calculateTargetVideoBitrateKbps,
  computeOutputPath,
  formatCommandLine,
  getEffectiveDurationSec,
  tokenizeExtraArgs
} from '@core/command-builder';
import { DEFAULT_ENCODE_OPTIONS, cloneOptions } from '@shared/presets';
import type { MediaInfo } from '@shared/types';

const SAMPLE_MEDIA: MediaInfo = {
  filePath: '/media/sample video (1).mp4',
  fileName: 'sample video (1).mp4',
  fileSize: 40_000_000,
  formatName: 'mov,mp4,m4a,3gp,3g2,mj2',
  formatLongName: 'QuickTime / MOV',
  duration: 120,
  bitrate: 2_600_000,
  hasVideo: true,
  hasAudio: true,
  hasSubtitles: true,
  streams: [
    { index: 0, codecType: 'video', codecName: 'h264', width: 1920, height: 1080, fps: 30 },
    { index: 1, codecType: 'audio', codecName: 'aac', sampleRate: 48000, channels: 2 },
    { index: 2, codecType: 'subtitle', codecName: 'mov_text', language: 'eng' }
  ]
};

describe('tokenizeExtraArgs', () => {
  it('parses valid quoted and unquoted arguments safely', () => {
    const res = tokenizeExtraArgs('-metadata title="My Film" -threads 4 -tune \'film\'');
    expect(res).toEqual({
      ok: true,
      tokens: ['-metadata', 'title=My Film', '-threads', '4', '-tune', 'film']
    });
  });

  it('rejects shell metacharacters, newlines, and unclosed quotes', () => {
    expect(tokenizeExtraArgs('-threads 4; rm -rf /').ok).toBe(false);
    expect(tokenizeExtraArgs('-threads 4 | cat').ok).toBe(false);
    expect(tokenizeExtraArgs('-threads 4\n-y').ok).toBe(false);
    expect(tokenizeExtraArgs('-metadata title="unclosed').ok).toBe(false);
    expect(tokenizeExtraArgs('$(whoami)').ok).toBe(false);
  });
});

describe('computeOutputPath', () => {
  it('appends suffix and swaps extension', () => {
    const out = computeOutputPath('/videos/clip.mov', {
      container: 'mp4',
      outputSuffix: '_web'
    });
    expect(out).toBe(path.join('/videos', 'clip_web.mp4'));
  });

  it('prevents input/output collision when suffix is sanitized or matches source', () => {
    const out = computeOutputPath('/videos/clip_converted.mp4', {
      container: 'mp4',
      outputSuffix: ''
    });
    expect(out).toBe(path.join('/videos', 'clip_converted_out.mp4'));
  });

  it('uses custom output directory when provided', () => {
    const out = computeOutputPath('/videos/clip.mp4', { container: 'mkv', outputSuffix: '_x' }, '/exports');
    expect(out).toBe(path.join('/exports', 'clip_x.mkv'));
  });
});

describe('calculateTargetVideoBitrateKbps & effective duration', () => {
  it('computes trimmed duration accurately', () => {
    expect(
      getEffectiveDurationSec(
        { trimEnabled: true, trimStartSec: 10, trimEndSec: 55.5 },
        120
      )
    ).toBe(45.5);
  });

  it('calculates safe target bitrate above floor', () => {
    const kbps = calculateTargetVideoBitrateKbps(8, 60, 96, true);
    expect(kbps).toBeGreaterThan(800);
    expect(kbps).toBeLessThan(1100);
  });
});

describe('buildFfmpegCommand', () => {
  it('builds deterministic default H.264 MP4 command', () => {
    const opts = cloneOptions(DEFAULT_ENCODE_OPTIONS);
    const out = '/out/sample_converted.mp4';
    const res = buildFfmpegCommand(SAMPLE_MEDIA.filePath, out, opts, SAMPLE_MEDIA);

    expect(res.error).toBeUndefined();
    expect(res.args).toContain('-progress');
    expect(res.args).toContain('pipe:1');
    expect(res.args).toContain('-c:v');
    expect(res.args).toContain('libx264');
    expect(res.args).toContain('-crf');
    expect(res.args).toContain('22');
    expect(res.args).toContain('-movflags');
    expect(res.args).toContain('+faststart');
    expect(res.args.at(-1)).toBe(out);
    expect(res.displayArgs).not.toContain('pipe:1');
  });

  it('maps SVT-AV1 numeric preset and Opus audio', () => {
    const opts = cloneOptions(DEFAULT_ENCODE_OPTIONS);
    opts.container = 'mkv';
    opts.videoCodec = 'libsvtav1';
    opts.speedPreset = 'slow';
    opts.audioCodec = 'libopus';
    const res = buildFfmpegCommand(SAMPLE_MEDIA.filePath, '/out/a.mkv', opts, SAMPLE_MEDIA);
    const presetIdx = res.args.indexOf('-preset');
    expect(presetIdx).toBeGreaterThan(-1);
    expect(res.args[presetIdx + 1]).toBe('4');
    expect(res.args).toContain('libopus');
  });

  it('configures NVENC, VAAPI, VideoToolbox, QSV, and AMF flags properly', () => {
    const base = cloneOptions(DEFAULT_ENCODE_OPTIONS);

    const nvenc = buildFfmpegCommand(
      '/in.mp4',
      '/out.mp4',
      { ...base, videoCodec: 'h264_nvenc', speedPreset: 'fast' },
      SAMPLE_MEDIA
    );
    expect(nvenc.args).toContain('-cq');
    expect(nvenc.args).toContain('p3');

    const vaapi = buildFfmpegCommand(
      '/in.mp4',
      '/out.mp4',
      { ...base, videoCodec: 'h264_vaapi', scalePreset: '720p' },
      SAMPLE_MEDIA
    );
    expect(vaapi.args).toContain('-vaapi_device');
    expect(vaapi.args).toContain('/dev/dri/renderD128');
    expect(vaapi.args).toContain('-qp');
    expect(vaapi.args.join(' ')).toContain('scale=-2:720,format=nv12,hwupload');

    const vt = buildFfmpegCommand(
      '/in.mp4',
      '/out.mp4',
      { ...base, videoCodec: 'hevc_videotoolbox', crf: 20 },
      SAMPLE_MEDIA
    );
    expect(vt.args).toContain('-q:v');

    const qsv = buildFfmpegCommand(
      '/in.mp4',
      '/out.mp4',
      { ...base, videoCodec: 'h264_qsv' },
      SAMPLE_MEDIA
    );
    expect(qsv.args).toContain('-global_quality');

    const amf = buildFfmpegCommand(
      '/in.mp4',
      '/out.mp4',
      { ...base, videoCodec: 'h264_amf', crf: 24 },
      SAMPLE_MEDIA
    );
    expect(amf.args).toContain('-qp_i');
  });

  it('places -ss before -i for fast seek and after -i for accurate seek', () => {
    const fast = cloneOptions(DEFAULT_ENCODE_OPTIONS);
    fast.trimEnabled = true;
    fast.trimStartSec = 5;
    fast.trimEndSec = 15;
    fast.accurateSeek = false;
    const fastRes = buildFfmpegCommand('/in.mp4', '/out.mp4', fast, SAMPLE_MEDIA);
    expect(fastRes.args.indexOf('-ss')).toBeLessThan(fastRes.args.indexOf('-i'));
    expect(fastRes.args).toContain('-t');
    expect(fastRes.args[fastRes.args.indexOf('-t') + 1]).toBe('10.000');

    const acc = { ...fast, accurateSeek: true };
    const accRes = buildFfmpegCommand('/in.mp4', '/out.mp4', acc, SAMPLE_MEDIA);
    expect(accRes.args.indexOf('-ss')).toBeGreaterThan(accRes.args.indexOf('-i'));
  });

  it('builds two-stage palettegen filter_complex for GIF and disables audio', () => {
    const opts = cloneOptions(DEFAULT_ENCODE_OPTIONS);
    opts.container = 'gif';
    opts.videoCodec = 'gif';
    opts.scalePreset = '480p';
    opts.fps = 15;
    const res = buildFfmpegCommand('/in.mp4', '/out.gif', opts, SAMPLE_MEDIA);
    expect(res.args).toContain('-filter_complex');
    expect(res.args.join(' ')).toContain('palettegen');
    expect(res.args).toContain('-an');
  });

  it('rejects identical input and output paths', () => {
    const opts = cloneOptions(DEFAULT_ENCODE_OPTIONS);
    const res = buildFfmpegCommand('/same/video.mp4', '/same/video.mp4', opts, SAMPLE_MEDIA);
    expect(res.error).toBeDefined();
  });

  it('quotes spaces cleanly in display formatting', () => {
    const line = formatCommandLine('/usr/bin/ffmpeg', ['-i', '/my files/a b.mp4', '/out/x.mp4']);
    expect(line).toBe('/usr/bin/ffmpeg -i "/my files/a b.mp4" /out/x.mp4');
  });
});
