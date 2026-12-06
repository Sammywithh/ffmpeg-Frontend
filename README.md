# FFmpeg Workbench

A clean, cross-platform desktop frontend for **FFmpeg** built with Electron, React, and TypeScript—available for **Linux (Debian/Ubuntu `.deb` & `.AppImage`)**, **Windows 11 (`.exe` installer & portable)**, and **macOS (`.dmg`)**.

> [!NOTE]
> **AI-Assisted Development (Vibecoding):** This application was developed using vibecoding (AI-assisted software development). The codebase was AI-generated and subsequently subjected to a structured code review, hardened, and verified via unit tests and live FFmpeg integration tests. Use remains at your own risk; before deploying in production or critical workflows, please review the code at your own discretion.

---

## Interface

Designed as a quiet, utilitarian media workbench with automatic system Dark & Light studio themes (`light-dark()`), tabular monospace metrics, and zero visual clutter.

| Dark Studio Theme | Light Studio Theme |
| :---: | :---: |
| ![FFmpeg Workbench Dark Theme](docs/screenshot-dark.png) | ![FFmpeg Workbench Light Theme](docs/screenshot-light.png) |

---

## Key Features

- **Hybrid FFmpeg Engine (`Auto` / `System` / `Bundled` / `Custom`)**:
  - Automatically prefers a system-installed `ffmpeg` / `ffprobe` so all platform hardware encoders (`NVENC`, `VAAPI`, `VideoToolbox`, `QuickSync`, `AMF`) are detected and usable out of the box.
  - Ships `ffmpeg-static` and `ffprobe-static` bundled as an automatic zero-setup fallback—ideal for fresh Windows 11 systems without a global `ffmpeg` install.
  - Override paths or switch modes anytime in **Settings**.
- **3-Zone Studio Workbench**:
  - **Batch Queue**: Drag & drop files or select via native dialogs, inspect resolution/duration/size deltas, monitor live speed/FPS/ETA progress, and cancel cleanly with partial-file cleanup.
  - **Media Stage & Trim**: Embedded playback via an allowlisted `media://` byte-range protocol, In/Out trim timecodes (`HH:MM:SS.mmm`), and `ffprobe` stream readout.
  - **Parameter Inspector**: Curated built-in profiles (*Web MP4*, *Stream Copy / Fast Remux*, *Compact HEVC*, *Modern AV1*, *ProRes 422*, *8 MB / 25 MB Target Size*, *MP3/FLAC/Opus Audio Extract*, *Animated WebP / Palette GIF*), custom user presets, video/audio codecs, filters (scale, crop, rotate/flip, yadif deinterlace, FPS), stream `-map` selection, and safe extra flags.
- **Transparent Live CLI Dock**: View and copy the exact generated `ffmpeg` command at any time alongside real-time `stderr` logs.
- **Bilingual UI (EN / DE)**: Instant switching between English and German in the header or settings.

---

## Safety & Hardening Highlights

- **No Shell Execution**: Every `ffmpeg` and `ffprobe` invocation uses `spawn(..., { shell: false })` with deterministic argument arrays; extra arguments are validated through a strict quote-aware tokenizer that rejects shell metacharacters and control characters.
- **Sandboxed Renderer**: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, strict Content Security Policy, and blocked external navigation.
- **Allowlisted Media Protocol**: `media://` only serves UUID tokens registered from user-opened or dropped files, with HTTP `Range` support for seeking.
- **Non-Destructive Output Naming**: Defaults to `_converted` suffixes and refuses to overwrite or collide with the source file unless explicitly enabled.

---

## Installation

Download the installer for your operating system from the [Releases](../../releases) page:

| Platform | Package Formats |
| :--- | :--- |
| **Linux (Debian / Ubuntu)** | `.deb` (dpkg / apt) and `.AppImage` |
| **Windows 11** | `.exe` (NSIS Setup Installer) and Portable `.exe` |
| **macOS** | `.dmg` and `.zip` (`arm64` Apple Silicon & `x64` Intel) |

---

## Development & Building from Source

### Prerequisites

- **Node.js** `>= 22.0.0`
- **pnpm** `>= 11` (or Corepack)

### Run Locally

```bash
pnpm install
pnpm run dev
```

### Verification Commands

```bash
pnpm run lint              # ESLint checks
pnpm run typecheck         # TypeScript checks (main, preload, renderer, tests)
pnpm run test:unit         # Pure unit tests (command builder, parsers, resolver, store)
pnpm run test:integration  # Live FFmpeg/FFprobe transcode, trim, remux & cancel tests
pnpm run test              # Full test suite
pnpm run build             # Production electron-vite bundle
```

### Build Platform Installers

```bash
pnpm run package:linux     # Builds .deb and .AppImage into release/
pnpm run package:win       # Builds Windows NSIS & Portable .exe into release/
pnpm run package:mac       # Builds macOS .dmg and .zip into release/
```

---

## License

[GNU AGPL v3 or later](LICENSE) © 2026 Sammywithh
