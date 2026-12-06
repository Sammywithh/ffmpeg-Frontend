import { useState, type KeyboardEvent } from 'react';
import { BookmarkPlus, CopyCheck, Trash2 } from 'lucide-react';
import {
  ANIMATED_IMAGE_CONTAINERS,
  AUDIO_ONLY_CONTAINERS,
  CONTAINER_ALLOWED_AUDIO_CODECS,
  CONTAINER_ALLOWED_VIDEO_FAMILIES,
  VIDEO_ENCODER_CATALOG,
  getDefaultAudioCodecForContainer,
  getDefaultVideoCodecForContainer
} from '@shared/presets';
import type {
  AudioCodec,
  ContainerFormat,
  EncodeOptions,
  EngineStatus,
  JobItem,
  LanguageCode,
  Preset
} from '@shared/types';
import type { TranslationKey } from '../i18n/translations';

type InspectorTab = 'presets' | 'video' | 'audio' | 'filters' | 'tracks';

const TAB_ORDER: readonly InspectorTab[] = ['presets', 'video', 'audio', 'filters', 'tracks'];

interface InspectorPanelProps {
  t: (key: TranslationKey) => string;
  language: LanguageCode;
  job: JobItem | null;
  queueCount: number;
  presets: Preset[];
  engineStatus: EngineStatus | null;
  onSelectPreset: (preset: Preset) => void;
  onDeletePreset: (id: string) => void;
  onOpenSavePreset: () => void;
  onApplyToAllQueued: () => void;
  onUpdateOptions: (patch: Partial<EncodeOptions>) => void;
}

const ALL_CONTAINERS: readonly ContainerFormat[] = [
  'mp4',
  'mkv',
  'webm',
  'mov',
  'mp3',
  'flac',
  'opus',
  'wav',
  'webp',
  'gif'
];

const AUDIO_CODEC_LABELS: Record<AudioCodec, string> = {
  aac: 'AAC (Advanced Audio)',
  libopus: 'Opus (libopus)',
  libmp3lame: 'MP3 (LAME)',
  flac: 'FLAC (Lossless)',
  pcm_s16le: 'PCM 16-bit WAV'
};

