import fs from 'node:fs/promises';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { spawn, type ChildProcess } from 'node:child_process';
import {
  buildFfmpegCommand,
  computeOutputPath,
  getEffectiveDurationSec
} from '@core/command-builder';
import { ProgressParser } from '@core/progress-parser';
import type {
  JobLogEvent,
  JobProgress,
  JobStatusEvent,
  QueueStartJobInput
} from '@shared/types';

export interface JobRunnerEvents {
  progress: [JobProgress];
  status: [JobStatusEvent];
  log: [JobLogEvent];
  idle: [];
}

export class JobRunner extends EventEmitter<JobRunnerEvents> {
  private readonly getFfmpegPath: () => Promise<string | null>;
  private readonly onOutputRegistered?: (outputPath: string) => void;
  private running = false;
  private cancelRequested = false;
  private activeChild: ChildProcess | null = null;
  private activeOutputPath: string | null = null;
  private activeOutputExistedBefore = false;

  constructor(
    getFfmpegPath: () => Promise<string | null>,
    onOutputRegistered?: (outputPath: string) => void
  ) {
    super();
    this.getFfmpegPath = getFfmpegPath;
    this.onOutputRegistered = onOutputRegistered;
  }

  isRunning(): boolean {
    return this.running;
  }

  async startQueue(jobs: QueueStartJobInput[]): Promise<boolean> {
    if (this.running || jobs.length === 0) {
      return false;
    }

    const ffmpegPath = await this.getFfmpegPath();
    if (!ffmpegPath) {
      for (const job of jobs) {
        const outPath = computeOutputPath(job.inputPath, job.options, job.outputDir);
        this.emit('status', {
          jobId: job.jobId,
          status: 'failed',
          outputPath: outPath,
          error: 'FFmpeg binary not available.'
        });
      }
      return false;
    }

    this.running = true;
    this.cancelRequested = false;

    void this.processSequentially(ffmpegPath, jobs);
    return true;
  }

  private async processSequentially(ffmpegPath: string, jobs: QueueStartJobInput[]): Promise<void> {
    try {
      for (const job of jobs) {
        const outPath = computeOutputPath(job.inputPath, job.options, job.outputDir);
        if (this.cancelRequested) {
          this.emit('status', {
            jobId: job.jobId,
            status: 'cancelled',
            outputPath: outPath
          });
          continue;
        }
        await this.runSingleJob(ffmpegPath, job, outPath);
      }
    } finally {
      this.running = false;
      this.activeChild = null;
      this.activeOutputPath = null;
      this.emit('idle');
    }
  }

  private async runSingleJob(
    ffmpegPath: string,
    job: QueueStartJobInput,
    outputPath: string
  ): Promise<void> {
    const built = buildFfmpegCommand(job.inputPath, outputPath, job.options, job.mediaInfo);
    if (built.error) {
      this.emit('status', {
        jobId: job.jobId,
        status: 'failed',
        outputPath,
        error: built.error
      });
      return;
    }

    try {
      await fs.mkdir(path.dirname(outputPath), { recursive: true });
    } catch (err) {
      this.emit('status', {
        jobId: job.jobId,
        status: 'failed',
        outputPath,
        error: err instanceof Error ? err.message : 'Failed to create output directory.'
      });
      return;
    }

    this.activeOutputExistedBefore = await fs
      .access(outputPath)
      .then(() => true)
      .catch(() => false);

    if (this.activeOutputExistedBefore && !job.options.overwriteExisting) {
      this.emit('status', {
        jobId: job.jobId,
        status: 'failed',
        outputPath,
        error: `Output file already exists: ${path.basename(outputPath)}`
      });
      return;
    }

    if (this.cancelRequested) {
      this.emit('status', {
        jobId: job.jobId,
        status: 'cancelled',
        outputPath
      });
      return;
    }

    this.onOutputRegistered?.(outputPath);
    this.activeOutputPath = outputPath;

    this.emit('status', {
      jobId: job.jobId,
      status: 'running',
      outputPath
    });

    const targetDuration = getEffectiveDurationSec(job.options, job.mediaInfo.duration);
    const parser = new ProgressParser(job.jobId, targetDuration);

    await new Promise<void>((resolve) => {
      let stderrTail = '';
      let lastErrorLine = '';
      let settled = false;

      const child = spawn(ffmpegPath, built.args, {
        shell: false,
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe']
      });
      this.activeChild = child;

      const finish = async (code: number | null, spawnErr?: Error): Promise<void> => {
        if (settled) return;
        settled = true;
        this.activeChild = null;

        if (this.cancelRequested) {
          await this.cleanupPartialOutput();
          this.emit('status', {
            jobId: job.jobId,
            status: 'cancelled',
            outputPath
          });
          resolve();
          return;
        }

        if (spawnErr || code !== 0) {
          await this.cleanupPartialOutput();
          const msg = spawnErr?.message || lastErrorLine || `FFmpeg exited with code ${code ?? -1}`;
          this.emit('status', {
            jobId: job.jobId,
            status: 'failed',
            outputPath,
            error: msg
          });
          resolve();
          return;
        }

        let outputSizeBytes: number | null = null;
        try {
          const stat = await fs.stat(outputPath);
          outputSizeBytes = stat.size;
        } catch {
          outputSizeBytes = null;
        }

        this.emit('status', {
          jobId: job.jobId,
          status: 'completed',
          outputPath,
          outputSizeBytes
        });
        resolve();
      };

      child.stdout?.on('data', (chunk: Buffer) => {
        const updates = parser.pushStdoutChunk(chunk.toString('utf8'));
        for (const snap of updates) {
          this.emit('progress', snap);
        }
      });

      child.stderr?.on('data', (chunk: Buffer) => {
        stderrTail += chunk.toString('utf8');
        const lines = stderrTail.split(/\r?\n/);
        stderrTail = lines.pop() ?? '';
        for (const rawLine of lines) {
          const trimmed = rawLine.trim();
          if (!trimmed) continue;
          lastErrorLine = trimmed;
          this.emit('log', { jobId: job.jobId, line: trimmed });
        }
      });

      child.on('error', (err) => {
        void finish(-1, err);
      });

      child.on('close', (code) => {
        if (stderrTail.trim()) {
          lastErrorLine = stderrTail.trim();
          this.emit('log', { jobId: job.jobId, line: lastErrorLine });
        }
        void finish(code);
      });
    });
  }

  private async cleanupPartialOutput(): Promise<void> {
    if (!this.activeOutputPath) return;
    // Do not remove pre-existing files if overwriteExisting was true before cancellation
    if (this.activeOutputExistedBefore) return;
    try {
      await fs.unlink(this.activeOutputPath);
    } catch {
      // Ignore if file was never created
    }
  }

  async cancelAll(): Promise<void> {
    this.cancelRequested = true;
    const child = this.activeChild;
    if (!child || child.killed) return;

    try {
      child.stdin?.write('q\n');
    } catch {
      // Ignore broken pipe
    }

    await new Promise<void>((resolve) => {
      let done = false;
      const finish = (): void => {
        if (done) return;
        done = true;
        resolve();
      };

      child.once('close', finish);

      setTimeout(() => {
        if (done) return;
        try {
          child.kill('SIGTERM');
        } catch {
          // ignore
        }
      }, 600);

      setTimeout(() => {
        if (done) return;
        try {
          child.kill('SIGKILL');
        } catch {
          // ignore
        }
        finish();
      }, 3000);
    });
  }
}
