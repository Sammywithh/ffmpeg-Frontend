import { useEffect, useRef, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import type { AppSettings, BinaryMode, EngineStatus, LanguageCode, ThemeMode } from '@shared/types';
import type { TranslationKey } from '../i18n/translations';

interface SettingsDialogProps {
  open: boolean;
  t: (key: TranslationKey) => string;
  settings: AppSettings;
  engineStatus: EngineStatus | null;
  onClose: () => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onRefreshEngine: () => Promise<void>;
  onPickBinary: (kind: 'ffmpeg' | 'ffprobe') => Promise<string | null>;
  onPickOutputDir: () => Promise<string | null>;
}

export function SettingsDialog({
  open,
  t,
  settings,
  engineStatus,
  onClose,
  onUpdateSettings,
  onRefreshEngine,
  onPickBinary,
  onPickOutputDir
}: SettingsDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const pressedOutsideRef = useRef(false);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const isOutsideDialog = (e: React.PointerEvent<HTMLDialogElement>): boolean => {
    const dialog = dialogRef.current;
    if (!dialog) return false;
    const rect = dialog.getBoundingClientRect();
    return (
      e.clientX < rect.left ||
      e.clientX > rect.right ||
      e.clientY < rect.top ||
      e.clientY > rect.bottom
    );
  };

  const handleBackdropPointerDown = (e: React.PointerEvent<HTMLDialogElement>) => {
    pressedOutsideRef.current = isOutsideDialog(e);
  };

  const handleBackdropPointerUp = (e: React.PointerEvent<HTMLDialogElement>) => {
    if (pressedOutsideRef.current && isOutsideDialog(e)) {
      onClose();
    }
    pressedOutsideRef.current = false;
  };

  const handleRescan = async () => {
    setRefreshing(true);
    try {
      await onRefreshEngine();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="studio-dialog"
      aria-labelledby="settings-dialog-title"
      onClose={onClose}
      onPointerDown={handleBackdropPointerDown}
      onPointerUp={handleBackdropPointerUp}
    >
      <div className="dialog-header">
        <h1 id="settings-dialog-title">{t('settingsTitle')}</h1>
        <button
          type="button"
          className="btn btn-ghost btn-icon"
          aria-label={t('close')}
          onClick={onClose}
        >
          <X size={15} />
        </button>
      </div>

      <div className="dialog-body scroller">
        <div className="dialog-section">
          <div className="dialog-section-title">{t('engineSection')}</div>

          <div className="field">
            <label htmlFor="binary-mode-select">{t('binaryModeLabel')}</label>
            <select
              id="binary-mode-select"
              className="select"
              value={settings.binaryMode}
              onChange={(e) =>
                void onUpdateSettings({ binaryMode: e.target.value as BinaryMode })
              }
            >
              <option value="auto">{t('modeAuto')}</option>
              <option value="system">{t('modeSystem')}</option>
              <option value="bundled">{t('modeBundled')}</option>
              <option value="custom">{t('modeCustom')}</option>
            </select>
          </div>

          {settings.binaryMode === 'custom' && (
            <>
              <div className="field">
                <label htmlFor="custom-ffmpeg-input">{t('customFfmpegPath')}</label>
                <div className="path-picker-row">
                  <input
                    id="custom-ffmpeg-input"
                    type="text"
                    className="input mono"
                    value={settings.customFfmpegPath}
                    onChange={(e) =>
                      void onUpdateSettings({ customFfmpegPath: e.target.value })
                    }
                  />
                  <button
                    type="button"
                    className="btn"
                    onClick={async () => {
                      const picked = await onPickBinary('ffmpeg');
                      if (picked) await onUpdateSettings({ customFfmpegPath: picked });
                    }}
                  >
                    {t('browse')}
                  </button>
                </div>
              </div>

              <div className="field">
                <label htmlFor="custom-ffprobe-input">{t('customFfprobePath')}</label>
                <div className="path-picker-row">
                  <input
                    id="custom-ffprobe-input"
                    type="text"
                    className="input mono"
                    value={settings.customFfprobePath}
                    onChange={(e) =>
                      void onUpdateSettings({ customFfprobePath: e.target.value })
                    }
                  />
                  <button
                    type="button"
                    className="btn"
                    onClick={async () => {
                      const picked = await onPickBinary('ffprobe');
                      if (picked) await onUpdateSettings({ customFfprobePath: picked });
                    }}
                  >
                    {t('browse')}
                  </button>
                </div>
              </div>
            </>
          )}

          <div className="meta-cell">
            <div className="meta-cell-label">
              {t('activeFfmpeg')} ({engineStatus?.ffmpegSource ?? 'missing'})
            </div>
            <div className="meta-cell-value mono" title={engineStatus?.ffmpegPath ?? ''}>
              {engineStatus?.ffmpegPath ?? t('engineMissing')}
            </div>
          </div>

          <div className="meta-cell">
            <div className="meta-cell-label">
              {t('activeFfprobe')} ({engineStatus?.ffprobeSource ?? 'missing'})
            </div>
            <div className="meta-cell-value mono" title={engineStatus?.ffprobePath ?? ''}>
              {engineStatus?.ffprobePath ?? t('engineMissing')}
            </div>
          </div>

          <div className="meta-cell">
            <div className="meta-cell-label">{t('detectedHwEncoders')}</div>
            <div className="meta-cell-value mono">
              {engineStatus && engineStatus.hardwareEncoders.length > 0
                ? engineStatus.hardwareEncoders.join(', ')
                : t('noHwEncoders')}
            </div>
          </div>

          <div>
            <button
              type="button"
              className="btn"
              disabled={refreshing}
              onClick={() => void handleRescan()}
            >
              <RefreshCw size={13} />
              <span>{t('rescanEngine')}</span>
            </button>
          </div>
        </div>

        <div className="dialog-section">
          <div className="dialog-section-title">{t('appearanceSection')}</div>
          <div className="field-grid">
            <div className="field">
              <label htmlFor="theme-select">{t('themeLabel')}</label>
              <select
                id="theme-select"
                className="select"
                value={settings.theme}
                onChange={(e) =>
                  void onUpdateSettings({ theme: e.target.value as ThemeMode })
                }
              >
                <option value="system">{t('themeSystem')}</option>
                <option value="dark">{t('themeDark')}</option>
                <option value="light">{t('themeLight')}</option>
              </select>
            </div>

            <div className="field">
              <label htmlFor="lang-select">{t('languageLabel')}</label>
              <select
                id="lang-select"
                className="select"
                value={settings.language}
                onChange={(e) =>
                  void onUpdateSettings({ language: e.target.value as LanguageCode })
                }
              >
                <option value="en">English</option>
                <option value="de">Deutsch</option>
              </select>
            </div>
          </div>
        </div>

        <div className="dialog-section">
          <div className="dialog-section-title">{t('defaultsSection')}</div>
          <div className="field">
            <span className="field-label">{t('defaultOutputDir')}</span>
            <div className="path-picker-row">
              <input
                type="text"
                readOnly
                className="input mono"
                value={settings.defaultOutputDir ?? t('sameAsSource')}
              />
              <button
                type="button"
                className="btn"
                onClick={async () => {
                  const picked = await onPickOutputDir();
                  if (picked) await onUpdateSettings({ defaultOutputDir: picked });
                }}
              >
                {t('browse')}
              </button>
              {settings.defaultOutputDir && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => void onUpdateSettings({ defaultOutputDir: null })}
                >
                  {t('resetSameAsSource')}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="dialog-footer">
        <button type="button" className="btn btn-primary" autoFocus onClick={onClose}>
          {t('close')}
        </button>
      </div>
    </dialog>
  );
}
