import { useState } from 'react';
import { Check, ChevronDown, ChevronUp, Copy, Terminal } from 'lucide-react';
import type { CommandPreviewResult } from '@shared/types';
import type { TranslationKey } from '../i18n/translations';

interface CommandDockProps {
  t: (key: TranslationKey) => string;
  preview: CommandPreviewResult | null;
  logs: string[];
}

export function CommandDock({ t, preview, logs }: CommandDockProps) {
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    if (!preview?.commandLine) return;
    try {
      await navigator.clipboard.writeText(preview.commandLine);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore clipboard denial
    }
  };

  return (
    <section className="command-dock">
      <div className="command-dock-bar">
        <Terminal size={13} style={{ color: 'var(--text-secondary)', flexShrink: 0 }} />
        <span className="hint-text" style={{ fontWeight: 600, flexShrink: 0 }}>
          {t('commandLabel')}:
        </span>
        <div className="command-preview-inline" title={preview?.commandLine ?? ''}>
          {preview?.error
            ? preview.error
            : preview?.commandLine || 'ffmpeg —'}
        </div>

        {preview?.commandLine && (
          <button type="button" className="btn" onClick={() => void handleCopy()}>
            {copied ? <Check size={13} /> : <Copy size={13} />}
            <span>{copied ? t('copied') : t('copyCommand')}</span>
          </button>
        )}

        <button
          type="button"
          className="btn"
          aria-expanded={expanded}
          onClick={() => setExpanded((prev) => !prev)}
        >
          {expanded ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
          <span>{expanded ? t('hideDetails') : t('showDetails')}</span>
        </button>
      </div>

      {expanded && (
        <div className="command-dock-drawer scroller">
          {preview?.error && <div className="err-banner">{preview.error}</div>}
          {preview?.warnings.map((w, i) => (
            <div key={i} className="warn-banner">
              {w}
            </div>
          ))}
          {preview?.commandLine && (
            <div className="command-full-box">{preview.commandLine}</div>
          )}

          <div className="dialog-section-title" style={{ marginTop: 4 }}>
            {t('logsTitle')} ({logs.length})
          </div>
          <div className="log-lines">
            {logs.length === 0 ? (
              <span>{t('noLogsYet')}</span>
            ) : (
              logs.slice(-80).map((line, i) => <div key={i}>{line}</div>)
            )}
          </div>
        </div>
      )}
    </section>
  );
}
