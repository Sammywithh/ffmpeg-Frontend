import type {
  AudioCodec,
  ContainerFormat,
  EncodeOptions,
  EncoderDescriptor,
  Preset
} from './types';

export const AUDIO_ONLY_CONTAINERS: ReadonlySet<ContainerFormat> = new Set([
  'mp3',
  'flac',
  'opus',
  'wav'
]);

export const ANIMATED_IMAGE_CONTAINERS: ReadonlySet<ContainerFormat> = new Set(['gif', 'webp']);

export const VIDEO_ENCODER_CATALOG: readonly EncoderDescriptor[] = [
  { id: 'libx264', label: 'H.264 / AVC (x264 CPU)', family: 'h264' },
  { id: 'h264_nvenc', label: 'H.264 (NVIDIA NVENC)', family: 'h264', hardware: 'nvenc' },
  { id: 'h264_vaapi', label: 'H.264 (Linux VAAPI)', family: 'h264', hardware: 'vaapi' },
  {
    id: 'h264_videotoolbox',
    label: 'H.264 (Apple VideoToolbox)',
    family: 'h264',
    hardware: 'videotoolbox'
  },
  { id: 'h264_qsv', label: 'H.264 (Intel QuickSync)', family: 'h264', hardware: 'qsv' },
  { id: 'h264_amf', label: 'H.264 (AMD AMF)', family: 'h264', hardware: 'amf' },

  { id: 'libx265', label: 'H.265 / HEVC (x265 CPU)', family: 'h265' },
  { id: 'hevc_nvenc', label: 'H.265 / HEVC (NVIDIA NVENC)', family: 'h265', hardware: 'nvenc' },
  { id: 'hevc_vaapi', label: 'H.265 / HEVC (Linux VAAPI)', family: 'h265', hardware: 'vaapi' },
  {
    id: 'hevc_videotoolbox',
    label: 'H.265 / HEVC (Apple VideoToolbox)',
    family: 'h265',
    hardware: 'videotoolbox'
  },
  { id: 'hevc_qsv', label: 'H.265 / HEVC (Intel QuickSync)', family: 'h265', hardware: 'qsv' },
  { id: 'hevc_amf', label: 'H.265 / HEVC (AMD AMF)', family: 'h265', hardware: 'amf' },

  { id: 'libsvtav1', label: 'AV1 (SVT-AV1 CPU)', family: 'av1' },
  { id: 'av1_nvenc', label: 'AV1 (NVIDIA NVENC)', family: 'av1', hardware: 'nvenc' },
  { id: 'av1_vaapi', label: 'AV1 (Linux VAAPI)', family: 'av1', hardware: 'vaapi' },
  { id: 'av1_qsv', label: 'AV1 (Intel QuickSync)', family: 'av1', hardware: 'qsv' },
  { id: 'av1_amf', label: 'AV1 (AMD AMF)', family: 'av1', hardware: 'amf' },

  { id: 'libvpx-vp9', label: 'VP9 (libvpx CPU)', family: 'vp9' },
  { id: 'prores_ks', label: 'Apple ProRes 422', family: 'prores' },
  { id: 'libwebp', label: 'Animated WebP (libwebp)', family: 'webp' },
  { id: 'gif', label: 'Animated GIF (Palette)', family: 'gif' }
];

export const CONTAINER_ALLOWED_VIDEO_FAMILIES: Record<
  ContainerFormat,
  readonly EncoderDescriptor['family'][]
> = {
  mp4: ['h264', 'h265', 'av1'],
  mkv: ['h264', 'h265', 'av1', 'vp9'],
  webm: ['vp9', 'av1'],
  mov: ['h264', 'h265', 'prores'],
  gif: ['gif'],
  webp: ['webp'],
  mp3: [],
  flac: [],
  opus: [],
  wav: []
};

export const CONTAINER_ALLOWED_AUDIO_CODECS: Record<ContainerFormat, readonly AudioCodec[]> = {
  mp4: ['aac', 'libmp3lame', 'libopus'],
  mkv: ['aac', 'libopus', 'libmp3lame', 'flac', 'pcm_s16le'],
  webm: ['libopus'],
  mov: ['aac', 'pcm_s16le', 'libmp3lame'],
  mp3: ['libmp3lame'],
  flac: ['flac'],
  opus: ['libopus'],
  wav: ['pcm_s16le'],
  gif: [],
  webp: []
};

