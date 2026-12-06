import { describe, expect, it } from 'vitest';
import { ProgressParser, parseTimeStringToSeconds } from '@core/progress-parser';

describe('parseTimeStringToSeconds', () => {
  it('parses HH:MM:SS.ms timestamps', () => {
    expect(parseTimeStringToSeconds('01:02:03.50')).toBeCloseTo(3723.5, 2);
    expect(parseTimeStringToSeconds('bad')).toBeNull();
  });
});

describe('ProgressParser', () => {
  it('parses chunked -progress pipe:1 updates and computes ETA and percentage', () => {
    const parser = new ProgressParser('job-1', 20);
    const part1 = 'frame=150\nfps=60.0\nbitrate=1200.5kbits/s\ntotal_size=1500000\nout_time_us=10000000\n';
    const part2 = 'speed=2.0x\nprogress=continue\n';

    expect(parser.pushStdoutChunk(part1)).toEqual([]);
    const events = parser.pushStdoutChunk(part2);
    expect(events).toHaveLength(1);
    expect(events[0]).toEqual({
      jobId: 'job-1',
      percent: 50,
      outTimeSec: 10,
      fps: 60,
      speed: 2,
      bitrate: '1200.5kbits/s',
      etaSec: 5,
      totalSizeBytes: 1500000
    });
  });

  it('emits 100% and 0 ETA on progress=end', () => {
    const parser = new ProgressParser('job-2', 12);
    const events = parser.pushStdoutChunk('out_time_us=12000000\nspeed=3.0x\nprogress=end\n');
    expect(events).toHaveLength(1);
    expect(events[0]?.percent).toBe(100);
    expect(events[0]?.etaSec).toBe(0);
  });
});
