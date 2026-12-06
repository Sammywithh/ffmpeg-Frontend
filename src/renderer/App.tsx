import { useCallback, useEffect, useMemo, useState, type DragEvent } from 'react';
import { DEFAULT_ENCODE_OPTIONS, cloneOptions } from '@shared/presets';
import type {
  AppSettings,
  CommandPreviewResult,
  EncodeOptions,
  EngineStatus,
  JobItem,
  MediaInfo,
  Preset,
  ThemeMode
} from '@shared/types';
import { CommandDock } from './components/CommandDock';
import { HeaderBar } from './components/HeaderBar';
import { InspectorPanel } from './components/InspectorPanel';
import { MediaStage } from './components/MediaStage';
import { PresetDialog } from './components/PresetDialog';
import { QueueSidebar } from './components/QueueSidebar';
import { SettingsDialog } from './components/SettingsDialog';
import { getTranslator } from './i18n/translations';

const INITIAL_SETTINGS: AppSettings = {
  binaryMode: 'auto',
  customFfmpegPath: '',
  customFfprobePath: '',
  theme: 'system',
  language: 'en',
  defaultOutputDir: null,
  defaultOutputSuffix: '_converted'
};

function applyThemeMeta(theme: ThemeMode): void {
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) {
    meta.setAttribute('content', theme === 'system' ? 'light dark' : theme);
  }
  try {
    if (theme === 'system') {
      localStorage.removeItem('color-scheme');
    } else {
      localStorage.setItem('color-scheme', theme);
    }
  } catch {
    // Ignore storage denial
  }
}

