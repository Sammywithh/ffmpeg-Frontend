import fs from 'node:fs/promises';
import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import {
  buildFfmpegCommand,
  computeOutputPath,
  formatCommandLine
} from '@core/command-builder';
import { inspectEngineStatus } from '@core/ffmpeg-resolver';
import { probeMediaFile } from '@core/ffprobe-parser';
import type {
  AppInfo,
  AppSettings,
  CommandPreviewResult,
  EncodeOptions,
  EngineStatus,
  MediaInfo,
  Preset,
  QueueStartJobInput
} from '@shared/types';
import { JobRunner } from './job-runner';
import { MediaRegistry } from './media-protocol';
import { SettingsStore } from './settings-store';

const MEDIA_EXTENSIONS = [
  'mp4',
  'mkv',
  'mov',
  'webm',
  'avi',
  'm4v',
  'ts',
  'mts',
  'flv',
  'wmv',
  'mp3',
  'wav',
  'flac',
  'aac',
  'm4a',
  'ogg',
  'opus',
  'gif',
  'webp'
];

function assertNonEmptyString(val: unknown, label: string): string {
  if (typeof val !== 'string' || !val.trim()) {
    throw new Error(`Invalid ${label}: expected non-empty string.`);
  }
  return val;
}

function assertObject(val: unknown, label: string): Record<string, unknown> {
  if (!val || typeof val !== 'object' || Array.isArray(val)) {
    throw new Error(`Invalid ${label}: expected object.`);
  }
  return val as Record<string, unknown>;
}

export interface MainIpcContext {
  settingsStore: SettingsStore;
  mediaRegistry: MediaRegistry;
  jobRunner: JobRunner;
  getCachedEngineStatus: (forceRefresh?: boolean) => Promise<EngineStatus>;
  getMainWindow: () => BrowserWindow | null;
}

