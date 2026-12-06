import { describe, expect, it } from 'vitest';
import { parseFfprobeJson, parseFraction } from '@core/ffprobe-parser';

describe('parseFraction', () => {
  it('parses NTSC and integer fractions cleanly', () => {
    expect(parseFraction('30000/1001')).toBeCloseTo(29.97, 2);
    expect(parseFraction('60/1')).toBe(60);
    expect(parseFraction('24')).toBe(24);
  });

  it('handles zero denominators and invalid strings without NaN', () => {
    expect(parseFraction('0/0')).toBeUndefined();
    expect(parseFraction('invalid')).toBeUndefined();
    expect(parseFraction(undefined)).toBeUndefined();
  });
});

describe('parseFfprobeJson', () => {
  it('normalizes multi-stream MKV metadata', () => {
    const raw = JSON.stringify({
      format: {
        format_name: 'matroska,webm',
        format_long_name: 'Matroska / WebM',
        duration: '95.420000',
        bit_rate: '4500000',
        size: '53673750'
      },
      streams: [
        {
          index: 0,
          codec_type: 'video',
          codec_name: 'hevc',
          width: 1920,
          height: 1080,
          avg_frame_rate: '24000/1001',
          pix_fmt: 'yuv420p10le',
          disposition: { default: 1 }
        },
        {
          index: 1,
          codec_type: 'audio',
          codec_name: 'aac',
          sample_rate: '48000',
          channels: 2,
          channel_layout: 'stereo',
          tags: { language: 'deu', title: 'Deutsch' }
        },
        {
          index: 2,
          codec_type: 'subtitle',
          codec_name: 'subrip',
          tags: { LANGUAGE: 'eng' }
        }
      ]
    });

    const info = parseFfprobeJson(raw, '/tmp/film.mkv');
    expect(info.fileName).toBe('film.mkv');
    expect(info.hasVideo).toBe(true);
    expect(info.hasAudio).toBe(true);
    expect(info.hasSubtitles).toBe(true);
    expect(info.duration).toBeCloseTo(95.42, 2);
    expect(info.streams).toHaveLength(3);
    expect(info.streams[0]?.fps).toBeCloseTo(23.976, 3);
    expect(info.streams[1]?.language).toBe('deu');
    expect(info.streams[2]?.language).toBe('eng');
  });

  it('ignores embedded cover art when determining hasVideo for audio files', () => {
    const raw = JSON.stringify({
      format: { format_name: 'mp3', duration: '180.0' },
      streams: [
        { index: 0, codec_type: 'audio', codec_name: 'mp3', sample_rate: '44100', channels: 2 },
        { index: 1, codec_type: 'video', codec_name: 'mjpeg', width: 500, height: 500 }
      ]
    });

    const info = parseFfprobeJson(raw, '/music/song.mp3', 3_000_000);
    expect(info.hasAudio).toBe(true);
    expect(info.hasVideo).toBe(false);
    expect(info.fileSize).toBe(3_000_000);
  });
});