export const DEFAULT_ENCODE_OPTIONS: EncodeOptions = {
  container: 'mp4',
  videoMode: 'encode',
  videoCodec: 'libx264',
  qualityMode: 'crf',
  crf: 22,
  videoBitrateKbps: 4500,
  targetSizeMb: 25,
  speedPreset: 'medium',
  pixelFormat: 'yuv420p',
  fastStart: true,

  audioMode: 'encode',
  audioCodec: 'aac',
  audioBitrateKbps: 160,
  audioSampleRate: 'original',
  audioChannels: 'original',
  loudnorm: false,

  trimEnabled: false,
  trimStartSec: 0,
  trimEndSec: null,
  accurateSeek: false,

  scalePreset: 'original',
  customWidth: null,
  customHeight: null,
  keepAspectRatio: true,

  fps: 'original',
  rotate: 'none',
  deinterlace: false,
  crop: '',

  selectedStreams: null,
  stripMetadata: false,
  extraArgs: '',
  overwriteExisting: false,
  outputSuffix: '_converted'
};

export function cloneOptions(options: EncodeOptions): EncodeOptions {
  return {
    ...options,
    selectedStreams: options.selectedStreams ? [...options.selectedStreams] : null
  };
}

export function getDefaultVideoCodecForContainer(container: ContainerFormat): string {
  switch (container) {
    case 'webm':
      return 'libvpx-vp9';
    case 'gif':
      return 'gif';
    case 'webp':
      return 'libwebp';
    case 'mov':
    case 'mp4':
    case 'mkv':
    default:
      return 'libx264';
  }
}

export function getDefaultAudioCodecForContainer(container: ContainerFormat): AudioCodec {
  switch (container) {
    case 'webm':
    case 'opus':
      return 'libopus';
    case 'mp3':
      return 'libmp3lame';
    case 'flac':
      return 'flac';
    case 'wav':
      return 'pcm_s16le';
    case 'mov':
    case 'mp4':
    case 'mkv':
    default:
      return 'aac';
  }
}

