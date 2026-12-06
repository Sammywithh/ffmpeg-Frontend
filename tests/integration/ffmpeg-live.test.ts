import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inspectEngineStatus } from '@core/ffmpeg-resolver';
import { probeMediaFile } from '@core/ffprobe-parser';
import { DEFAULT_ENCODE_OPTIONS, cloneOptions } from '@shared/presets';
import type { JobProgress, JobStatusEvent } from '@shared/types';
import { JobRunner } from '../../src/main/job-runner';

let tmpDir = '';
let sampleMp4 = '';
let unicodeMp4 = '';
let longMp4 = '';
let systemFfmpeg = '';
let systemFfprobe = '';

function runSyncSpawn(bin: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { shell: false, stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(stderr || `Exit code ${code ?? -1}`));
    });
  });
}

async function runJobToCompletion(
  runner: JobRunner,
  jobId: string,
  inputPath: string,
  outputDir: string,
  options: ReturnType<typeof cloneOptions>,
  ffprobeBin: string
): Promise<{ status: JobStatusEvent; progressEvents: JobProgress[] }> {
  const mediaInfo = await probeMediaFile(ffprobeBin, inputPath);
  const progressEvents: JobProgress[] = [];
  let finalStatus: JobStatusEvent | null = null;

  const onProg = (ev: JobProgress) => {
    if (ev.jobId === jobId) progressEvents.push(ev);
  };
  const onStat = (ev: JobStatusEvent) => {
    if (ev.jobId === jobId && (ev.status === 'completed' || ev.status === 'failed' || ev.status === 'cancelled')) {
      finalStatus = ev;
    }
  };

  runner.on('progress', onProg);
  runner.on('status', onStat);

  const idlePromise = new Promise<void>((resolve) => {
    runner.once('idle', resolve);
  });

  const started = await runner.startQueue([
    { jobId, inputPath, outputDir, options, mediaInfo }
  ]);
  expect(started).toBe(true);
  await idlePromise;

  runner.off('progress', onProg);
  runner.off('status', onStat);

  if (!finalStatus) {
    throw new Error(`Job ${jobId} finished without terminal status event.`);
  }
  return { status: finalStatus, progressEvents };
}

beforeAll(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ffwb-live-'));
  const status = await inspectEngineStatus({
    binaryMode: 'auto',
    customFfmpegPath: '',
    customFfprobePath: ''
  });
  if (!status.ffmpegPath || !status.ffprobePath) {
    throw new Error('FFmpeg/FFprobe missing in test environment.');
  }
  systemFfmpeg = status.ffmpegPath;
  systemFfprobe = status.ffprobePath;

  // Warm up ffprobe once during setup so macOS XProtect/Rosetta cold-start does not consume per-test budgets.
  await runSyncSpawn(systemFfprobe, ['-version']);

  sampleMp4 = path.join(tmpDir, 'synthetic_2s.mp4');
  unicodeMp4 = path.join(tmpDir, 'clip über test 01.mp4');
  longMp4 = path.join(tmpDir, 'long_cancel.mp4');

  await runSyncSpawn(systemFfmpeg, [
    '-y',
    '-f',
    'lavfi',
    '-i',
    'testsrc=duration=2:size=640x360:rate=30',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:duration=2',
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    sampleMp4
  ]);

  await fs.copyFile(sampleMp4, unicodeMp4);

  await runSyncSpawn(systemFfmpeg, [
    '-y',
    '-f',
    'lavfi',
    '-i',
    'testsrc=duration=30:size=1280x720:rate=30',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:duration=30',
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    longMp4
  ]);
});

