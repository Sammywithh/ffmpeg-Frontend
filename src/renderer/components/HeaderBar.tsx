import { FolderPlus, Settings } from 'lucide-react';
import type { EngineStatus, LanguageCode } from '@shared/types';
import type { TranslationKey } from '../i18n/translations';

interface HeaderBarProps {
  t: (key: TranslationKey) => string;
  engineStatus: EngineStatus | null;
  language: LanguageCode;
  isRunning: boolean;
  onAddFiles: () => void;
  onToggleLanguage: () => void;
  onOpenSettings: () => void;
}

export function HeaderBar({
  t,
  engineStatus,
  language,
  isRunning,
  onAddFiles,
  onToggleLanguage,
  onOpenSettings
}: HeaderBarProps) {
  const sourceLabel = (() => {
    if (!engineStatus || engineStatus.ffmpegSource === 'missing') return t('engineMissing');
    if (engineStatus.ffmpegSource === 'system') return t('engineSystem');
    if (engineStatus.ffmpegSource === 'bundled') return t('engineBundled');
    return t('engineCustom');
  })();

  const hwBadge =
    engineStatus && engineStatus.hardwareEncoders.length > 0
      ? ` · ${engineStatus.hardwareEncoders.length} HW`
      : '';

  const shortVersion = engineStatus?.ffmpegVersion
    ? engineStatus.ffmpegVersion.split('-')[0]
    : null;

  return (
    <header className="header-bar">
      <div className="header-left">
        <div className="brand-lockup">
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
          >
            <rect
              x="2"
              y="3"
              width="20"
              height="18"
              rx="3"
              stroke="currentColor"
              strokeWidth="1.75"
            />
            <path d="M2 8.5H22" stroke="currentColor" strokeWidth="1.5" />
            <rect x="6" y="12" width="12" height="2.4" rx="1" fill="var(--accent)" />
            <rect x="6" y="16" width="7.5" height="2.2" rx="1" fill="currentColor" opacity="0.5" />
          </svg>
          <span>{t('appName')}</span>
        </div>

        <button
          type="button"
          className="btn btn-primary"
          onClick={onAddFiles}
          disabled={isRunning}
        >
          <FolderPlus size={14} />
          <span>{t('addFiles')}</span>
        </button>
      </div>

      <div className="header-right">
        <button
          type="button"
          className="engine-pill"
          onClick={onOpenSettings}
          title={engineStatus?.ffmpegPath ?? t('engineMissing')}
        >
          <span
            className={`status-dot ${!engineStatus || engineStatus.ffmpegSource === 'missing' ? 'missing' : ''}`}
          />
          <span className="mono">
            {shortVersion ? `FFmpeg ${shortVersion}` : 'FFmpeg'} · {sourceLabel}
            {hwBadge}
          </span>
        </button>

        <button
          type="button"
          className="btn mono"
          onClick={onToggleLanguage}
          aria-label={t('languageLabel')}
        >
          {language.toUpperCase()}
        </button>

        <button
          type="button"
          className="btn"
          onClick={onOpenSettings}
          aria-label={t('settings')}
        >
          <Settings size={14} />
          <span>{t('settings')}</span>
        </button>
      </div>
    </header>
  );
}