export const BUILTIN_PRESETS: readonly Preset[] = [
  {
    id: 'web-mp4',
    name: 'Web MP4 (H.264)',
    nameDe: 'Web MP4 (H.264)',
    description: 'Universal playback across browsers, mobile, and desktop. CRF 22, AAC 160k.',
    descriptionDe: 'Universelle Wiedergabe in Browsern, Mobilgeräten und Desktop. CRF 22, AAC 160k.',
    category: 'general',
    builtIn: true,
    options: cloneOptions(DEFAULT_ENCODE_OPTIONS)
  },
  {
    id: 'remux-copy',
    name: 'Stream Copy / Fast Remux',
    nameDe: 'Stream Copy / Schnelles Remuxen',
    description: 'Re-wraps video and audio without re-encoding. Lossless and near-instant.',
    descriptionDe: 'Wechselt den Container ohne Neukodierung. Verlustfrei und nahezu sofort.',
    category: 'general',
    builtIn: true,
    options: {
      ...DEFAULT_ENCODE_OPTIONS,
      container: 'mkv',
      videoMode: 'copy',
      audioMode: 'copy',
      outputSuffix: '_remux'
    }
  },
  {
    id: 'compact-hevc',
    name: 'Compact HEVC (H.265)',
    nameDe: 'Kompakt HEVC (H.265)',
    description: 'Smaller files at high visual fidelity. Ideal for archiving.',
    descriptionDe: 'Kleinere Dateien bei hoher Bildqualität. Ideal zum Archivieren.',
    category: 'general',
    builtIn: true,
    options: {
      ...DEFAULT_ENCODE_OPTIONS,
      container: 'mp4',
      videoCodec: 'libx265',
      crf: 25,
      audioBitrateKbps: 128,
      outputSuffix: '_hevc'
    }
  },
  {
    id: 'modern-av1',
    name: 'Modern AV1 (MKV)',
    nameDe: 'Modernes AV1 (MKV)',
    description: 'Next-gen compression with SVT-AV1 and Opus audio.',
    descriptionDe: 'Moderne Kompression mit SVT-AV1 und Opus-Ton.',
    category: 'general',
    builtIn: true,
    options: {
      ...DEFAULT_ENCODE_OPTIONS,
      container: 'mkv',
      videoCodec: 'libsvtav1',
      crf: 30,
      speedPreset: 'medium',
      audioCodec: 'libopus',
      audioBitrateKbps: 128,
      outputSuffix: '_av1'
    }
  },
  {
    id: 'prores-edit',
    name: 'Edit-Ready ProRes 422',
    nameDe: 'Schnittfertig ProRes 422',
    description: 'Intra-frame mezzanine MOV with uncompressed PCM audio for NLE timelines.',
    descriptionDe: 'Schnittoptimiertes MOV-Format mit unkomprimiertem PCM-Audio.',
    category: 'general',
    builtIn: true,
    options: {
      ...DEFAULT_ENCODE_OPTIONS,
      container: 'mov',
      videoCodec: 'prores_ks',
      pixelFormat: 'auto',
      fastStart: false,
      audioCodec: 'pcm_s16le',
      outputSuffix: '_prores'
    }
  },
  {
    id: 'chat-8mb',
    name: 'Chat / Discord (8 MB)',
    nameDe: 'Chat / Discord (8 MB)',
    description: 'Calculates bitrate automatically to fit under 8 MB at 720p.',
    descriptionDe: 'Berechnet automatisch die Bitrate für unter 8 MB bei 720p.',
    category: 'delivery',
    builtIn: true,
    options: {
      ...DEFAULT_ENCODE_OPTIONS,
      container: 'mp4',
      videoCodec: 'libx264',
      qualityMode: 'targetSize',
      targetSizeMb: 7.7,
      scalePreset: '720p',
      audioBitrateKbps: 96,
      outputSuffix: '_8mb'
    }
  },
  {
    id: 'chat-25mb',
    name: 'Share Limit (25 MB)',
    nameDe: 'Upload-Limit (25 MB)',
    description: 'Targets 25 MB upload caps cleanly at 1080p.',
    descriptionDe: 'Optimiert auf 25-MB-Upload-Limits bei bis zu 1080p.',
    category: 'delivery',
    builtIn: true,
    options: {
      ...DEFAULT_ENCODE_OPTIONS,
      container: 'mp4',
      videoCodec: 'libx264',
      qualityMode: 'targetSize',
      targetSizeMb: 24.4,
      scalePreset: '1080p',
      audioBitrateKbps: 128,
      outputSuffix: '_25mb'
    }
  },
  {
    id: 'audio-mp3',
    name: 'Extract Audio (MP3 320k)',
    nameDe: 'Audio extrahieren (MP3 320k)',
    description: 'High-bitrate MP3 audio extraction with video stripped.',
    descriptionDe: 'Audio-Extraktion als MP3 mit 320 kbps ohne Videospur.',
    category: 'audio',
    builtIn: true,
    options: {
      ...DEFAULT_ENCODE_OPTIONS,
      container: 'mp3',
      videoMode: 'none',
      audioMode: 'encode',
      audioCodec: 'libmp3lame',
      audioBitrateKbps: 320,
      outputSuffix: '_audio'
    }
  },
  {
    id: 'audio-flac',
    name: 'Extract Lossless (FLAC)',
    nameDe: 'Audio verlustfrei (FLAC)',
    description: 'Lossless compressed audio extraction.',
    descriptionDe: 'Verlustfreie Audio-Extraktion als FLAC.',
    category: 'audio',
    builtIn: true,
    options: {
      ...DEFAULT_ENCODE_OPTIONS,
      container: 'flac',
      videoMode: 'none',
      audioMode: 'encode',
      audioCodec: 'flac',
      outputSuffix: '_lossless'
    }
  },
  {
    id: 'audio-opus',
    name: 'Extract Compact (Opus)',
    nameDe: 'Audio kompakt (Opus)',
    description: 'Modern transparent Opus audio at 128 kbps.',
    descriptionDe: 'Effizientes Opus-Audio mit 128 kbps.',
    category: 'audio',
    builtIn: true,
    options: {
      ...DEFAULT_ENCODE_OPTIONS,
      container: 'opus',
      videoMode: 'none',
      audioMode: 'encode',
      audioCodec: 'libopus',
      audioBitrateKbps: 128,
      outputSuffix: '_opus'
    }
  },
  {
    id: 'animated-webp',
    name: 'Animated WebP (720p)',
    nameDe: 'Animiertes WebP (720p)',
    description: 'Lightweight 15 fps WebP animation for web docs and issue trackers.',
    descriptionDe: 'Kompakte WebP-Animation (15 fps) für Web-Dokumentation.',
    category: 'animation',
    builtIn: true,
    options: {
      ...DEFAULT_ENCODE_OPTIONS,
      container: 'webp',
      videoCodec: 'libwebp',
      audioMode: 'none',
      scalePreset: '720p',
      fps: 15,
      crf: 24,
      outputSuffix: '_anim'
    }
  },
  {
    id: 'animated-gif',
    name: 'High-Quality GIF (Palette)',
    nameDe: 'Qualitäts-GIF (Palette)',
    description: 'Two-stage palettegen/paletteuse GIF at 15 fps and 480p.',
    descriptionDe: 'Zweistufiges Palette-GIF mit 15 fps und 480p.',
    category: 'animation',
    builtIn: true,
    options: {
      ...DEFAULT_ENCODE_OPTIONS,
      container: 'gif',
      videoCodec: 'gif',
      audioMode: 'none',
      scalePreset: '480p',
      fps: 15,
      outputSuffix: '_clip'
    }
  }
];
