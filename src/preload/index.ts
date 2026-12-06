import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type {
  AppSettings,
  EncodeOptions,
  FFmpegWorkbenchAPI,
  JobLogEvent,
  JobProgress,
  JobStatusEvent,
  MediaInfo,
  Preset,
  QueueStartJobInput
} from '@shared/types';

function subscribe<T>(channel: string, cb: (payload: T) => void): () => void {
  const listener = (_event: Electron.IpcRendererEvent, payload: T): void => {
    cb(payload);
  };
  ipcRenderer.on(channel, listener);
  return () => {
    ipcRenderer.removeListener(channel, listener);
  };
}

const api: FFmpegWorkbenchAPI = {
  getAppInfo: () => ipcRenderer.invoke('app:getInfo'),
  getEngineStatus: () => ipcRenderer.invoke('engine:getStatus'),
  refreshEngineStatus: () => ipcRenderer.invoke('engine:refresh'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateSettings: (patch: Partial<AppSettings>) => ipcRenderer.invoke('settings:update', patch),
  getPresets: () => ipcRenderer.invoke('presets:getAll'),
  savePreset: (preset: Omit<Preset, 'builtIn'>) => ipcRenderer.invoke('presets:save', preset),
  deletePreset: (id: string) => ipcRenderer.invoke('presets:delete', id),
  openMediaFilesDialog: () => ipcRenderer.invoke('dialog:openMediaFiles'),
  openOutputDirDialog: () => ipcRenderer.invoke('dialog:openOutputDir'),
  openBinaryFileDialog: (kind: 'ffmpeg' | 'ffprobe') =>
    ipcRenderer.invoke('dialog:openBinaryFile', kind),
  probeFiles: (filePaths: string[]) => ipcRenderer.invoke('media:probeFiles', filePaths),
  previewCommand: (
    inputPath: string,
    outputDir: string | null,
    options: EncodeOptions,
    mediaInfo: MediaInfo | null
  ) => ipcRenderer.invoke('command:preview', inputPath, outputDir, options, mediaInfo),
  startQueue: (jobs: QueueStartJobInput[]) => ipcRenderer.invoke('queue:start', jobs),
  cancelQueue: () => ipcRenderer.invoke('queue:cancel'),
  revealInFolder: (filePath: string) => ipcRenderer.invoke('shell:revealInFolder', filePath),
  getPathForFile: (file: File) => webUtils.getPathForFile(file),
  onJobProgress: (cb: (event: JobProgress) => void) => subscribe<JobProgress>('job:progress', cb),
  onJobStatus: (cb: (event: JobStatusEvent) => void) => subscribe<JobStatusEvent>('job:status', cb),
  onJobLog: (cb: (event: JobLogEvent) => void) => subscribe<JobLogEvent>('job:log', cb)
};

contextBridge.exposeInMainWorld('ffmpegWorkbench', api);
