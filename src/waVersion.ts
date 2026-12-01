import type { WAVersion } from "baileys";

/**
 * Versión de WhatsApp Web probada el 1-dic-2026 (handshake con QR y
 * reconexión de sesiones vinculadas). Desde el 30-nov WhatsApp rechaza con 405
 * la que trae baileys 7.0.0-rc14 ([2, 3000, 1043857760]).
 */
export const FALLBACK_WA_VERSION: WAVersion = [2, 3000, 1056616254];

const DEFAULT_TIMEOUT_MS = 5_000;

type LatestWaVersion = { version: WAVersion; isLatest: boolean; error?: unknown };

export type ResolveWaVersionOptions = {
  /** Versión fija pasada por configuración: gana sobre todo lo demás. */
  configured?: WAVersion;
  /** Consulta la versión que sirve web.whatsapp.com (fetchLatestWaWebVersion). */
  fetchLatest: () => Promise<LatestWaVersion>;
  timeoutMs?: number;
  log: (message: string) => void;
};

let cachedLiveVersion: WAVersion | undefined;

export const resetWaVersionCache = (): void => {
  cachedLiveVersion = undefined;
};

const isNewerOrEqual = (a: WAVersion, b: WAVersion): boolean => {
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return true;
};

const withTimeout = <T>(promise: Promise<T>, ms: number): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timeout de ${ms} ms`)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });

/**
 * Elige la versión de WhatsApp Web que se anuncia al conectar. Nunca devuelve
 * la constante interna de baileys: si la consulta en vivo falla o no confirma,
 * usa FALLBACK_WA_VERSION.
 */
export const resolveWaVersion = async ({
  configured,
  fetchLatest,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  log,
}: ResolveWaVersionOptions): Promise<WAVersion> => {
  if (configured) return configured;
  if (cachedLiveVersion) return cachedLiveVersion;

  try {
    const latest = await withTimeout(fetchLatest(), timeoutMs);
    if (latest.isLatest && isNewerOrEqual(latest.version, FALLBACK_WA_VERSION)) {
      cachedLiveVersion = latest.version;
      log(`[wa-version] usando versión viva de WhatsApp Web ${latest.version.join(".")}`);
      return latest.version;
    }
    log(
      `[wa-version] versión viva no confirmada (${latest.version.join(".")}, isLatest=${latest.isLatest}); uso respaldo ${FALLBACK_WA_VERSION.join(".")}`
    );
  } catch (error) {
    log(
      `[wa-version] no se pudo consultar la versión de WhatsApp Web (${(error as Error)?.message}); uso respaldo ${FALLBACK_WA_VERSION.join(".")}`
    );
  }
  return FALLBACK_WA_VERSION;
};
