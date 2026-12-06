import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';

const MIME_BY_EXT: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.avi': 'video/x-msvideo',
  '.ts': 'video/mp2t',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/opus',
  '.gif': 'image/gif',
  '.webp': 'image/webp'
};

export function getMediaMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  return MIME_BY_EXT[ext] ?? 'application/octet-stream';
}

export class MediaRegistry {
  private readonly tokenToPath = new Map<string, string>();
  private readonly pathToToken = new Map<string, string>();
  private readonly knownOutputPaths = new Set<string>();

  registerInputFile(filePath: string): string {
    const resolved = path.resolve(filePath);
    const existing = this.pathToToken.get(resolved);
    if (existing) {
      return existing;
    }
    const token = crypto.randomUUID();
    this.tokenToPath.set(token, resolved);
    this.pathToToken.set(resolved, token);
    return token;
  }

  registerOutputPath(filePath: string): void {
    this.knownOutputPaths.add(path.resolve(filePath));
  }

  isSessionKnownPath(filePath: string): boolean {
    const resolved = path.resolve(filePath);
    return this.pathToToken.has(resolved) || this.knownOutputPaths.has(resolved);
  }

  resolveToken(token: string): string | null {
    return this.tokenToPath.get(token) ?? null;
  }
}

export interface ByteRange {
  start: number;
  end: number;
}

export function parseHttpByteRange(rangeHeader: string | null, fileSize: number): ByteRange | 'invalid' | null {
  if (!rangeHeader) return null;
  const match = rangeHeader.trim().match(/^bytes=(\d*)-(\d*)$/i);
  if (!match) return 'invalid';

  const [, rawStart, rawEnd] = match;
  if (!rawStart && !rawEnd) return 'invalid';

  if (!rawStart && rawEnd) {
    // Suffix byte range: bytes=-500
    const suffixLen = Number(rawEnd);
    if (!Number.isFinite(suffixLen) || suffixLen <= 0 || fileSize <= 0) return 'invalid';
    const start = Math.max(0, fileSize - suffixLen);
    return { start, end: fileSize - 1 };
  }

  const start = Number(rawStart);
  const end = rawEnd ? Number(rawEnd) : fileSize - 1;
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start < 0 ||
    end < start ||
    start >= fileSize
  ) {
    return 'invalid';
  }

  return {
    start,
    end: Math.min(end, fileSize - 1)
  };
}

export async function createMediaResponse(
  request: Request,
  registry: MediaRegistry
): Promise<Response> {
  let token = '';
  try {
    const parsedUrl = new URL(request.url);
    token = parsedUrl.hostname;
  } catch {
    return new Response('Bad Request', { status: 400 });
  }

  const filePath = registry.resolveToken(token);
  if (!filePath) {
    return new Response('Forbidden', { status: 403 });
  }

  let stat: fs.Stats;
  try {
    stat = await fsp.stat(filePath);
    if (!stat.isFile()) {
      return new Response('Not Found', { status: 404 });
    }
  } catch {
    return new Response('Not Found', { status: 404 });
  }

  const contentType = getMediaMimeType(filePath);
  const fileSize = stat.size;
  const parsedRange = parseHttpByteRange(request.headers.get('range'), fileSize);

  if (parsedRange === 'invalid') {
    return new Response('Range Not Satisfiable', {
      status: 416,
      headers: { 'Content-Range': `bytes */${fileSize}` }
    });
  }

  if (parsedRange) {
    const chunkLength = parsedRange.end - parsedRange.start + 1;
    const nodeStream = fs.createReadStream(filePath, {
      start: parsedRange.start,
      end: parsedRange.end
    });
    const webStream = Readable.toWeb(nodeStream) as ReadableStream<Uint8Array>;
    return new Response(webStream, {
      status: 206,
      headers: {
        'Content-Type': contentType,
        'Content-Length': String(chunkLength),
        'Content-Range': `bytes ${parsedRange.start}-${parsedRange.end}/${fileSize}`,
        'Accept-Ranges': 'bytes'
      }
    });
  }

  const nodeStream = fs.createReadStream(filePath);
  const webStream = Readable.toWeb(nodeStream) as ReadableStream<Uint8Array>;
  return new Response(webStream, {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'Content-Length': String(fileSize),
      'Accept-Ranges': 'bytes'
    }
  });
}
