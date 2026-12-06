import fs from 'node:fs/promises';
import path from 'node:path';
import { BUILTIN_PRESETS, DEFAULT_ENCODE_OPTIONS, cloneOptions } from '@shared/presets';
import type { AppSettings, BinaryMode, LanguageCode, Preset, ThemeMode } from '@shared/types';

export const DEFAULT_SETTINGS: AppSettings = {
  binaryMode: 'auto',
  customFfmpegPath: '',
  customFfprobePath: '',
  theme: 'system',
  language: 'en',
  defaultOutputDir: null,
  defaultOutputSuffix: '_converted'
};

interface PersistedConfig {
  settings: AppSettings;
  customPresets: Preset[];
}

const VALID_BINARY_MODES: ReadonlySet<BinaryMode> = new Set(['auto', 'system', 'bundled', 'custom']);
const VALID_THEMES: ReadonlySet<ThemeMode> = new Set(['system', 'dark', 'light']);
const VALID_LANGUAGES: ReadonlySet<LanguageCode> = new Set(['en', 'de']);

function sanitizeSettings(raw: Partial<AppSettings> | undefined, base: AppSettings): AppSettings {
  if (!raw || typeof raw !== 'object') return { ...base };
  return {
    binaryMode: VALID_BINARY_MODES.has(raw.binaryMode as BinaryMode)
      ? (raw.binaryMode as BinaryMode)
      : base.binaryMode,
    customFfmpegPath:
      typeof raw.customFfmpegPath === 'string' ? raw.customFfmpegPath : base.customFfmpegPath,
    customFfprobePath:
      typeof raw.customFfprobePath === 'string' ? raw.customFfprobePath : base.customFfprobePath,
    theme: VALID_THEMES.has(raw.theme as ThemeMode) ? (raw.theme as ThemeMode) : base.theme,
    language: VALID_LANGUAGES.has(raw.language as LanguageCode)
      ? (raw.language as LanguageCode)
      : base.language,
    defaultOutputDir:
      raw.defaultOutputDir === null || typeof raw.defaultOutputDir === 'string'
        ? raw.defaultOutputDir
        : base.defaultOutputDir,
    defaultOutputSuffix:
      typeof raw.defaultOutputSuffix === 'string'
        ? raw.defaultOutputSuffix
        : base.defaultOutputSuffix
  };
}

function sanitizePreset(raw: unknown): Preset | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Partial<Preset>;
  if (typeof candidate.id !== 'string' || !candidate.id.trim()) return null;
  if (typeof candidate.name !== 'string' || !candidate.name.trim()) return null;
  if (!candidate.options || typeof candidate.options !== 'object') return null;

  return {
    id: candidate.id.trim(),
    name: candidate.name.trim().slice(0, 80),
    description: typeof candidate.description === 'string' ? candidate.description.slice(0, 200) : '',
    category: 'custom',
    builtIn: false,
    options: {
      ...cloneOptions(DEFAULT_ENCODE_OPTIONS),
      ...candidate.options
    }
  };
}

export class SettingsStore {
  private readonly configPath: string;
  private state: PersistedConfig = {
    settings: { ...DEFAULT_SETTINGS },
    customPresets: []
  };
  private loaded = false;

  constructor(configPath: string) {
    this.configPath = configPath;
  }

  async load(): Promise<void> {
    if (this.loaded) return;
    try {
      const rawText = await fs.readFile(this.configPath, 'utf8');
      const parsed = JSON.parse(rawText) as Partial<PersistedConfig>;
      const settings = sanitizeSettings(parsed.settings, DEFAULT_SETTINGS);
      const customPresets = Array.isArray(parsed.customPresets)
        ? parsed.customPresets.map(sanitizePreset).filter((p): p is Preset => p !== null)
        : [];
      this.state = { settings, customPresets };
    } catch {
      this.state = {
        settings: { ...DEFAULT_SETTINGS },
        customPresets: []
      };
    }
    this.loaded = true;
  }

  private async persist(): Promise<void> {
    const dir = path.dirname(this.configPath);
    await fs.mkdir(dir, { recursive: true });
    const tmpPath = `${this.configPath}.tmp-${process.pid}-${Date.now()}`;
    await fs.writeFile(tmpPath, JSON.stringify(this.state, null, 2), 'utf8');
    await fs.rename(tmpPath, this.configPath);
  }

  async getSettings(): Promise<AppSettings> {
    await this.load();
    return { ...this.state.settings };
  }

  async updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
    await this.load();
    this.state.settings = sanitizeSettings(patch, this.state.settings);
    await this.persist();
    return { ...this.state.settings };
  }

  async getPresets(): Promise<Preset[]> {
    await this.load();
    return [...BUILTIN_PRESETS, ...this.state.customPresets];
  }

  async saveCustomPreset(input: Omit<Preset, 'builtIn'>): Promise<Preset[]> {
    await this.load();
    const cleaned = sanitizePreset({ ...input, builtIn: false });
    if (!cleaned) {
      throw new Error('Invalid preset payload.');
    }
    const idx = this.state.customPresets.findIndex((p) => p.id === cleaned.id);
    if (idx >= 0) {
      this.state.customPresets[idx] = cleaned;
    } else {
      this.state.customPresets.push(cleaned);
    }
    await this.persist();
    return this.getPresets();
  }

  async deleteCustomPreset(id: string): Promise<Preset[]> {
    await this.load();
    this.state.customPresets = this.state.customPresets.filter((p) => p.id !== id);
    await this.persist();
    return this.getPresets();
  }
}
