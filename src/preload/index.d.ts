import type { FFmpegWorkbenchAPI } from '@shared/types';

declare global {
  interface Window {
    ffmpegWorkbench: FFmpegWorkbenchAPI;
  }
}

export {};
