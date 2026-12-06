import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import type { MediaInfo, StreamInfo } from '@shared/types';

interface RawFfprobeStream {
  index?: number;
  codec_type?: string;
  codec_name?: string;
  codec_long_name?: string;
  width?: number;
  height?: number;
  r_frame_rate?: string;
  avg_frame_rate?: string;
  pix_fmt?: string;
  bit_rate?: string | number;
  sample_rate?: string | number;
  channels?: number;
  channel_layout?: string;
  disposition?: { default?: number };
  tags?: Record<string, string>;
}

interface RawFfprobeOutput {
  format?: {
    format_name?: string;
    format_long_name?: string;
    duration?: string | number;
    bit_rate?: string | number;
    size?: string | number;
  };
  streams?: RawFfprobeStream[];
}

export function parseFraction(value?: string): number | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;

  if (trimmed.includes('/')) {
    const [numStr, denStr] = trimmed.split('/');
    const num = Number(numStr);
    const den = Number(denStr);
    if (!Number.isFinite(num) || !Number.isFinite(den) || den === 0) {
      return undefined;
    }
    const result = num / den;
    return Number.isFinite(result) && result > 0 ? Math.round(result * 1000) / 1000 : undefined;
  }

  const parsed = Number(trimmed);
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 1000) / 1000 : undefined;
}

function parsePositiveNumber(val: string | number | undefined): number | undefined {
  if (val === undefined || val === null || val === '') return undefined;
  const num = Number(val);
  return Number.isFinite(num) && num >= 0 ? num : undefined;
}

function normalizeCodecType(raw?: string): StreamInfo['codecType'] {
  switch (raw) {
    case 'video':
    case 'audio':
    case 'subtitle':
    case 'data':
    case 'attachment':
      return raw;
    default:
      return 'other';
  }
}

function readTagInsensitive(tags: Record<string, string> | undefined, key: string): string | undefined {
  if (!tags) return undefined;
  const direct = tags[key];
  if (direct) return direct;
  const lowerKey = key.toLowerCase();
  for (const [k, v] of Object.entries(tags)) {
    if (k.toLowerCase() === lowerKey && v) return v;
  }
  return undefined;
}

export function parseFfprobeJson(rawJson: string, filePath: string, fileSizeFallback = 0): MediaInfo {
  const parsed = JSON.parse(rawJson) as RawFfprobeOutput;
  const format = parsed.format ?? {};
  const rawStreams = Array.isArray(parsed.streams) ? parsed.streams : [];

  const streams: StreamInfo[] = rawStreams.map((s, idx) => {
    const codecType = normalizeCodecType(s.codec_type);
    const fps = parseFraction(s.avg_frame_rate) ?? parseFraction(s.r_frame_rate);
    return {
      index: typeof s.index === 'number' ? s.index : idx,
      codecType,
      codecName: s.codec_name ?? 'unknown',
      codecLongName: s.codec_long_name,
      width: typeof s.width === 'number' && s.width > 0 ? s.width : undefined,
      height: typeof s.height === 'number' && s.height > 0 ? s.height : undefined,
      fps,
      pixFmt: s.pix_fmt,
      bitrate: parsePositiveNumber(s.bit_rate),
      sampleRate: parsePositiveNumber(s.sample_rate),
      channels: typeof s.channels === 'number' && s.channels > 0 ? s.channels : undefined,
      channelLayout: s.channel_layout,
      language: readTagInsensitive(s.tags, 'language'),
      title: readTagInsensitive(s.tags, 'title'),
      isDefault: s.disposition?.default === 1
    };
  });

  // Ignore attached cover art images (mjpeg/png single-frame attachments) when checking real video
  const hasVideo = streams.some(
    (s) => s.codecType === 'video' && (s.width ?? 0) > 0 && s.codecName !== 'mjpeg'
  ) || streams.some((s) => s.codecType === 'video' && streams.length === 1);

  const hasAudio = streams.some((s) => s.codecType === 'audio');
  const hasSubtitles = streams.some((s) => s.codecType === 'subtitle');

  const duration = parsePositiveNumber(format.duration) ?? 0;
  const bitrate = parsePositiveNumber(format.bit_rate) ?? 0;
  const parsedSize = parsePositiveNumber(format.size) ?? fileSizeFallback;

  return {
    filePath,
    fileName: path.basename(filePath),
    fileSize: parsedSize,
    formatName: format.format_name ?? path.extname(filePath).replace(/^\./, ''),
    formatLongName: format.format_long_name ?? 'Media File',
    duration,
    bitrate,
    streams,
    hasVideo,
    hasAudio,
    hasSubtitles
  };
}

export async function probeMediaFile(
  ffprobePath: string,
  filePath: string,
  timeoutMs = 15000
): Promise<MediaInfo> {
  const stat = await fs.stat(filePath);
  if (!stat.isFile()) {
    throw new Error(`Not a regular file: ${filePath}`);
  }

  return new Promise<MediaInfo>((resolve, reject) => {
    let stdout = '';
    let stderr = '';
    let settled = false;

    const child = spawn(
      ffprobePath,
      ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', filePath],
      {
        shell: false,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe']
      }
    );

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        child.kill('SIGKILL');
      } catch {
        // ignore
      }
      reject(new Error(`ffprobe timed out for ${path.basename(filePath)}`));
    }, timeoutMs);

    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code !== 0) {
        reject(new Error(stderr.trim() || `ffprobe exited with code ${code ?? -1}`));
        return;
      }
      try {
        resolve(parseFfprobeJson(stdout, filePath, stat.size));
      } catch (err) {
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  });
}