afterAll(async () => {
  if (tmpDir) {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

describe('Live FFmpeg & FFprobe Integration', () => {
  it('resolves both system and bundled binaries cleanly', async () => {
    const autoStatus = await inspectEngineStatus({
      binaryMode: 'auto',
      customFfmpegPath: '',
      customFfprobePath: ''
    });
    expect(autoStatus.ffmpegPath).toBeTruthy();
    expect(autoStatus.ffprobePath).toBeTruthy();
    expect(autoStatus.bundledAvailable).toBe(true);
    expect(autoStatus.ffmpegVersion).toBeTruthy();

    const bundledStatus = await inspectEngineStatus({
      binaryMode: 'bundled',
      customFfmpegPath: '',
      customFfprobePath: ''
    });
    expect(bundledStatus.ffmpegSource).toBe('bundled');
    expect(bundledStatus.ffprobeSource).toBe('bundled');
    expect(bundledStatus.ffmpegVersion).toBeTruthy();
  });

  it('probes synthetic MP4 streams accurately', async () => {
    const info = await probeMediaFile(systemFfprobe, sampleMp4);
    expect(info.hasVideo).toBe(true);
    expect(info.hasAudio).toBe(true);
    expect(info.duration).toBeGreaterThan(1.8);
    expect(info.duration).toBeLessThan(2.3);
    const vStream = info.streams.find((s) => s.codecType === 'video');
    expect(vStream?.width).toBe(640);
    expect(vStream?.height).toBe(360);
    expect(vStream?.fps).toBeCloseTo(30, 0);
  });

  it('transcodes Web MP4 with live progress and valid output', async () => {
    const outDir = path.join(tmpDir, 'out-mp4');
    const runner = new JobRunner(async () => systemFfmpeg);
    const opts = cloneOptions(DEFAULT_ENCODE_OPTIONS);
    opts.speedPreset = 'ultrafast';

    const { status, progressEvents } = await runJobToCompletion(
      runner,
      'live-mp4',
      sampleMp4,
      outDir,
      opts,
      systemFfprobe
    );

    expect(status.status).toBe('completed');
    expect(status.outputSizeBytes).toBeGreaterThan(1000);
    expect(progressEvents.length).toBeGreaterThan(0);
    expect(progressEvents.at(-1)?.percent).toBe(100);

    const probedOut = await probeMediaFile(systemFfprobe, status.outputPath);
    expect(probedOut.hasVideo).toBe(true);
    expect(probedOut.hasAudio).toBe(true);
  });

  it('applies trim and scale filters accurately', async () => {
    const outDir = path.join(tmpDir, 'out-trim');
    const runner = new JobRunner(async () => systemFfmpeg);
    const opts = cloneOptions(DEFAULT_ENCODE_OPTIONS);
    opts.speedPreset = 'ultrafast';
    opts.trimEnabled = true;
    opts.trimStartSec = 0.5;
    opts.trimEndSec = 1.5;
    opts.accurateSeek = true;
    opts.scalePreset = 'custom';
    opts.customWidth = 320;
    opts.customHeight = 180;

    const { status } = await runJobToCompletion(
      runner,
      'live-trim',
      sampleMp4,
      outDir,
      opts,
      systemFfprobe
    );

    expect(status.status).toBe('completed');
    const probed = await probeMediaFile(systemFfprobe, status.outputPath);
    expect(probed.duration).toBeGreaterThan(0.8);
    expect(probed.duration).toBeLessThan(1.3);
    const vStream = probed.streams.find((s) => s.codecType === 'video');
    expect(vStream?.width).toBe(320);
    expect(vStream?.height).toBe(180);
  });

  it('remuxes to MKV via stream copy and extracts lossless FLAC audio', async () => {
    const outDir = path.join(tmpDir, 'out-remux');
    const runner = new JobRunner(async () => systemFfmpeg);

    const remuxOpts = cloneOptions(DEFAULT_ENCODE_OPTIONS);
    remuxOpts.container = 'mkv';
    remuxOpts.videoMode = 'copy';
    remuxOpts.audioMode = 'copy';

    const remuxRes = await runJobToCompletion(
      runner,
      'live-remux',
      sampleMp4,
      outDir,
      remuxOpts,
      systemFfprobe
    );
    expect(remuxRes.status.status).toBe('completed');
    const remuxProbed = await probeMediaFile(systemFfprobe, remuxRes.status.outputPath);
    expect(remuxProbed.hasVideo).toBe(true);
    expect(remuxProbed.hasAudio).toBe(true);

    const flacOpts = cloneOptions(DEFAULT_ENCODE_OPTIONS);
    flacOpts.container = 'flac';
    flacOpts.videoMode = 'none';
    flacOpts.audioMode = 'encode';
    flacOpts.audioCodec = 'flac';

    const flacRes = await runJobToCompletion(
      runner,
      'live-flac',
      sampleMp4,
      outDir,
      flacOpts,
      systemFfprobe
    );
    expect(flacRes.status.status).toBe('completed');
    const flacProbed = await probeMediaFile(systemFfprobe, flacRes.status.outputPath);
    expect(flacProbed.hasVideo).toBe(false);
    expect(flacProbed.hasAudio).toBe(true);
  });

  it('handles spaces and Unicode filenames safely without shell interpolation', async () => {
    const outDir = path.join(tmpDir, 'out unicode');
    const runner = new JobRunner(async () => systemFfmpeg);
    const opts = cloneOptions(DEFAULT_ENCODE_OPTIONS);
    opts.speedPreset = 'ultrafast';

    const { status } = await runJobToCompletion(
      runner,
      'live-unicode',
      unicodeMp4,
      outDir,
      opts,
      systemFfprobe
    );
    expect(status.status).toBe('completed');
    const stat = await fs.stat(status.outputPath);
    expect(stat.size).toBeGreaterThan(1000);
  });

  it('cancels an active transcode cleanly and removes partial output', async () => {
    const outDir = path.join(tmpDir, 'out-cancel');
    const runner = new JobRunner(async () => systemFfmpeg);
    const opts = cloneOptions(DEFAULT_ENCODE_OPTIONS);
    opts.speedPreset = 'slow';

    const mediaInfo = await probeMediaFile(systemFfprobe, longMp4);
    let terminalStatus: JobStatusEvent | null = null;
    runner.on('status', (ev) => {
      if (ev.jobId === 'live-cancel' && ev.status !== 'running') {
        terminalStatus = ev;
      }
    });

    const idlePromise = new Promise<void>((resolve) => {
      runner.once('idle', resolve);
    });

    await runner.startQueue([
      { jobId: 'live-cancel', inputPath: longMp4, outputDir: outDir, options: opts, mediaInfo }
    ]);

    await new Promise((r) => setTimeout(r, 400));
    await runner.cancelAll();
    await idlePromise;

    expect(terminalStatus).not.toBeNull();
    expect(terminalStatus!.status).toBe('cancelled');

    const partialExists = await fs
      .access(terminalStatus!.outputPath)
      .then(() => true)
      .catch(() => false);
    expect(partialExists).toBe(false);
  });
});