export function InspectorPanel({
  t,
  language,
  job,
  queueCount,
  presets,
  engineStatus,
  onSelectPreset,
  onDeletePreset,
  onOpenSavePreset,
  onApplyToAllQueued,
  onUpdateOptions
}: InspectorPanelProps) {
  const [activeTab, setActiveTab] = useState<InspectorTab>('presets');

  const handleTabKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const idx = TAB_ORDER.indexOf(activeTab);
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      const next = TAB_ORDER[(idx + 1) % TAB_ORDER.length]!;
      setActiveTab(next);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const prev = TAB_ORDER[(idx - 1 + TAB_ORDER.length) % TAB_ORDER.length]!;
      setActiveTab(prev);
    }
  };

  if (!job) {
    return (
      <section className="inspector-panel">
        <div className="inspector-top">
          <div className="tablist" role="tablist">
            <button type="button" role="tab" aria-selected="true" className="tab-btn">
              {t('tabPresets')}
            </button>
          </div>
        </div>
        <div className="inspector-body scroller">
          <p className="hint-text">{t('noSelectionHint')}</p>
        </div>
      </section>
    );
  }

  const { options, media } = job;
  const isAudioOnly = AUDIO_ONLY_CONTAINERS.has(options.container);
  const isAnimatedImg = ANIMATED_IMAGE_CONTAINERS.has(options.container);
  const allowedFamilies = CONTAINER_ALLOWED_VIDEO_FAMILIES[options.container];
  const compatibleEncoders = VIDEO_ENCODER_CATALOG.filter((enc) =>
    allowedFamilies.includes(enc.family)
  );
  const hwEncoderSet = new Set(engineStatus?.hardwareEncoders ?? []);
  const hwEncoders = compatibleEncoders.filter((e) => e.hardware && hwEncoderSet.has(e.id));
  const swEncoders = compatibleEncoders.filter((e) => !e.hardware);
  const allowedAudio = CONTAINER_ALLOWED_AUDIO_CODECS[options.container];

  const handleContainerChange = (nextContainer: ContainerFormat) => {
    const nextAudioOnly = AUDIO_ONLY_CONTAINERS.has(nextContainer);
    const nextAnimImg = ANIMATED_IMAGE_CONTAINERS.has(nextContainer);
    const patch: Partial<EncodeOptions> = { container: nextContainer };

    if (nextAudioOnly) {
      patch.videoMode = 'none';
      if (options.audioMode === 'none') patch.audioMode = 'encode';
    } else {
      if (options.videoMode === 'none') patch.videoMode = 'encode';
      const nextFamilies = CONTAINER_ALLOWED_VIDEO_FAMILIES[nextContainer];
      const currentDesc = VIDEO_ENCODER_CATALOG.find((e) => e.id === options.videoCodec);
      if (!currentDesc || !nextFamilies.includes(currentDesc.family)) {
        patch.videoCodec = getDefaultVideoCodecForContainer(nextContainer);
      }
    }

    if (nextAnimImg) {
      patch.audioMode = 'none';
      patch.videoMode = 'encode';
    } else {
      const nextAudioAllowed = CONTAINER_ALLOWED_AUDIO_CODECS[nextContainer];
      if (nextAudioAllowed.length > 0 && !nextAudioAllowed.includes(options.audioCodec)) {
        patch.audioCodec = getDefaultAudioCodecForContainer(nextContainer);
      }
      if (nextContainer === 'mp4' || nextContainer === 'mov') {
        patch.fastStart = true;
      }
    }

    onUpdateOptions(patch);
  };

  const effectiveDuration = options.trimEnabled
    ? Math.max(1, (options.trimEndSec ?? media.duration) - options.trimStartSec)
    : Math.max(1, media.duration);
  const audioKbpsForCalc = options.audioMode === 'none' ? 0 : options.audioBitrateKbps;
  const estTargetKbps = Math.max(
    100,
    Math.floor(
      (Math.max(0.1, options.targetSizeMb) * 8 * 1024 * 1024 * 0.95) / effectiveDuration / 1000 -
        audioKbpsForCalc
    )
  );

  const crfDescriptor =
    options.crf <= 17
      ? t('crfHintLossless')
      : options.crf <= 25
        ? t('crfHintBalanced')
        : t('crfHintCompact');

  const builtInPresets = presets.filter((p) => p.builtIn);
  const customPresets = presets.filter((p) => !p.builtIn);

  const toggleStreamIndex = (index: number, checked: boolean) => {
    const allIndices = media.streams.map((s) => s.index);
    const current = options.selectedStreams ?? allIndices;
    const next = checked
      ? [...new Set([...current, index])].sort((a, b) => a - b)
      : current.filter((i) => i !== index);
    onUpdateOptions({
      selectedStreams: next.length === allIndices.length ? null : next
    });
  };

  const tabLabel = (tab: InspectorTab): string => {
    switch (tab) {
      case 'presets':
        return t('tabPresets');
      case 'video':
        return t('tabVideo');
      case 'audio':
        return t('tabAudio');
      case 'filters':
        return t('tabFilters');
      case 'tracks':
        return t('tabTracks');
    }
  };

  return (
    <section className="inspector-panel">
      <div className="inspector-top">
        <div
          className="tablist"
          role="tablist"
          aria-label="Encoding parameters"
          onKeyDown={handleTabKeyDown}
        >
          {TAB_ORDER.map((tab) => (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={activeTab === tab}
              className="tab-btn"
              onClick={() => setActiveTab(tab)}
            >
              {tabLabel(tab)}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', gap: 6, paddingBottom: 6, flexShrink: 0 }}>
          {queueCount > 1 && (
            <button type="button" className="btn" onClick={onApplyToAllQueued}>
              <CopyCheck size={13} />
              <span>{t('applyToAll')}</span>
            </button>
          )}
          <button type="button" className="btn" onClick={onOpenSavePreset}>
            <BookmarkPlus size={13} />
            <span>{t('savePreset')}</span>
          </button>
        </div>
      </div>

      <div className="inspector-body scroller">
        {activeTab === 'presets' && (
          <div className="section-stack">
            <div className="dialog-section-title">{t('builtInPresets')}</div>
            <div className="preset-grid">
              {builtInPresets.map((preset) => {
                const label =
                  language === 'de' && preset.nameDe ? preset.nameDe : preset.name;
                const desc =
                  language === 'de' && preset.descriptionDe
                    ? preset.descriptionDe
                    : preset.description;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    className={`preset-card ${job.presetId === preset.id ? 'active' : ''}`}
                    onClick={() => onSelectPreset(preset)}
                  >
                    <div className="preset-card-title">
                      <span>{label}</span>
                      <span className="badge mono">.{preset.options.container}</span>
                    </div>
                    <div className="preset-card-desc">{desc}</div>
                  </button>
                );
              })}
            </div>

            {customPresets.length > 0 && (
              <>
                <div className="dialog-section-title">{t('customPresets')}</div>
                <div className="preset-grid">
                  {customPresets.map((preset) => (
                    <div
                      key={preset.id}
                      className={`preset-card ${job.presetId === preset.id ? 'active' : ''}`}
                    >
                      <div className="preset-card-title">
                        <button
                          type="button"
                          style={{
                            border: 'none',
                            background: 'transparent',
                            padding: 0,
                            fontWeight: 600,
                            textAlign: 'left',
                            flex: 1
                          }}
                          onClick={() => onSelectPreset(preset)}
                        >
                          {preset.name}
                        </button>
                        <span className="badge mono">.{preset.options.container}</span>
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon"
                          aria-label={t('deletePreset')}
                          onClick={() => onDeletePreset(preset.id)}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                      {preset.description && (
                        <div className="preset-card-desc">{preset.description}</div>
                      )}
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        {activeTab === 'video' && (
          <div className="section-stack">
            <div className="field-grid">
              <div className="field">
                <label htmlFor="container-select">{t('containerFormat')}</label>
                <select
                  id="container-select"
                  className="select mono"
                  value={options.container}
                  onChange={(e) => handleContainerChange(e.target.value as ContainerFormat)}
                >
                  {ALL_CONTAINERS.map((fmt) => (
                    <option key={fmt} value={fmt}>
                      .{fmt.toUpperCase()}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <span className="field-label">{t('videoMode')}</span>
                <div className="segmented">
                  {(['encode', 'copy', 'none'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      disabled={isAudioOnly && mode !== 'none'}
                      aria-pressed={options.videoMode === mode}
                      onClick={() => onUpdateOptions({ videoMode: mode })}
                    >
                      {mode === 'encode'
                        ? t('modeEncode')
                        : mode === 'copy'
                          ? t('modeCopy')
                          : t('modeNone')}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {!isAudioOnly && options.videoMode === 'encode' && (
              <>
                <div className="field-grid">
                  <div className="field full">
                    <label htmlFor="vcodec-select">{t('videoCodec')}</label>
                    <select
                      id="vcodec-select"
                      className="select"
                      value={options.videoCodec}
                      onChange={(e) => onUpdateOptions({ videoCodec: e.target.value })}
                    >
                      {hwEncoders.length > 0 && (
                        <optgroup label={t('hwEncodersGroup')}>
                          {hwEncoders.map((enc) => (
                            <option key={enc.id} value={enc.id}>
                              {enc.label}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      <optgroup label={t('swEncodersGroup')}>
                        {swEncoders.map((enc) => (
                          <option key={enc.id} value={enc.id}>
                            {enc.label}
                          </option>
                        ))}
                      </optgroup>
                    </select>
                  </div>

                  {!isAnimatedImg && options.videoCodec !== 'prores_ks' && (
                    <>
                      <div className="field full">
                        <span className="field-label">{t('qualityMode')}</span>
                        <div className="segmented">
                          <button
                            type="button"
                            aria-pressed={options.qualityMode === 'crf'}
                            onClick={() => onUpdateOptions({ qualityMode: 'crf' })}
                          >
                            {t('qualityCrf')}
                          </button>
                          <button
                            type="button"
                            aria-pressed={options.qualityMode === 'bitrate'}
                            onClick={() => onUpdateOptions({ qualityMode: 'bitrate' })}
                          >
                            {t('qualityBitrate')}
                          </button>
                          <button
                            type="button"
                            aria-pressed={options.qualityMode === 'targetSize'}
                            onClick={() => onUpdateOptions({ qualityMode: 'targetSize' })}
                          >
                            {t('qualityTargetSize')}
                          </button>
                        </div>
                      </div>

                      {options.qualityMode === 'crf' && (
                        <div className="field full">
                          <label htmlFor="crf-range">
                            <span>{t('crfValue')}</span>
                            <span className="mono">
                              {options.crf} ({crfDescriptor})
                            </span>
                          </label>
                          <div className="range-row">
                            <input
                              id="crf-range"
                              type="range"
                              min={12}
                              max={40}
                              step={1}
                              value={options.crf}
                              onChange={(e) =>
                                onUpdateOptions({ crf: Number(e.target.value) })
                              }
                            />
                          </div>
                        </div>
                      )}

                      {options.qualityMode === 'bitrate' && (
                        <div className="field">
                          <label htmlFor="vbitrate-input">{t('videoBitrateKbps')}</label>
                          <input
                            id="vbitrate-input"
                            type="number"
                            min={100}
                            max={150000}
                            step={100}
                            className="input mono"
                            value={options.videoBitrateKbps}
                            onChange={(e) =>
                              onUpdateOptions({
                                videoBitrateKbps: Math.max(100, Number(e.target.value) || 100)
                              })
                            }
                          />
                        </div>
                      )}

                      {options.qualityMode === 'targetSize' && (
                        <div className="field full">
                          <label htmlFor="tsize-input">
                            <span>{t('targetSizeMb')}</span>
                            <span className="mono">
                              {t('estimatedBitrate')}: {estTargetKbps} kbps
                            </span>
                          </label>
                          <input
                            id="tsize-input"
                            type="number"
                            min={1}
                            max={10000}
                            step={0.5}
                            className="input mono"
                            value={options.targetSizeMb}
                            onChange={(e) =>
                              onUpdateOptions({
                                targetSizeMb: Math.max(0.5, Number(e.target.value) || 1)
                              })
                            }
                          />
                        </div>
                      )}

                      <div className="field">
                        <label htmlFor="speed-select">{t('speedPreset')}</label>
                        <select
                          id="speed-select"
                          className="select"
                          value={options.speedPreset}
                          onChange={(e) =>
                            onUpdateOptions({
                              speedPreset: e.target.value as EncodeOptions['speedPreset']
                            })
                          }
                        >
                          <option value="ultrafast">Ultrafast</option>
                          <option value="veryfast">Veryfast</option>
                          <option value="fast">Fast</option>
                          <option value="medium">Medium</option>
                          <option value="slow">Slow</option>
                          <option value="veryslow">Veryslow</option>
                        </select>
                      </div>

                      <div className="field">
                        <label htmlFor="pixfmt-select">{t('pixelFormat')}</label>
                        <select
                          id="pixfmt-select"
                          className="select mono"
                          value={options.pixelFormat}
                          onChange={(e) =>
                            onUpdateOptions({
                              pixelFormat: e.target.value as EncodeOptions['pixelFormat']
                            })
                          }
                        >
                          <option value="yuv420p">yuv420p (8-bit Universal)</option>
                          <option value="yuv420p10le">yuv420p10le (10-bit)</option>
                          <option value="auto">Auto</option>
                        </select>
                      </div>
                    </>
                  )}
                </div>

                {(options.container === 'mp4' || options.container === 'mov') && (
                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={options.fastStart}
                      onChange={(e) => onUpdateOptions({ fastStart: e.target.checked })}
                    />
                    <span>{t('fastStart')}</span>
                  </label>
                )}
              </>
            )}
          </div>
        )}

        {activeTab === 'audio' && (
          <div className="section-stack">
            <div className="field">
              <span className="field-label">{t('audioMode')}</span>
              <div className="segmented">
                {(['encode', 'copy', 'none'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    disabled={isAnimatedImg && mode !== 'none'}
                    aria-pressed={options.audioMode === mode}
                    onClick={() => onUpdateOptions({ audioMode: mode })}
                  >
                    {mode === 'encode'
                      ? t('modeEncode')
                      : mode === 'copy'
                        ? t('modeCopy')
                        : t('modeNone')}
                  </button>
                ))}
              </div>
            </div>

            {!isAnimatedImg && options.audioMode === 'encode' && (
              <>
                <div className="field-grid">
                  <div className="field">
                    <label htmlFor="acodec-select">{t('audioCodec')}</label>
                    <select
                      id="acodec-select"
                      className="select"
                      value={options.audioCodec}
                      onChange={(e) =>
                        onUpdateOptions({ audioCodec: e.target.value as AudioCodec })
                      }
                    >
                      {allowedAudio.map((codec) => (
                        <option key={codec} value={codec}>
                          {AUDIO_CODEC_LABELS[codec]}
                        </option>
                      ))}
                    </select>
                  </div>

                  {options.audioCodec !== 'flac' && options.audioCodec !== 'pcm_s16le' && (
                    <div className="field">
                      <label htmlFor="abitrate-select">{t('audioBitrateKbps')}</label>
                      <select
                        id="abitrate-select"
                        className="select mono"
                        value={options.audioBitrateKbps}
                        onChange={(e) =>
                          onUpdateOptions({ audioBitrateKbps: Number(e.target.value) })
                        }
                      >
                        {[64, 96, 128, 160, 192, 256, 320].map((kbps) => (
                          <option key={kbps} value={kbps}>
                            {kbps} kbps
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="field">
                    <label htmlFor="srate-select">{t('sampleRate')}</label>
                    <select
                      id="srate-select"
                      className="select mono"
                      value={String(options.audioSampleRate)}
                      onChange={(e) => {
                        const val = e.target.value;
                        onUpdateOptions({
                          audioSampleRate:
                            val === 'original' ? 'original' : (Number(val) as 44100 | 48000)
                        });
                      }}
                    >
                      <option value="original">{t('original')}</option>
                      <option value="44100">44100 Hz</option>
                      <option value="48000">48000 Hz</option>
                    </select>
                  </div>

                  <div className="field">
                    <label htmlFor="channels-select">{t('channels')}</label>
                    <select
                      id="channels-select"
                      className="select"
                      value={String(options.audioChannels)}
                      onChange={(e) => {
                        const val = e.target.value;
                        onUpdateOptions({
                          audioChannels:
                            val === 'original' ? 'original' : (Number(val) as 1 | 2)
                        });
                      }}
                    >
                      <option value="original">{t('original')}</option>
                      <option value="2">{t('stereo')}</option>
                      <option value="1">{t('mono')}</option>
                    </select>
                  </div>
                </div>

                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={options.loudnorm}
                    onChange={(e) => onUpdateOptions({ loudnorm: e.target.checked })}
                  />
                  <span>{t('loudnorm')}</span>
                </label>
              </>
            )}
          </div>
        )}

        {activeTab === 'filters' && (
          <div className="section-stack">
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={options.accurateSeek}
                onChange={(e) => onUpdateOptions({ accurateSeek: e.target.checked })}
              />
              <span>{t('trimAccurate')}</span>
            </label>

            <div className="field-grid">
              <div className="field">
                <label htmlFor="scale-select">{t('resolution')}</label>
                <select
                  id="scale-select"
                  className="select"
                  value={options.scalePreset}
                  onChange={(e) =>
                    onUpdateOptions({
                      scalePreset: e.target.value as EncodeOptions['scalePreset']
                    })
                  }
                >
                  <option value="original">{t('original')}</option>
                  <option value="2160p">4K (2160p)</option>
                  <option value="1440p">1440p</option>
                  <option value="1080p">1080p</option>
                  <option value="720p">720p</option>
                  <option value="480p">480p</option>
                  <option value="custom">Custom</option>
                </select>
              </div>

              <div className="field">
                <label htmlFor="fps-select">{t('frameRate')}</label>
                <select
                  id="fps-select"
                  className="select mono"
                  value={String(options.fps)}
                  onChange={(e) => {
                    const val = e.target.value;
                    onUpdateOptions({
                      fps: val === 'original' ? 'original' : (Number(val) as 60 | 30 | 24 | 15)
                    });
                  }}
                >
                  <option value="original">{t('original')}</option>
                  <option value="60">60 fps</option>
                  <option value="30">30 fps</option>
                  <option value="24">24 fps</option>
                  <option value="15">15 fps</option>
                </select>
              </div>

              {options.scalePreset === 'custom' && (
                <>
                  <div className="field">
                    <label htmlFor="cw-input">{t('customWidth')}</label>
                    <input
                      id="cw-input"
                      type="number"
                      min={16}
                      max={7680}
                      step={2}
                      className="input mono"
                      value={options.customWidth ?? ''}
                      onChange={(e) =>
                        onUpdateOptions({
                          customWidth: e.target.value ? Number(e.target.value) : null
                        })
                      }
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="ch-input">{t('customHeight')}</label>
                    <input
                      id="ch-input"
                      type="number"
                      min={16}
                      max={4320}
                      step={2}
                      className="input mono"
                      value={options.customHeight ?? ''}
                      onChange={(e) =>
                        onUpdateOptions({
                          customHeight: e.target.value ? Number(e.target.value) : null
                        })
                      }
                    />
                  </div>
                  <div className="field full">
                    <label className="checkbox-row">
                      <input
                        type="checkbox"
                        checked={options.keepAspectRatio}
                        onChange={(e) =>
                          onUpdateOptions({ keepAspectRatio: e.target.checked })
                        }
                      />
                      <span>{t('keepAspect')}</span>
                    </label>
                  </div>
                </>
              )}

              <div className="field">
                <label htmlFor="rotate-select">{t('rotation')}</label>
                <select
                  id="rotate-select"
                  className="select"
                  value={options.rotate}
                  onChange={(e) =>
                    onUpdateOptions({ rotate: e.target.value as EncodeOptions['rotate'] })
                  }
                >
                  <option value="none">{t('rotateNone')}</option>
                  <option value="90cw">{t('rotate90cw')}</option>
                  <option value="90ccw">{t('rotate90ccw')}</option>
                  <option value="180">{t('rotate180')}</option>
                  <option value="hflip">{t('rotateHflip')}</option>
                  <option value="vflip">{t('rotateVflip')}</option>
                </select>
              </div>

              <div className="field">
                <label htmlFor="crop-input">{t('cropLabel')}</label>
                <input
                  id="crop-input"
                  type="text"
                  className="input mono"
                  placeholder={t('cropPlaceholder')}
                  value={options.crop}
                  onChange={(e) => onUpdateOptions({ crop: e.target.value })}
                />
              </div>
            </div>

            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={options.deinterlace}
                onChange={(e) => onUpdateOptions({ deinterlace: e.target.checked })}
              />
              <span>{t('deinterlace')}</span>
            </label>
          </div>
        )}

        {activeTab === 'tracks' && (
          <div className="section-stack">
            <div className="field">
              <span className="field-label">{t('streamSelection')}</span>
              <label className="checkbox-row" style={{ marginBottom: 4 }}>
                <input
                  type="checkbox"
                  checked={options.selectedStreams === null}
                  onChange={(e) =>
                    onUpdateOptions({
                      selectedStreams: e.target.checked
                        ? null
                        : media.streams.map((s) => s.index)
                    })
                  }
                />
                <span>{t('streamAllDefault')}</span>
              </label>

              {media.streams.map((stream) => {
                const isChecked =
                  options.selectedStreams === null ||
                  options.selectedStreams.includes(stream.index);
                return (
                  <label key={stream.index} className="stream-row">
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={(e) => toggleStreamIndex(stream.index, e.target.checked)}
                    />
                    <span className="badge mono">0:{stream.index}</span>
                    <span className="mono" style={{ fontWeight: 600 }}>
                      {stream.codecType.toUpperCase()}
                    </span>
                    <span className="mono">{stream.codecName}</span>
                    <span className="hint-text">
                      {[
                        stream.width && stream.height ? `${stream.width}×${stream.height}` : null,
                        stream.channels ? `${stream.channels}ch` : null,
                        stream.language,
                        stream.title
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </label>
                );
              })}
            </div>

            <div className="field-grid">
              <div className="field">
                <label htmlFor="suffix-input">{t('outputSuffix')}</label>
                <input
                  id="suffix-input"
                  type="text"
                  className="input mono"
                  value={options.outputSuffix}
                  onChange={(e) => onUpdateOptions({ outputSuffix: e.target.value })}
                />
              </div>

              <div className="field">
                <label htmlFor="extra-args-input">{t('extraArgs')}</label>
                <input
                  id="extra-args-input"
                  type="text"
                  className="input mono"
                  placeholder={t('extraArgsPlaceholder')}
                  value={options.extraArgs}
                  onChange={(e) => onUpdateOptions({ extraArgs: e.target.value })}
                />
              </div>
            </div>

            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={options.stripMetadata}
                onChange={(e) => onUpdateOptions({ stripMetadata: e.target.checked })}
              />
              <span>{t('stripMetadata')}</span>
            </label>

            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={options.overwriteExisting}
                onChange={(e) => onUpdateOptions({ overwriteExisting: e.target.checked })}
              />
              <span>{t('overwriteExisting')}</span>
            </label>
          </div>
        )}
      </div>
    </section>
  );
}
