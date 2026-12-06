import type { JobProgress } from '@shared/types';

export function parseSpeedValue(raw?: string): number | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/x$/i, '');
  if (!cleaned || cleaned === 'N/A') return null;
  const num = Number(cleaned);
  return Number.isFinite(num) && num >= 0 ? Math.round(num * 100) / 100 : null;
}

export function parseFpsValue(raw?: string): number | null {
  if (!raw) return null;
  const num = Number(raw.trim());
  return Number.isFinite(num) && num >= 0 ? Math.round(num * 10) / 10 : null;
}

export function parseTimeStringToSeconds(raw: string): number | null {
  const match = raw.trim().match(/^(\d+):(\d{2}):(\d{2}(?:\.\d+)?)$/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes) || !Number.isFinite(seconds)) {
    return null;
  }
  return hours * 3600 + minutes * 60 + seconds;
}

export class ProgressParser {
  private readonly jobId: string;
  private readonly targetDurationSec: number;
  private buffer = '';
  private currentFields: Record<string, string> = {};

  constructor(jobId: string, targetDurationSec: number) {
    this.jobId = jobId;
    this.targetDurationSec = Math.max(0, targetDurationSec);
  }

  pushStdoutChunk(chunk: string): JobProgress[] {
    this.buffer += chunk;
    const events: JobProgress[] = [];

    let newlineIndex = this.buffer.indexOf('\n');
    while (newlineIndex !== -1) {
      const line = this.buffer.slice(0, newlineIndex).trim();
      this.buffer = this.buffer.slice(newlineIndex + 1);

      if (line) {
        const eqIdx = line.indexOf('=');
        if (eqIdx > 0) {
          const key = line.slice(0, eqIdx).trim();
          const val = line.slice(eqIdx + 1).trim();
          this.currentFields[key] = val;

          if (key === 'progress') {
            events.push(this.buildSnapshot(val === 'end'));
            this.currentFields = {};
          }
        }
      }

      newlineIndex = this.buffer.indexOf('\n');
    }

    return events;
  }

  private buildSnapshot(isEnd: boolean): JobProgress {
    let outTimeSec = 0;
    const outTimeUs = Number(this.currentFields.out_time_us);
    const outTimeMs = Number(this.currentFields.out_time_ms);

    if (Number.isFinite(outTimeUs) && outTimeUs >= 0) {
      outTimeSec = outTimeUs / 1_000_000;
    } else if (Number.isFinite(outTimeMs) && outTimeMs >= 0) {
      // Note: FFmpeg's -progress field named out_time_ms actually emits microseconds in most builds.
      outTimeSec = outTimeMs / 1_000_000;
    } else if (this.currentFields.out_time) {
      outTimeSec = parseTimeStringToSeconds(this.currentFields.out_time) ?? 0;
    }

    const speed = parseSpeedValue(this.currentFields.speed);
    const fps = parseFpsValue(this.currentFields.fps);
    const rawBitrate = this.currentFields.bitrate;
    const bitrate = rawBitrate && rawBitrate !== 'N/A' ? rawBitrate : null;
    const rawSize = Number(this.currentFields.total_size);
    const totalSizeBytes = Number.isFinite(rawSize) && rawSize >= 0 ? rawSize : null;

    let percent = 0;
    if (isEnd) {
      percent = 100;
    } else if (this.targetDurationSec > 0) {
      percent = Math.min(99.9, Math.max(0, (outTimeSec / this.targetDurationSec) * 100));
    }

    let etaSec: number | null = null;
    if (isEnd) {
      etaSec = 0;
    } else if (this.targetDurationSec > 0 && speed && speed > 0) {
      const remaining = Math.max(0, this.targetDurationSec - outTimeSec);
      etaSec = Math.round(remaining / speed);
    }

    return {
      jobId: this.jobId,
      percent: Math.round(percent * 10) / 10,
      outTimeSec: Math.round(outTimeSec * 100) / 100,
      fps,
      speed,
      bitrate,
      etaSec,
      totalSizeBytes
    };
  }
}
