import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import type { AppSettings, BinaryMode, BinarySource, EngineStatus } from '@shared/types';

const require = createRequire(import.meta.url);

export const KNOWN_HARDWARE_ENCODERS = [
  'h264_nvenc',
  'hevc_nvenc',
  'av1_nvenc',
  'h264_vaapi',
  'hevc_vaapi',
  'av1_vaapi',
  'h264_videotoolbox',
  'hevc_videotoolbox',
  'h264_qsv',
  'hevc_qsv',
  'av1_qsv',
  'h264_amf',
  'hevc_amf',
  'av1_amf'
] as const;

export interface ResolverDeps {
  platform: NodeJS.Platform;
  env: NodeJS.ProcessEnv;
  existsSync: (p: string) => boolean;
  isExecutable: (p: string) => boolean;
  getBundledFfmpeg: () => string | null;
  getBundledFfprobe: () => string | null;
  runCommand: (bin: string, args: string[], timeoutMs?: number) => Promise<{ stdout: string; stderr: string; code: number }>;
}

export function resolveAsarUnpacked(filePath: string): string {
  // Packaged Electron apps cannot spawn binaries inside an app.asar archive directly.
  return filePath.replace(/([/\\])app\.asar([/\\])/i, '$1app.asar.unpacked$2');
}

function defaultIsExecutable(filePath: string, platform: NodeJS.Platform): boolean {
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) return false;
    if (platform === 'win32') return true;
    fs.accessSync(filePath, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function defaultGetBundledFfmpeg(): string | null {
  try {
    const mod = require('ffmpeg-static') as string | { default?: string } | null;
    const raw = typeof mod === 'string' ? mod : mod?.default ?? null;
    return raw ? resolveAsarUnpacked(raw) : null;
  } catch {
    return null;
  }
}

function defaultGetBundledFfprobe(): string | null {
  try {
    const mod = require('ffprobe-static') as { path?: string; default?: { path?: string } } | null;
    const raw = mod?.path ?? mod?.default?.path ?? null;
    return raw ? resolveAsarUnpacked(raw) : null;
  } catch {
    return null;
  }
}

export function defaultRunCommand(
  bin: string,
  args: string[],
  timeoutMs = 30000
): Promise<{ stdout: string; stderr: string; code: number }> {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let settled = false;

    const finish = (code: number): void => {
      if (settled) return;
      settled = true;
      resolve({ stdout, stderr, code });
    };

    let child;
    try {
      child = spawn(bin, args, {
        shell: false,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe']
      });
    } catch {
      finish(-1);
      return;
    }

    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {
        // ignore kill error
      }
      finish(-1);
    }, timeoutMs);

    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', () => {
      clearTimeout(timer);
      finish(-1);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      finish(code ?? -1);
    });
  });
}

export function createDefaultResolverDeps(): ResolverDeps {
  const platform = process.platform;
  return {
    platform,
    env: process.env,
    existsSync: (p) => fs.existsSync(p),
    isExecutable: (p) => defaultIsExecutable(p, platform),
    getBundledFfmpeg: defaultGetBundledFfmpeg,
    getBundledFfprobe: defaultGetBundledFfprobe,
    runCommand: defaultRunCommand
  };
}

export function findSystemBinary(
  name: 'ffmpeg' | 'ffprobe',
  deps: Pick<ResolverDeps, 'platform' | 'env' | 'isExecutable'>
): string | null {
  const pathEnv = deps.env.PATH ?? deps.env.Path ?? '';
  const delimiter = deps.platform === 'win32' ? ';' : ':';
  const pathEntries = pathEnv.split(delimiter).filter(Boolean);
  const exeNames =
    deps.platform === 'win32' ? [`${name}.exe`, `${name}.cmd`, name] : [name];

  const fallbackDirs: string[] =
    deps.platform === 'win32'
      ? [
          'C:\\ffmpeg\\bin',
          path.join(deps.env.LOCALAPPDATA ?? '', 'Microsoft', 'WinGet', 'Links'),
          path.join(deps.env.ProgramData ?? 'C:\\ProgramData', 'chocolatey', 'bin')
        ].filter(Boolean)
      : deps.platform === 'darwin'
        ? ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin']
        : ['/usr/local/bin', '/usr/bin', '/bin', '/snap/bin'];

  const searchDirs = [...new Set([...pathEntries, ...fallbackDirs])];

  for (const dir of searchDirs) {
    for (const fileName of exeNames) {
      const candidate = path.join(dir, fileName);
      if (deps.isExecutable(candidate)) {
        return candidate;
      }
    }
  }
  return null;
}

export interface BinaryResolution {
  path: string | null;
  source: BinarySource;
  systemAvailable: boolean;
  bundledAvailable: boolean;
}

