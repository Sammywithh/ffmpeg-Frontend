import { useEffect, useRef, useState } from 'react';
import { Film, Scissors } from 'lucide-react';
import type { EncodeOptions, JobItem } from '@shared/types';
import type { TranslationKey } from '../i18n/translations';
import {
  formatBitrate,
  formatBytes,
  formatDuration,
  formatTimecodeMs,
  parseTimecodeToSec
} from '../utils/format';

interface MediaStageProps {
  t: (key: TranslationKey) => string;
  job: JobItem | null;
  onUpdateOptions: (patch: Partial<EncodeOptions>) => void;
}

export function MediaStage({ t, job, onUpdateOptions }: MediaStageProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [previewError, setPreviewError] = useState(false);
  const [inText, setInText] = useState('00:00:00.000');
  const [outText, setOutText] = useState('00:00:00.000');

  useEffect(() => {
    setPreviewError(false);
  }, [job?.id]);

  useEffect(() => {
    if (!job) return;
    setInText(formatTimecodeMs(job.options.trimStartSec));
    const endVal = job.options.trimEndSec ?? job.media.duration;
    setOutText(formatTimecodeMs(endVal));
  }, [job]);

  if (!job) {
    return (
      <section className="media-stage scroller">
        <div className="stage-well">
          <div className="stage-placeholder">
            <Film size={28} strokeWidth={1.4} style={{ marginBottom: 8 }} />
            <h3>{t('noSelectionTitle')}</h3>
            <p>{t('noSelectionHint')}</p>
          </div>
        </div>
      </section>
    );
  }

  const { media, options } = job;
  const mediaUrl = media.previewToken ? `media://${media.previewToken}` : null;
  const videoStream = media.streams.find((s) => s.codecType === 'video' && s.width);
  const audioStream = media.streams.find((s) => s.codecType === 'audio');

  const getCurrentMediaTime = (): number => {
    const el = videoRef.current ?? audioRef.current;
    return el ? el.currentTime : 0;
  };

  const commitInTime = (raw: string) => {
    const sec = parseTimecodeToSec(raw);
    if (sec === null) {
      setInText(formatTimecodeMs(options.trimStartSec));
      return;
    }
    const clamped = Math.max(0, Math.min(sec, media.duration));
    onUpdateOptions({ trimEnabled: true, trimStartSec: clamped });
  };

  const commitOutTime = (raw: string) => {
    const sec = parseTimecodeToSec(raw);
    if (sec === null) {
      setOutText(formatTimecodeMs(options.trimEndSec ?? media.duration));
      return;
    }
    const clamped = Math.max(options.trimStartSec + 0.1, Math.min(sec, media.duration));
    onUpdateOptions({ trimEnabled: true, trimEndSec: clamped });
  };

  const effectiveClipSec = options.trimEnabled
    ? Math.max(0, (options.trimEndSec ?? media.duration) - options.trimStartSec)
    : media.duration;

  return (
    <section className="media-stage scroller">
      <div className="stage-well">
        {mediaUrl && !previewError ? (
          media.hasVideo ? (
            <video
              ref={videoRef}
              key={mediaUrl}
              src={mediaUrl}
              controls
              preload="metadata"
              onError={() => setPreviewError(true)}
            />
          ) : (
            <audio
              ref={audioRef}
              key={mediaUrl}
              src={mediaUrl}
              controls
              preload="metadata"
              onError={() => setPreviewError(true)}
            />
          )
        ) : (
          <div className="stage-placeholder">
            <Film size={26} strokeWidth={1.5} style={{ marginBottom: 8 }} />
            <h3>{t('previewUnavailableTitle')}</h3>
            <p>{t('previewUnavailableHint')}</p>
          </div>
        )}
      </div>

      <div className="trim-bar">
        <div className="trim-bar-row">
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={options.trimEnabled}
              onChange={(e) => {
                const enabled = e.target.checked;
                onUpdateOptions({
                  trimEnabled: enabled,
                  trimEndSec: enabled ? options.trimEndSec ?? media.duration : options.trimEndSec
                });
              }}
            />
            <Scissors size={13} />
            <span>{t('trimEnable')}</span>
          </label>

          <div className="trim-inputs">
            <button
              type="button"
              className="btn"
              onClick={() =>
                onUpdateOptions({ trimEnabled: true, trimStartSec: getCurrentMediaTime() })
              }
            >
              {t('setIn')}
            </button>
            <button
              type="button"
              className="btn"
              onClick={() =>
                onUpdateOptions({
                  trimEnabled: true,
                  trimEndSec: Math.max(options.trimStartSec + 0.1, getCurrentMediaTime())
                })
              }
            >
              {t('setOut')}
            </button>
          </div>
        </div>

        <div className="trim-bar-row">
          <div className="trim-inputs">
            <div className="trim-field">
              <span>{t('trimStart')}</span>
              <input
                type="text"
                aria-label={t('trimStart')}
                value={inText}
                onChange={(e) => setInText(e.target.value)}
                onBlur={(e) => commitInTime(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitInTime(inText);
                }}
              />
            </div>

            <div className="trim-field">
              <span>{t('trimEnd')}</span>
              <input
                type="text"
                aria-label={t('trimEnd')}
                value={outText}
                onChange={(e) => setOutText(e.target.value)}
                onBlur={(e) => commitOutTime(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitOutTime(outText);
                }}
              />
            </div>
          </div>

          <div className="mono hint-text">
            {t('clipLength')}: <strong>{formatDuration(effectiveClipSec)}</strong>
          </div>
        </div>
      </div>

      <div className="meta-strip">
        <div className="meta-cell">
          <div className="meta-cell-label">{t('metaFormat')}</div>
          <div className="meta-cell-value mono">{media.formatName.split(',')[0]?.toUpperCase()}</div>
        </div>
        <div className="meta-cell">
          <div className="meta-cell-label">{t('metaVideo')}</div>
          <div className="meta-cell-value mono" title={videoStream?.codecLongName}>
            {videoStream
              ? `${videoStream.codecName} · ${videoStream.width}×${videoStream.height}${
                  videoStream.fps ? ` · ${videoStream.fps}fps` : ''
                }`
              : t('none')}
          </div>
        </div>
        <div className="meta-cell">
          <div className="meta-cell-label">{t('metaAudio')}</div>
          <div className="meta-cell-value mono">
            {audioStream
              ? `${audioStream.codecName} · ${audioStream.channels ?? '?'}ch · ${
                  audioStream.sampleRate ? `${Math.round(audioStream.sampleRate / 1000)}kHz` : '—'
                }`
              : t('none')}
          </div>
        </div>
        <div className="meta-cell">
          <div className="meta-cell-label">{t('metaDuration')}</div>
          <div className="meta-cell-value mono">{formatDuration(media.duration)}</div>
        </div>
        <div className="meta-cell">
          <div className="meta-cell-label">{t('metaSize')}</div>
          <div className="meta-cell-value mono">
            {formatBytes(media.fileSize)} ({formatBitrate(media.bitrate)})
          </div>
        </div>
      </div>
    </section>
  );
}
