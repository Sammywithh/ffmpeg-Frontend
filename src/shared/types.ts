export type BinaryMode = 'auto' | 'system' | 'bundled' | 'custom';
export type BinarySource = 'custom' | 'system' | 'bundled' | 'missing';
export type ThemeMode = 'system' | 'dark' | 'light';
export type LanguageCode = 'en' | 'de';

export type ContainerFormat =
  | 'mp4'
  | 'mkv'
  | 'webm'
  | 'mov'
  | 'mp3'
  | 'flac'
  | 'opus'
  | 'wav'
  | 'gif'
  | 'webp';

export type VideoMode = 'encode' | 'copy' | 'none';
export type AudioMode = 'encode' | 'copy' | 'none';
export type QualityMode = 'crf' | 'bitrate' | 'targetSize';
export type SpeedPreset = 'ultrafast' | 'veryfast' | 'fast' | 'medium' | 'slow' | 'veryslow';
export type PixelFormatOption = 'auto' | 'yuv420p' | 'yuv420p10le';
export type AudioCodec = 'aac' | 'libopus' | 'libmp3lame' | 'flac' | 'pcm_s16le';
export type ScalePreset = 'original' | '2160p' | '1440p' | '1080p' | '720p' | '480p' | 'custom';
export type RotateOption = 'none' | '90cw' | '90ccw' | '180' | 'hflip' | 'vflip';
export type HardwareAccelVendor = 'nvenc' | 'vaapi' | 'videotoolbox' | 'qsv' | 'amf';

export interface EncoderDescriptor {
  id: string;
  label: string;
  family: 'h264' | 'h265' | 'av1' | 'vp9' | 'prores' | 'gif' | 'webp';
  hardware?: HardwareAccelVendor;
}

export interface EngineStatus {
  ffmpegPath: string | null;
  ffprobePath: string | null;
  ffmpegSource: BinarySource;
  ffprobeSource: BinarySource;
  ffmpegVersion: string | null;
  bundledAvailable: boolean;
  systemAvailable: boolean;
  hardwareEncoders: string[];
  allEncoders: string[];
  hwaccels: string[];
  vaapiDeviceAvailable: boolean;
  error?: string;
}

export interface StreamInfo {
  index: number;
  codecType: 'video' | 'audio' | 'subtitle' | 'data' | 'attachment' | 'other';
  codecName: string;
  codecLongName?: string;
  width?: number;
  height?: number;
  fps?: number;
  pixFmt?: string;
  bitrate?: number;
  sampleRate?: number;
  channels?: number;
  channelLayout?: string;
  language?: string;
  title?: string;
  isDefault?: boolean;
}

export interface MediaInfo {
  filePath: string;
  fileName: string;
  fileSize: number;
  formatName: string;
  formatLongName: string;
  duration: number;
  bitrate: number;
  streams: StreamInfo[];
  hasVideo: boolean;
  hasAudio: boolean;
  hasSubtitles: boolean;
  previewToken?: string;
}

export interface EncodeOptions {
  container: ContainerFormat;
  videoMode: VideoMode;
  videoCodec: string;
  qualityMode: QualityMode;
  crf: number;
  videoBitrateKbps: number;
  targetSizeMb: number;
  speedPreset: SpeedPreset;
  pixelFormat: PixelFormatOption;
  fastStart: boolean;

  audioMode: AudioMode;
  audioCodec: AudioCodec;
  audioBitrateKbps: number;
  audioSampleRate: 'original' | 44100 | 48000;
  audioChannels: 'original' | 2 | 1;
  loudnorm: boolean;

  trimEnabled: boolean;
  trimStartSec: number;
  trimEndSec: number | null;
  accurateSeek: boolean;

  scalePreset: ScalePreset;
  customWidth: number | null;
  customHeight: number | null;
  keepAspectRatio: boolean;

  fps: 'original' | 60 | 30 | 24 | 15;
  rotate: RotateOption;
  deinterlace: boolean;
  crop: string;

  selectedStreams: number[] | null;
  stripMetadata: boolean;
  extraArgs: string;
  overwriteExisting: boolean;
  outputSuffix: string;
}

export interface Preset {
  id: string;
  name: string;
  nameDe?: string;
  description: string;
  descriptionDe?: string;
  category: 'general' | 'delivery' | 'audio' | 'animation' | 'custom';
  builtIn: boolean;
  options: EncodeOptions;
}

export type JobStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';

export interface JobProgress {
  jobId: string;
  percent: number;
  outTimeSec: number;
  fps: number | null;
  speed: number | null;
  bitrate: string | null;
  etaSec: number | null;
  totalSizeBytes: number | null;
}

export interface JobItem {
  id: string;
  media: MediaInfo;
  presetId: string | null;
  options: EncodeOptions;
  outputPath: string;
  status: JobStatus;
  progress: JobProgress | null;
  outputSizeBytes: number | null;
  error: string | null;
  logs: string[];
  startedAt: number | null;
  finishedAt: number | null;
}

export interface AppSettings {
  binaryMode: BinaryMode;
  customFfmpegPath: string;
  customFfprobePath: string;
  theme: ThemeMode;
  language: LanguageCode;
  defaultOutputDir: string | null;
  defaultOutputSuffix: string;
}

export interface CommandPreviewResult {
  commandLine: string;
  args: string[];
  outputPath: string;
  warnings: string[];
  error?: string;
}

export interface QueueStartJobInput {
  jobId: string;
  inputPath: string;
  outputDir: string | null;
  options: EncodeOptions;
  mediaInfo: MediaInfo;
}

export interface JobStatusEvent {
  jobId: string;
  status: JobStatus;
  outputPath: string;
  outputSizeBytes?: number | null;
  error?: string | null;
}

export interface JobLogEvent {
  jobId: string;
  line: string;
}

export interface AppInfo {
  version: string;
  platform: NodeJS.Platform;
  arch: string;
}

export interface FFmpegWorkbenchAPI {
  getAppInfo: () => Promise<AppInfo>;
  getEngineStatus: () => Promise<EngineStatus>;
  refreshEngineStatus: () => Promise<EngineStatus>;
  getSettings: () => Promise<AppSettings>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<AppSettings>;
  getPresets: () => Promise<Preset[]>;
  savePreset: (preset: Omit<Preset, 'builtIn'>) => Promise<Preset[]>;
  deletePreset: (id: string) => Promise<Preset[]>;
  openMediaFilesDialog: () => Promise<MediaInfo[]>;
  openOutputDirDialog: () => Promise<string | null>;
  openBinaryFileDialog: (kind: 'ffmpeg' | 'ffprobe') => Promise<string | null>;
  probeFiles: (filePaths: string[]) => Promise<MediaInfo[]>;
  previewCommand: (
    inputPath: string,
    outputDir: string | null,
    options: EncodeOptions,
    mediaInfo: MediaInfo | null
  ) => Promise<CommandPreviewResult>;
  startQueue: (jobs: QueueStartJobInput[]) => Promise<{ started: boolean }>;
  cancelQueue: () => Promise<void>;
  revealInFolder: (filePath: string) => Promise<void>;
  getPathForFile: (file: File) => string;
  onJobProgress: (cb: (event: JobProgress) => void) => () => void;
  onJobStatus: (cb: (event: JobStatusEvent) => void) => () => void;
  onJobLog: (cb: (event: JobLogEvent) => void) => () => void;
}