export function resolveSingleBinary(
  kind: 'ffmpeg' | 'ffprobe',
  mode: BinaryMode,
  customPath: string,
  deps: ResolverDeps
): BinaryResolution {
  const systemPath = findSystemBinary(kind, deps);
  const rawBundled = kind === 'ffmpeg' ? deps.getBundledFfmpeg() : deps.getBundledFfprobe();
  const bundledPath = rawBundled && deps.isExecutable(rawBundled) ? rawBundled : null;

  const trimmedCustom = customPath.trim();
  const customValid = trimmedCustom.length > 0 && deps.isExecutable(trimmedCustom) ? trimmedCustom : null;

  const systemAvailable = systemPath !== null;
  const bundledAvailable = bundledPath !== null;

  if (mode === 'custom') {
    return {
      path: customValid,
      source: customValid ? 'custom' : 'missing',
      systemAvailable,
      bundledAvailable
    };
  }

  if (mode === 'system') {
    return {
      path: systemPath,
      source: systemPath ? 'system' : 'missing',
      systemAvailable,
      bundledAvailable
    };
  }

  if (mode === 'bundled') {
    return {
      path: bundledPath,
      source: bundledPath ? 'bundled' : 'missing',
      systemAvailable,
      bundledAvailable
    };
  }

  // 'auto': prefer system binary first so OS hardware encoders (NVENC/VAAPI/VideoToolbox) are available,
  // then fall back to bundled static binary for zero-setup portability (e.g., Windows 11).
  if (systemPath) {
    return { path: systemPath, source: 'system', systemAvailable, bundledAvailable };
  }
  if (bundledPath) {
    return { path: bundledPath, source: 'bundled', systemAvailable, bundledAvailable };
  }
  return { path: null, source: 'missing', systemAvailable, bundledAvailable };
}

export function parseFfmpegVersion(output: string): string | null {
  const match = output.match(/ffmpeg version\s+([^\s]+)/i);
  return match?.[1] ?? null;
}

export function parseEncodersOutput(output: string): string[] {
  const encoders: string[] = [];
  for (const line of output.split(/\r?\n/)) {
    // Format: " V....D h264_nvenc           NVIDIA NVENC H.264 encoder (codec h264)"
    const match = line.match(/^\s*[VAS.][F.][S.][X.][B.][D.]\s+([a-zA-Z0-9_-]+)/);
    if (match?.[1]) {
      encoders.push(match[1]);
    }
  }
  return encoders;
}

export function parseHwaccelsOutput(output: string): string[] {
  const accels: string[] = [];
  let inList = false;
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (/^Hardware acceleration methods:?$/i.test(line)) {
      inList = true;
      continue;
    }
    if (inList) {
      accels.push(line);
    }
  }
  return accels;
}

export async function inspectEngineStatus(
  settings: Pick<AppSettings, 'binaryMode' | 'customFfmpegPath' | 'customFfprobePath'>,
  deps: ResolverDeps = createDefaultResolverDeps()
): Promise<EngineStatus> {
  const ffmpegRes = resolveSingleBinary('ffmpeg', settings.binaryMode, settings.customFfmpegPath, deps);
  const ffprobeRes = resolveSingleBinary('ffprobe', settings.binaryMode, settings.customFfprobePath, deps);

  const vaapiDeviceAvailable =
    deps.platform === 'linux' && deps.existsSync('/dev/dri/renderD128');

  if (!ffmpegRes.path) {
    return {
      ffmpegPath: null,
      ffprobePath: ffprobeRes.path,
      ffmpegSource: 'missing',
      ffprobeSource: ffprobeRes.source,
      ffmpegVersion: null,
      bundledAvailable: ffmpegRes.bundledAvailable,
      systemAvailable: ffmpegRes.systemAvailable,
      hardwareEncoders: [],
      allEncoders: [],
      hwaccels: [],
      vaapiDeviceAvailable,
      error: 'FFmpeg binary not found for the selected source mode.'
    };
  }

  const [versionRes, encodersRes, hwaccelsRes] = await Promise.all([
    deps.runCommand(ffmpegRes.path, ['-version']),
    deps.runCommand(ffmpegRes.path, ['-hide_banner', '-encoders']),
    deps.runCommand(ffmpegRes.path, ['-hide_banner', '-hwaccels'])
  ]);

  const ffmpegVersion = parseFfmpegVersion(versionRes.stdout || versionRes.stderr);
  const allEncoders = parseEncodersOutput(encodersRes.stdout);
  const encoderSet = new Set(allEncoders);
  const hwaccels = parseHwaccelsOutput(hwaccelsRes.stdout);

  const hardwareEncoders = KNOWN_HARDWARE_ENCODERS.filter((enc) => {
    if (!encoderSet.has(enc)) return false;
    if (enc.endsWith('_vaapi') && deps.platform === 'linux' && !vaapiDeviceAvailable) {
      return false;
    }
    return true;
  });

  return {
    ffmpegPath: ffmpegRes.path,
    ffprobePath: ffprobeRes.path,
    ffmpegSource: ffmpegRes.source,
    ffprobeSource: ffprobeRes.source,
    ffmpegVersion,
    bundledAvailable: ffmpegRes.bundledAvailable,
    systemAvailable: ffmpegRes.systemAvailable,
    hardwareEncoders,
    allEncoders,
    hwaccels,
    vaapiDeviceAvailable,
    error: versionRes.code !== 0 && !ffmpegVersion ? 'Failed to execute FFmpeg binary.' : undefined
  };
}