export function App() {
  const [settings, setSettings] = useState<AppSettings>(INITIAL_SETTINGS);
  const [engineStatus, setEngineStatus] = useState<EngineStatus | null>(null);
  const [presets, setPresets] = useState<Preset[]>([]);
  const [jobs, setJobs] = useState<JobItem[]>([]);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [outputDir, setOutputDir] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [presetDialogOpen, setPresetDialogOpen] = useState(false);
  const [commandPreview, setCommandPreview] = useState<CommandPreviewResult | null>(null);

  const api = window.ffmpegWorkbench;
  const t = useMemo(() => getTranslator(settings.language), [settings.language]);

  const selectedJob = useMemo(
    () => jobs.find((j) => j.id === selectedJobId) ?? null,
    [jobs, selectedJobId]
  );

  const isRunning = useMemo(() => jobs.some((j) => j.status === 'running'), [jobs]);

  useEffect(() => {
    let active = true;
    void (async () => {
      const [loadedSettings, loadedStatus, loadedPresets] = await Promise.all([
        api.getSettings(),
        api.getEngineStatus(),
        api.getPresets()
      ]);
      if (!active) return;
      setSettings(loadedSettings);
      setOutputDir(loadedSettings.defaultOutputDir);
      applyThemeMeta(loadedSettings.theme);
      setEngineStatus(loadedStatus);
      setPresets(loadedPresets);
    })();
    return () => {
      active = false;
    };
  }, [api]);

  useEffect(() => {
    const offProgress = api.onJobProgress((ev) => {
      setJobs((prev) =>
        prev.map((j) => (j.id === ev.jobId ? { ...j, progress: ev } : j))
      );
    });

    const offStatus = api.onJobStatus((ev) => {
      setJobs((prev) =>
        prev.map((j) => {
          if (j.id !== ev.jobId) return j;
          return {
            ...j,
            status: ev.status,
            outputPath: ev.outputPath,
            outputSizeBytes: ev.outputSizeBytes ?? j.outputSizeBytes,
            error: ev.error ?? null,
            progress: ev.status === 'completed' && j.progress
              ? { ...j.progress, percent: 100, etaSec: 0 }
              : j.progress,
            startedAt: ev.status === 'running' ? Date.now() : j.startedAt,
            finishedAt:
              ev.status === 'completed' || ev.status === 'failed' || ev.status === 'cancelled'
                ? Date.now()
                : j.finishedAt
          };
        })
      );
    });

    const offLog = api.onJobLog((ev) => {
      setJobs((prev) =>
        prev.map((j) => {
          if (j.id !== ev.jobId) return j;
          const nextLogs = j.logs.length >= 400 ? [...j.logs.slice(-300), ev.line] : [...j.logs, ev.line];
          return { ...j, logs: nextLogs };
        })
      );
    });

    return () => {
      offProgress();
      offStatus();
      offLog();
    };
  }, [api]);

  useEffect(() => {
    if (!selectedJob) {
      setCommandPreview(null);
      return;
    }
    let active = true;
    void api
      .previewCommand(
        selectedJob.media.filePath,
        outputDir,
        selectedJob.options,
        selectedJob.media
      )
      .then((res) => {
        if (active) setCommandPreview(res);
      });
    return () => {
      active = false;
    };
  }, [api, selectedJob, outputDir]);

  const appendProbedMedia = useCallback(
    (items: MediaInfo[]) => {
      if (items.length === 0) return;
      const newJobs: JobItem[] = items.map((media) => ({
        id: crypto.randomUUID(),
        media,
        presetId: 'web-mp4',
        options: {
          ...cloneOptions(DEFAULT_ENCODE_OPTIONS),
          outputSuffix: settings.defaultOutputSuffix || '_converted'
        },
        outputPath: '',
        status: 'queued',
        progress: null,
        outputSizeBytes: null,
        error: null,
        logs: [],
        startedAt: null,
        finishedAt: null
      }));
      setJobs((prev) => [...prev, ...newJobs]);
      setSelectedJobId((prev) => prev ?? newJobs[0]?.id ?? null);
    },
    [settings.defaultOutputSuffix]
  );

  const handleAddFiles = async () => {
    const media = await api.openMediaFilesDialog();
    appendProbedMedia(media);
  };

  const handleDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (isRunning) return;
    const files = Array.from(e.dataTransfer.files);
    const paths = files.map((f) => api.getPathForFile(f)).filter(Boolean);
    if (paths.length === 0) return;
    const probed = await api.probeFiles(paths);
    appendProbedMedia(probed);
  };

  const handleUpdateJobOptions = (patch: Partial<EncodeOptions>) => {
    if (!selectedJobId) return;
    setJobs((prev) =>
      prev.map((j) =>
        j.id === selectedJobId
          ? { ...j, presetId: null, options: { ...j.options, ...patch } }
          : j
      )
    );
  };

  const handleSelectPreset = (preset: Preset) => {
    if (!selectedJobId) return;
    setJobs((prev) =>
      prev.map((j) =>
        j.id === selectedJobId
          ? { ...j, presetId: preset.id, options: cloneOptions(preset.options) }
          : j
      )
    );
  };

  const handleApplyToAllQueued = () => {
    if (!selectedJob) return;
    setJobs((prev) =>
      prev.map((j) =>
        j.status === 'queued' || j.status === 'failed' || j.status === 'cancelled'
          ? {
              ...j,
              presetId: selectedJob.presetId,
              options: cloneOptions(selectedJob.options)
            }
          : j
      )
    );
  };

  const handleStartQueue = async () => {
    const runnable = jobs.filter(
      (j) => j.status === 'queued' || j.status === 'failed' || j.status === 'cancelled'
    );
    if (runnable.length === 0) return;

    setJobs((prev) =>
      prev.map((j) =>
        runnable.some((r) => r.id === j.id)
          ? { ...j, status: 'queued', progress: null, error: null, logs: [] }
          : j
      )
    );

    await api.startQueue(
      runnable.map((j) => ({
        jobId: j.id,
        inputPath: j.media.filePath,
        outputDir,
        options: j.options,
        mediaInfo: j.media
      }))
    );
  };

  const handleUpdateSettings = async (patch: Partial<AppSettings>) => {
    const next = await api.updateSettings(patch);
    setSettings(next);
    if (patch.theme !== undefined) {
      applyThemeMeta(next.theme);
    }
    if (patch.defaultOutputDir !== undefined) {
      setOutputDir(next.defaultOutputDir);
    }
    if (
      patch.binaryMode !== undefined ||
      patch.customFfmpegPath !== undefined ||
      patch.customFfprobePath !== undefined
    ) {
      const refreshed = await api.refreshEngineStatus();
      setEngineStatus(refreshed);
    }
  };

  const handleSavePreset = async (name: string, description: string) => {
    if (!selectedJob) return;
    const nextPresets = await api.savePreset({
      id: `custom-${Date.now()}`,
      name,
      description,
      category: 'custom',
      options: cloneOptions(selectedJob.options)
    });
    setPresets(nextPresets);
  };

  const handleDeletePreset = async (id: string) => {
    const nextPresets = await api.deletePreset(id);
    setPresets(nextPresets);
  };

  const handleRemoveJob = (jobId: string) => {
    setJobs((prev) => {
      const filtered = prev.filter((j) => j.id !== jobId);
      if (selectedJobId === jobId) {
        setSelectedJobId(filtered[0]?.id ?? null);
      }
      return filtered;
    });
  };

  const handleClearDone = () => {
    setJobs((prev) => {
      const kept = prev.filter((j) => j.status === 'queued' || j.status === 'running');
      if (selectedJobId && !kept.some((j) => j.id === selectedJobId)) {
        setSelectedJobId(kept[0]?.id ?? null);
      }
      return kept;
    });
  };

  return (
    <div
      className="workbench-shell"
      onDragOver={(e) => {
        e.preventDefault();
        if (!isRunning) setIsDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDragging(false);
      }}
      onDrop={(e) => void handleDrop(e)}
    >
      {isDragging && (
        <div className="drop-overlay">
          <div className="drop-overlay-box">
            <h2>{t('dropTitle')}</h2>
            <p>{t('dropSubtitle')}</p>
          </div>
        </div>
      )}

      <HeaderBar
        t={t}
        engineStatus={engineStatus}
        language={settings.language}
        isRunning={isRunning}
        onAddFiles={() => void handleAddFiles()}
        onToggleLanguage={() =>
          void handleUpdateSettings({ language: settings.language === 'en' ? 'de' : 'en' })
        }
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <main className="workspace-body">
        <QueueSidebar
          t={t}
          jobs={jobs}
          selectedJobId={selectedJobId}
          outputDir={outputDir}
          isRunning={isRunning}
          onSelectJob={setSelectedJobId}
          onRemoveJob={handleRemoveJob}
          onAddFiles={() => void handleAddFiles()}
          onPickOutputDir={async () => {
            const dir = await api.openOutputDirDialog();
            if (dir) setOutputDir(dir);
          }}
          onStartQueue={() => void handleStartQueue()}
          onCancelQueue={() => void api.cancelQueue()}
          onClearDone={handleClearDone}
          onRevealFile={(filePath) => void api.revealInFolder(filePath)}
        />

        <div className="main-column">
          <div className="workbench-scroll">
            <MediaStage
              t={t}
              job={selectedJob}
              onUpdateOptions={handleUpdateJobOptions}
            />
            <InspectorPanel
              t={t}
              language={settings.language}
              job={selectedJob}
              queueCount={jobs.length}
              presets={presets}
              engineStatus={engineStatus}
              onSelectPreset={handleSelectPreset}
              onDeletePreset={(id) => void handleDeletePreset(id)}
              onOpenSavePreset={() => setPresetDialogOpen(true)}
              onApplyToAllQueued={handleApplyToAllQueued}
              onUpdateOptions={handleUpdateJobOptions}
            />
          </div>

          <CommandDock
            t={t}
            preview={commandPreview}
            logs={selectedJob?.logs ?? []}
          />
        </div>
      </main>

      <SettingsDialog
        open={settingsOpen}
        t={t}
        settings={settings}
        engineStatus={engineStatus}
        onClose={() => setSettingsOpen(false)}
        onUpdateSettings={handleUpdateSettings}
        onRefreshEngine={async () => {
          const refreshed = await api.refreshEngineStatus();
          setEngineStatus(refreshed);
        }}
        onPickBinary={(kind) => api.openBinaryFileDialog(kind)}
        onPickOutputDir={() => api.openOutputDirDialog()}
      />

      <PresetDialog
        open={presetDialogOpen}
        t={t}
        onClose={() => setPresetDialogOpen(false)}
        onSave={handleSavePreset}
      />
    </div>
  );
}
export default App;
