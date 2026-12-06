import path from 'node:path';
import {
  ANIMATED_IMAGE_CONTAINERS,
  AUDIO_ONLY_CONTAINERS,
  CONTAINER_ALLOWED_AUDIO_CODECS,
  CONTAINER_ALLOWED_VIDEO_FAMILIES,
  VIDEO_ENCODER_CATALOG,
  getDefaultAudioCodecForContainer,
  getDefaultVideoCodecForContainer
} from '@shared/presets';
import type { EncodeOptions, MediaInfo, SpeedPreset } from '@shared/types';

export interface ExtraArgsTokenizeResult {
  ok: true;
  tokens: string[];
}

export interface ExtraArgsTokenizeError {
  ok: false;
  error: string;
}

const DISALLOWED_UNQUOTED_PATTERNS = /[;&|`$<>]/;
const CROP_REGEX = /^\d+:\d+:\d+:\d+$/;

export function tokenizeExtraArgs(
  input: string
): ExtraArgsTokenizeResult | ExtraArgsTokenizeError {
  const trimmed = input.trim();
  if (!trimmed) {
    return { ok: true, tokens: [] };
  }

  if (/[\0\r\n]/.test(trimmed)) {
    return { ok: false, error: 'Extra arguments cannot contain newline or control characters.' };
  }

  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  let tokenStarted = false;

  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i]!;

    if (quote !== null) {
      if (ch === '\\' && quote === '"' && i + 1 < trimmed.length) {
        const next = trimmed[i + 1]!;
        if (next === '"' || next === '\\') {
          current += next;
          i++;
          continue;
        }
      }
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }

    if (ch === '"' || ch === "'") {
      quote = ch;
      tokenStarted = true;
      continue;
    }

    if (/\s/.test(ch)) {
      if (tokenStarted) {
        tokens.push(current);
        current = '';
        tokenStarted = false;
      }
      continue;
    }

    if (DISALLOWED_UNQUOTED_PATTERNS.test(ch)) {
      return {
        ok: false,
        error: `Disallowed shell character "${ch}" in extra arguments.`
      };
    }

    current += ch;
    tokenStarted = true;
  }

  if (quote !== null) {
    return { ok: false, error: 'Unclosed quote in extra arguments.' };
  }

  if (tokenStarted) {
    tokens.push(current);
  }

  return { ok: true, tokens };
}

export function sanitizeOutputSuffix(rawSuffix: string): string {
  const cleaned = rawSuffix
    .replace(/[/\\:*?"<>|\0\r\n]/g, '')
    .replace(/\.\./g, '')
    .trim();
  return cleaned;
}

export function computeOutputPath(
  inputPath: string,
  options: Pick<EncodeOptions, 'container' | 'outputSuffix'>,
  outputDir?: string | null
): string {
  const parsed = path.parse(inputPath);
  const targetDir = outputDir && outputDir.trim().length > 0 ? outputDir.trim() : parsed.dir;
  const safeSuffix = sanitizeOutputSuffix(options.outputSuffix);
  const ext = `.${options.container}`;

  let candidate = path.join(targetDir, `${parsed.name}${safeSuffix}${ext}`);
  if (path.resolve(candidate) === path.resolve(inputPath)) {
    candidate = path.join(targetDir, `${parsed.name}${safeSuffix}_out${ext}`);
  }
  return candidate;
}

export function getEffectiveDurationSec(
  options: Pick<EncodeOptions, 'trimEnabled' | 'trimStartSec' | 'trimEndSec'>,
  mediaDurationSec?: number
): number {
  const total = mediaDurationSec && mediaDurationSec > 0 ? mediaDurationSec : 0;
  if (!options.trimEnabled) {
    return total;
  }
  const start = Math.max(0, options.trimStartSec);
  const end =
    options.trimEndSec !== null && options.trimEndSec > start
      ? total > 0
        ? Math.min(options.trimEndSec, total)
        : options.trimEndSec
      : total;
  return Math.max(0, end - start);
}

export function calculateTargetVideoBitrateKbps(
  targetSizeMb: number,
  durationSec: number,
  audioBitrateKbps: number,
  includeAudio: boolean
): number {
  const safeDuration = Math.max(1, durationSec);
  // Reserve ~5% for container muxing overhead so outputs stay reliably below platform size limits.
  const totalBits = Math.max(0.1, targetSizeMb) * 8 * 1024 * 1024 * 0.95;
  const totalKbps = totalBits / safeDuration / 1000;
  const audioKbps = includeAudio ? Math.max(0, audioBitrateKbps) : 0;
  return Math.max(100, Math.floor(totalKbps - audioKbps));
}

function mapSvtAv1Preset(speed: SpeedPreset): string {
  switch (speed) {
    case 'ultrafast':
      return '11';
    case 'veryfast':
      return '9';
    case 'fast':
      return '8';
    case 'medium':
      return '6';
    case 'slow':
      return '4';
    case 'veryslow':
      return '2';
  }
}

function mapNvencPreset(speed: SpeedPreset): string {
  switch (speed) {
    case 'ultrafast':
      return 'p1';
    case 'veryfast':
      return 'p2';
    case 'fast':
      return 'p3';
    case 'medium':
      return 'p4';
    case 'slow':
      return 'p6';
    case 'veryslow':
      return 'p7';
  }
}

function mapQsvPreset(speed: SpeedPreset): string {
  switch (speed) {
    case 'ultrafast':
    case 'veryfast':
      return 'veryfast';
    case 'fast':
      return 'faster';
    case 'medium':
      return 'medium';
    case 'slow':
      return 'slow';
    case 'veryslow':
      return 'veryslow';
  }
}

function mapVideoToolboxQuality(crf: number): string {
  // VideoToolbox -q:v expects 1 (worst) to 100 (best), inverse of CRF 0..51.
  const clampedCrf = Math.min(51, Math.max(0, crf));
  const q = Math.round(100 - (clampedCrf / 51) * 85);
  return String(Math.min(100, Math.max(15, q)));
}

function buildVideoFilters(options: EncodeOptions, isVaapi: boolean): { filters: string[]; warnings: string[] } {
  const filters: string[] = [];
  const warnings: string[] = [];

  if (options.deinterlace) {
    filters.push('yadif=mode=0');
  }

  const trimmedCrop = options.crop.trim();
  if (trimmedCrop) {
    if (CROP_REGEX.test(trimmedCrop)) {
      filters.push(`crop=${trimmedCrop}`);
    } else {
      warnings.push('Ignored invalid crop format (expected W:H:X:Y).');
    }
  }

  switch (options.rotate) {
    case '90cw':
      filters.push('transpose=1');
      break;
    case '90ccw':
      filters.push('transpose=2');
      break;
    case '180':
      filters.push('transpose=2,transpose=2');
      break;
    case 'hflip':
      filters.push('hflip');
      break;
    case 'vflip':
      filters.push('vflip');
      break;
    case 'none':
      break;
  }

  if (options.scalePreset !== 'original') {
    const presetHeights: Record<string, number> = {
      '2160p': 2160,
      '1440p': 1440,
      '1080p': 1080,
      '720p': 720,
      '480p': 480
    };
    if (options.scalePreset === 'custom') {
      const w = options.customWidth && options.customWidth > 0 ? Math.round(options.customWidth) : -2;
      const h = options.customHeight && options.customHeight > 0 ? Math.round(options.customHeight) : -2;
      if (w > 0 || h > 0) {
        if (options.keepAspectRatio && w > 0 && h > 0) {
          filters.push(
            `scale=w=${w}:h=${h}:force_original_aspect_ratio=decrease:force_divisible_by=2`
          );
        } else {
          filters.push(`scale=${w}:${h}`);
        }
      }
    } else {
      const targetHeight = presetHeights[options.scalePreset];
      if (targetHeight) {
        // -2 keeps aspect ratio and enforces an even width required by yuv420p encoders.
        filters.push(`scale=-2:${targetHeight}`);
      }
    }
  }

  if (options.fps !== 'original') {
    filters.push(`fps=${options.fps}`);
  }

  if (isVaapi) {
    filters.push('format=nv12,hwupload');
  }

  return { filters, warnings };
}

export interface BuildCommandResult {
  args: string[];
  displayArgs: string[];
  warnings: string[];
  error?: string;
}

export function buildFfmpegCommand(
  inputPath: string,
  outputPath: string,
  options: EncodeOptions,
  mediaInfo?: MediaInfo | null
): BuildCommandResult {
  const warnings: string[] = [];

  if (path.resolve(inputPath) === path.resolve(outputPath)) {
    return {
      args: [],
      displayArgs: [],
      warnings,
      error: 'Output path cannot be identical to input path.'
    };
  }

  const extraRes = tokenizeExtraArgs(options.extraArgs);
  if (!extraRes.ok) {
    return {
      args: [],
      displayArgs: [],
      warnings,
      error: extraRes.error
    };
  }

  const isAudioOnlyContainer = AUDIO_ONLY_CONTAINERS.has(options.container);
  const isAnimatedImage = ANIMATED_IMAGE_CONTAINERS.has(options.container);
  const effectiveVideoMode = isAudioOnlyContainer ? 'none' : options.videoMode;
  const effectiveAudioMode = isAnimatedImage ? 'none' : options.audioMode;

  let videoCodec = options.videoCodec;
  if (effectiveVideoMode === 'encode') {
    const allowedFamilies = CONTAINER_ALLOWED_VIDEO_FAMILIES[options.container];
    const descriptor = VIDEO_ENCODER_CATALOG.find((e) => e.id === videoCodec);
    if (descriptor && !allowedFamilies.includes(descriptor.family)) {
      videoCodec = getDefaultVideoCodecForContainer(options.container);
      warnings.push(
        `Video codec ${options.videoCodec} is not compatible with .${options.container}; switched to ${videoCodec}.`
      );
    }
  }

  let audioCodec = options.audioCodec;
  if (effectiveAudioMode === 'encode') {
    const allowedAudio = CONTAINER_ALLOWED_AUDIO_CODECS[options.container];
    if (allowedAudio.length > 0 && !allowedAudio.includes(audioCodec)) {
      audioCodec = getDefaultAudioCodecForContainer(options.container);
      warnings.push(
        `Audio codec ${options.audioCodec} is not compatible with .${options.container}; switched to ${audioCodec}.`
      );
    }
  }

  const isVaapi = effectiveVideoMode === 'encode' && videoCodec.endsWith('_vaapi');
  const coreArgs: string[] = [];

  if (options.overwriteExisting) {
    coreArgs.push('-y');
  } else {
    coreArgs.push('-n');
  }

  if (isVaapi) {
    coreArgs.push('-vaapi_device', '/dev/dri/renderD128');
  }

  const trimStart = Math.max(0, options.trimStartSec);
  const hasTrimEnd = options.trimEnabled && options.trimEndSec !== null && options.trimEndSec > trimStart;
  const hasTrimStart = options.trimEnabled && trimStart > 0;

  // Fast keyframe seek places -ss before -i; accurate seek places -ss after -i.
  if (hasTrimStart && !options.accurateSeek) {
    coreArgs.push('-ss', trimStart.toFixed(3));
  }

  coreArgs.push('-i', inputPath);

  if (hasTrimStart && options.accurateSeek) {
    coreArgs.push('-ss', trimStart.toFixed(3));
  }

  if (hasTrimEnd && options.trimEndSec !== null) {
    const clipDuration = options.trimEndSec - trimStart;
    coreArgs.push('-t', clipDuration.toFixed(3));
  }

  // Stream mapping (only if explicit stream subset is chosen and we're not in palettegen filter_complex GIF mode)
  const usePaletteGif = effectiveVideoMode === 'encode' && options.container === 'gif';
  if (options.selectedStreams && options.selectedStreams.length > 0 && !usePaletteGif) {
    for (const idx of options.selectedStreams) {
      if (Number.isInteger(idx) && idx >= 0) {
        coreArgs.push('-map', `0:${idx}`);
      }
    }
  }

  // Video configuration
  if (effectiveVideoMode === 'none') {
    coreArgs.push('-vn');
  } else if (effectiveVideoMode === 'copy') {
    coreArgs.push('-c:v', 'copy');
  } else {
    const { filters, warnings: filterWarnings } = buildVideoFilters(options, isVaapi);
    warnings.push(...filterWarnings);

    if (usePaletteGif) {
      const chain = filters.length > 0 ? `${filters.join(',')},` : '';
      coreArgs.push(
        '-filter_complex',
        `[0:v]${chain}split[s0][s1];[s0]palettegen=stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=5`,
        '-loop',
        '0'
      );
    } else {
      if (filters.length > 0) {
        coreArgs.push('-vf', filters.join(','));
      }

      coreArgs.push('-c:v', videoCodec);

      if (videoCodec === 'libwebp') {
        coreArgs.push('-loop', '0', '-quality', String(Math.max(10, Math.min(100, 100 - options.crf * 2))));
      } else if (videoCodec === 'prores_ks') {
        coreArgs.push('-profile:v', '2', '-pix_fmt', 'yuv422p10le');
      } else {
        // Rate control
        if (options.qualityMode === 'targetSize') {
          const duration = getEffectiveDurationSec(options, mediaInfo?.duration);
          if (duration <= 0) {
            warnings.push('Target file size mode requires known duration; falling back to video bitrate.');
            coreArgs.push('-b:v', `${Math.max(100, Math.round(options.videoBitrateKbps))}k`);
          } else {
            const hasAudioTrack =
              effectiveAudioMode !== 'none' && (mediaInfo ? mediaInfo.hasAudio : true);
            const audioKbps =
              effectiveAudioMode === 'copy' ? 128 : options.audioBitrateKbps;
            const computedKbps = calculateTargetVideoBitrateKbps(
              options.targetSizeMb,
              duration,
              audioKbps,
              hasAudioTrack
            );
            coreArgs.push('-b:v', `${computedKbps}k`);
          }
        } else if (options.qualityMode === 'bitrate') {
          coreArgs.push('-b:v', `${Math.max(100, Math.round(options.videoBitrateKbps))}k`);
        } else {
          // CRF / CQ quality mode tailored per encoder family
          const crf = Math.min(51, Math.max(0, Math.round(options.crf)));
          if (videoCodec.endsWith('_nvenc')) {
            coreArgs.push('-rc', 'vbr', '-cq', String(crf), '-b:v', '0');
          } else if (videoCodec.endsWith('_vaapi')) {
            coreArgs.push('-qp', String(crf));
          } else if (videoCodec.endsWith('_videotoolbox')) {
            coreArgs.push('-q:v', mapVideoToolboxQuality(crf));
          } else if (videoCodec.endsWith('_qsv')) {
            coreArgs.push('-global_quality', String(crf));
          } else if (videoCodec.endsWith('_amf')) {
            coreArgs.push('-rc', 'cqp', '-qp_i', String(crf), '-qp_p', String(crf));
          } else if (videoCodec === 'libvpx-vp9') {
            coreArgs.push('-crf', String(crf), '-b:v', '0');
          } else {
            coreArgs.push('-crf', String(crf));
          }
        }

        // Speed preset per encoder family
        if (videoCodec === 'libx264' || videoCodec === 'libx265') {
          coreArgs.push('-preset', options.speedPreset);
        } else if (videoCodec === 'libsvtav1') {
          coreArgs.push('-preset', mapSvtAv1Preset(options.speedPreset));
        } else if (videoCodec.endsWith('_nvenc')) {
          coreArgs.push('-preset', mapNvencPreset(options.speedPreset));
        } else if (videoCodec.endsWith('_qsv')) {
          coreArgs.push('-preset', mapQsvPreset(options.speedPreset));
        } else if (videoCodec === 'libvpx-vp9') {
          coreArgs.push('-row-mt', '1');
        }

        // Pixel format (skip for VAAPI which uses hwupload surface)
        if (!isVaapi && options.pixelFormat !== 'auto') {
          coreArgs.push('-pix_fmt', options.pixelFormat);
        }
      }
    }
  }

  // Audio configuration
  if (effectiveAudioMode === 'none') {
    coreArgs.push('-an');
  } else if (effectiveAudioMode === 'copy') {
    coreArgs.push('-c:a', 'copy');
  } else {
    coreArgs.push('-c:a', audioCodec);
    if (audioCodec !== 'flac' && audioCodec !== 'pcm_s16le') {
      coreArgs.push('-b:a', `${Math.max(32, Math.round(options.audioBitrateKbps))}k`);
    }
    if (options.audioSampleRate !== 'original') {
      coreArgs.push('-ar', String(options.audioSampleRate));
    }
    if (options.audioChannels !== 'original') {
      coreArgs.push('-ac', String(options.audioChannels));
    }
    if (options.loudnorm) {
      coreArgs.push('-af', 'loudnorm=I=-16:TP=-1.5:LRA=11');
    }
  }

  if (options.stripMetadata) {
    coreArgs.push('-map_metadata', '-1');
  }

  if (options.fastStart && (options.container === 'mp4' || options.container === 'mov')) {
    coreArgs.push('-movflags', '+faststart');
  }

  if (extraRes.tokens.length > 0) {
    coreArgs.push(...extraRes.tokens);
  }

  coreArgs.push(outputPath);

  const executionArgs = [
    '-hide_banner',
    '-nostdin',
    '-progress',
    'pipe:1',
    '-stats_period',
    '0.25',
    ...coreArgs
  ];

  const displayArgs = ['-hide_banner', ...coreArgs];

  return {
    args: executionArgs,
    displayArgs,
    warnings
  };
}

export function quoteArgForDisplay(arg: string): string {
  if (/^[a-zA-Z0-9_./:=+-]+$/.test(arg)) {
    return arg;
  }
  const escaped = arg.replace(/"/g, '\\"');
  return `"${escaped}"`;
}

export function formatCommandLine(ffmpegBinary: string, args: string[]): string {
  return [quoteArgForDisplay(ffmpegBinary), ...args.map(quoteArgForDisplay)].join(' ');
}
