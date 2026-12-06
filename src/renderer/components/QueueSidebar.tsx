import { Folder, FolderOpen, Play, Square, Trash2, X } from 'lucide-react';
import type { JobItem } from '@shared/types';
import type { TranslationKey } from '../i18n/translations';
import { formatBytes, formatDuration } from '../utils/format';

interface QueueSidebarProps {
  t: (key: TranslationKey) => string;
  jobs: JobItem[];
  selectedJobId: string | null;
  outputDir: string | null;
  isRunning: boolean;
  onSelectJob: (jobId: string) => void;
  onRemoveJob: (jobId: string) => void;
  onAddFiles: () => void;
  onPickOutputDir: () => void;
  onStartQueue: () => void;
  onCancelQueue: () => void;
  onClearDone: () => void;
  onRevealFile: (filePath: string) => void;
}

export function QueueSidebar({
  t,
  jobs,
  selectedJobId,
  outputDir,
  isRunning,
  onSelectJob,
  onRemoveJob,
  onAddFiles,
  onPickOutputDir,
  onStartQueue,
  onCancelQueue,
  onClearDone,
  onRevealFile
}: QueueSidebarProps) {
  const hasQueued = jobs.some((j) => j.status === 'queued' || j.status === 'failed' || j.status === 'cancelled');
  const hasDone = jobs.some((j) => j.status === 'completed' || j.status === 'failed' || j.status === 'cancelled');

  const statusBadge = (job: JobItem) => {
    switch (job.status) {
      case 'running':
        return (
          <span className="badge active mono">
            {job.progress ? `${job.progress.percent.toFixed(0)}%` : t('statusRunning')}
          </span>
        );
      case 'completed': {
        let delta = '';
        if (job.outputSizeBytes !== null && job.media.fileSize > 0) {
          const pct = Math.round(((job.outputSizeBytes - job.media.fileSize) / job.media.fileSize) * 100);
          delta = ` (${pct > 0 ? '+' : ''}${pct}%)`;
        }
        return <span className="badge ok mono">{t('statusCompleted')}{delta}</span>;
      }
      case 'failed':
        return <span className="badge err">{t('statusFailed')}</span>;
      case 'cancelled':
        return <span className="badge">{t('statusCancelled')}</span>;
      default:
        return <span className="badge">{t('statusQueued')}</span>;
    }
  };

  return (
    <aside className="queue-sidebar">
      <div className="sidebar-head">
        <span className="sidebar-title">{t('queueTitle')}</span>
        <span className="mono hint-text">{jobs.length}</span>
      </div>

      {jobs.length === 0 ? (
        <div className="queue-empty">
          <FolderOpen size={24} strokeWidth={1.5} />
          <strong>{t('queueEmptyTitle')}</strong>
          <p>{t('queueEmptyHint')}</p>
          <button type="button" className="btn" onClick={onAddFiles}>
            {t('addFiles')}
          </button>
        </div>
      ) : (
        <div className="queue-list scroller" role="list">
          {jobs.map((job) => {
            const videoStream = job.media.streams.find((s) => s.codecType === 'video' && s.width);
            const summary = [
              formatDuration(job.media.duration),
              videoStream ? `${videoStream.height}p` : 'Audio',
              formatBytes(job.media.fileSize)
            ].join(' · ');

            return (
              <div
                key={job.id}
                role="listitem"
                className={`queue-item ${job.id === selectedJobId ? 'selected' : ''}`}
                onClick={() => onSelectJob(job.id)}
              >
                <div className="queue-item-top">
                  <span className="queue-item-name" title={job.media.filePath}>
                    {job.media.fileName}
                  </span>
                  <div style={{ display: 'flex', gap: 2, flexShrink: 0 }}>
                    {job.status === 'completed' && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-icon"
                        title={t('revealInFolder')}
                        aria-label={t('revealInFolder')}
                        onClick={(e) => {
                          e.stopPropagation();
                          onRevealFile(job.outputPath);
                        }}
                      >
                        <Folder size={13} />
                      </button>
                    )}
                    {job.status !== 'running' && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-icon"
                        title={t('removeJob')}
                        aria-label={t('removeJob')}
                        onClick={(e) => {
                          e.stopPropagation();
                          onRemoveJob(job.id);
                        }}
                      >
                        <X size={13} />
                      </button>
                    )}
                  </div>
                </div>

                <div className="queue-item-meta">
                  <span className="mono">{summary}</span>
                  {statusBadge(job)}
                </div>

                {job.status === 'running' && (
                  <>
                    <div className="queue-progress-track">
                      <div
                        className="queue-progress-fill"
                        style={{ width: `${job.progress?.percent ?? 0}%` }}
                      />
                    </div>
                    {job.progress && (
                      <div className="queue-item-meta mono">
                        <span>
                          {job.progress.speed !== null ? `${job.progress.speed}x` : '—'}
                          {job.progress.fps !== null ? ` · ${job.progress.fps} fps` : ''}
                        </span>
                        <span>
                          {job.progress.etaSec !== null
                            ? `ETA ${formatDuration(job.progress.etaSec)}`
                            : ''}
                        </span>
                      </div>
                    )}
                  </>
                )}

                {job.status === 'failed' && job.error && (
                  <div className="hint-text" style={{ color: 'var(--status-err)', fontSize: 11 }}>
                    {job.error}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className="sidebar-footer">
        <button
          type="button"
          className="output-dir-btn"
          onClick={onPickOutputDir}
          disabled={isRunning}
          title={outputDir ?? t('sameAsSource')}
        >
          <span className="dir-text">
            {t('outputFolder')}: <strong>{outputDir ?? t('sameAsSource')}</strong>
          </span>
          <FolderOpen size={13} style={{ flexShrink: 0 }} />
        </button>

        <div className="sidebar-actions">
          {isRunning ? (
            <button type="button" className="btn btn-danger" onClick={onCancelQueue}>
              <Square size={13} />
              <span>{t('stopQueue')}</span>
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              disabled={!hasQueued}
              onClick={onStartQueue}
            >
              <Play size={13} />
              <span>{t('startQueue')}</span>
            </button>
          )}
          <button
            type="button"
            className="btn btn-icon"
            disabled={isRunning || !hasDone}
            title={t('clearDone')}
            aria-label={t('clearDone')}
            onClick={onClearDone}
          >
            <Trash2 size={13} />
          </button>
        </div>
      </div>
    </aside>
  );
}
