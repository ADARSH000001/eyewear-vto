const DEFAULT_ALLOWED_ORIGINS = [
  'https://secondeye.in',
  'https://www.secondeye.in',
] as const;

export interface AppEnv {
  apiBaseUrl: string | null;
  allowedParentOrigins: readonly string[];
  debugCalibration: boolean;
}

function normalizeBaseUrl(raw: string | undefined): string | null {
  const trimmed = raw?.trim() ?? '';
  if (!trimmed) return null;
  return trimmed.replace(/\/+$/, '');
}

function parseOrigins(raw: string | undefined): readonly string[] {
  const trimmed = raw?.trim() ?? '';
  if (!trimmed) return DEFAULT_ALLOWED_ORIGINS;
  const parsed = trimmed
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  return parsed.length > 0 ? parsed : DEFAULT_ALLOWED_ORIGINS;
}

export const env: AppEnv = {
  apiBaseUrl: normalizeBaseUrl(import.meta.env.VITE_API_BASE_URL),
  allowedParentOrigins: parseOrigins(import.meta.env.VITE_ALLOWED_PARENT_ORIGINS),
  debugCalibration: import.meta.env.VITE_DEBUG_CALIBRATION === 'true',
};