export function registerIpcHandlers(ctx: MainIpcContext): void {
  const probePaths = async (rawPaths: unknown): Promise<MediaInfo[]> => {
    if (!Array.isArray(rawPaths)) {
      throw new Error('Expected array of file paths.');
    }
    const status = await ctx.getCachedEngineStatus(false);
    if (!status.ffprobePath) {
      throw new Error('FFprobe binary is not available.');
    }

    const results: MediaInfo[] = [];
    for (const item of rawPaths) {
      if (typeof item !== 'string' || !item.trim()) continue;
      const resolved = path.resolve(item);
      try {
        const stat = await fs.stat(resolved);
        if (!stat.isFile()) continue;
        const info = await probeMediaFile(status.ffprobePath, resolved);
        const token = ctx.mediaRegistry.registerInputFile(resolved);
        results.push({ ...info, previewToken: token });
      } catch {
        // Skip unreadable or non-media files cleanly; individual errors shouldn't break batch drops.
      }
    }
    return results;
  };

  ipcMain.handle('app:getInfo', (): AppInfo => ({
    version: app.getVersion(),
    platform: process.platform,
    arch: process.arch
  }));

  ipcMain.handle('engine:getStatus', async () => ctx.getCachedEngineStatus(false));

  ipcMain.handle('engine:refresh', async () => ctx.getCachedEngineStatus(true));

  ipcMain.handle('settings:get', async () => ctx.settingsStore.getSettings());

  ipcMain.handle('settings:update', async (_event, patch: unknown) => {
    const obj = assertObject(patch, 'settings patch') as Partial<AppSettings>;
    const updated = await ctx.settingsStore.updateSettings(obj);
    await ctx.getCachedEngineStatus(true);
    return updated;
  });

  ipcMain.handle('presets:getAll', async () => ctx.settingsStore.getPresets());

  ipcMain.handle('presets:save', async (_event, preset: unknown) => {
    const obj = assertObject(preset, 'preset') as unknown as Omit<Preset, 'builtIn'>;
    return ctx.settingsStore.saveCustomPreset(obj);
  });

  ipcMain.handle('presets:delete', async (_event, id: unknown) => {
    const safeId = assertNonEmptyString(id, 'preset id');
    return ctx.settingsStore.deleteCustomPreset(safeId);
  });

  ipcMain.handle('dialog:openMediaFiles', async () => {
    const win = ctx.getMainWindow();
    const opts: Electron.OpenDialogOptions = {
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: 'Media Files', extensions: MEDIA_EXTENSIONS },
        { name: 'All Files', extensions: ['*'] }
      ]
    };
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    if (res.canceled || res.filePaths.length === 0) return [];
    return probePaths(res.filePaths);
  });

  ipcMain.handle('dialog:openOutputDir', async () => {
    const win = ctx.getMainWindow();
    const opts: Electron.OpenDialogOptions = {
      properties: ['openDirectory', 'createDirectory']
    };
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    if (res.canceled || res.filePaths.length === 0) return null;
    return res.filePaths[0] ?? null;
  });

  ipcMain.handle('dialog:openBinaryFile', async (_event, kind: unknown) => {
    if (kind !== 'ffmpeg' && kind !== 'ffprobe') {
      throw new Error('Invalid binary kind.');
    }
    const win = ctx.getMainWindow();
    const filters =
      process.platform === 'win32'
        ? [{ name: 'Executable', extensions: ['exe', 'cmd'] }, { name: 'All Files', extensions: ['*'] }]
        : [{ name: 'All Files', extensions: ['*'] }];
    const opts: Electron.OpenDialogOptions = {
      properties: ['openFile'],
      filters
    };
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    if (res.canceled || res.filePaths.length === 0) return null;
    return res.filePaths[0] ?? null;
  });

  ipcMain.handle('media:probeFiles', async (_event, filePaths: unknown) => probePaths(filePaths));

  ipcMain.handle(
    'command:preview',
    async (
      _event,
      inputPathRaw: unknown,
      outputDirRaw: unknown,
      optionsRaw: unknown,
      mediaInfoRaw: unknown
    ): Promise<CommandPreviewResult> => {
      const inputPath = assertNonEmptyString(inputPathRaw, 'inputPath');
      const outputDir =
        outputDirRaw === null || outputDirRaw === undefined
          ? null
          : assertNonEmptyString(outputDirRaw, 'outputDir');
      const options = assertObject(optionsRaw, 'options') as unknown as EncodeOptions;
      const mediaInfo = (mediaInfoRaw ?? null) as MediaInfo | null;

      const status = await ctx.getCachedEngineStatus(false);
      const outputPath = computeOutputPath(inputPath, options, outputDir);
      const built = buildFfmpegCommand(inputPath, outputPath, options, mediaInfo);
      const binLabel = status.ffmpegPath ?? 'ffmpeg';
      return {
        commandLine: built.error ? '' : formatCommandLine(binLabel, built.displayArgs),
        args: built.displayArgs,
        outputPath,
        warnings: built.warnings,
        error: built.error
      };
    }
  );

  ipcMain.handle('queue:start', async (_event, rawJobs: unknown) => {
    if (!Array.isArray(rawJobs) || rawJobs.length === 0) {
      return { started: false };
    }
    const jobs: QueueStartJobInput[] = rawJobs.map((raw) => {
      const obj = assertObject(raw, 'job');
      const jobId = assertNonEmptyString(obj.jobId, 'jobId');
      const inputPath = assertNonEmptyString(obj.inputPath, 'inputPath');
      if (!ctx.mediaRegistry.isSessionKnownPath(inputPath)) {
        throw new Error(`Input file was not added via session picker/drop: ${path.basename(inputPath)}`);
      }
      const outputDir =
        obj.outputDir === null || obj.outputDir === undefined
          ? null
          : assertNonEmptyString(obj.outputDir, 'outputDir');
      const options = assertObject(obj.options, 'options') as unknown as EncodeOptions;
      const mediaInfo = assertObject(obj.mediaInfo, 'mediaInfo') as unknown as MediaInfo;
      return { jobId, inputPath, outputDir, options, mediaInfo };
    });

    const started = await ctx.jobRunner.startQueue(jobs);
    return { started };
  });

  ipcMain.handle('queue:cancel', async () => {
    await ctx.jobRunner.cancelAll();
  });

  ipcMain.handle('shell:revealInFolder', async (_event, filePathRaw: unknown) => {
    const filePath = assertNonEmptyString(filePathRaw, 'filePath');
    const resolved = path.resolve(filePath);
    if (!ctx.mediaRegistry.isSessionKnownPath(resolved)) {
      throw new Error('Refused to reveal unknown path outside active session.');
    }
    shell.showItemInFolder(resolved);
  });
}

export async function createEngineStatusGetter(settingsStore: SettingsStore) {
  let cached: EngineStatus | null = null;
  return async (forceRefresh = false): Promise<EngineStatus> => {
    if (!cached || forceRefresh) {
      const settings = await settingsStore.getSettings();
      cached = await inspectEngineStatus(settings);
    }
    return cached;
  };
}
