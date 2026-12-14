import { env } from '../config/env';
import type {
  InboundBridgeMessage,
  LaunchParams,
  OutboundBridgeMessage,
  VtoMode,
} from '../types/bridge';

function resolveMode(rawMode: string | null): VtoMode {
  if (rawMode === 'embed') return 'embed';
  if (rawMode === 'standalone') return 'standalone';

  try {
    return window.self !== window.top ? 'embed' : 'standalone';
  } catch {
    // Cross-origin frame access throws in strict sandboxes; treat as embedded.
    return 'embed';
  }
}

export function parseLaunchParams(search = window.location.search): LaunchParams {
  const params = new URLSearchParams(search);
  const rawSku = params.get('sku')?.trim() ?? '';
  const debugParam = params.get('debug');

  return {
    sku: rawSku || null,
    mode: resolveMode(params.get('mode')),
    debug: debugParam === '1' || debugParam === 'true' || env.debugCalibration,
  };
}

function getValidatedParentOrigin(): string | null {
  if (!document.referrer) return null;
  try {
    const referrerOrigin = new URL(document.referrer).origin;
    return env.allowedParentOrigins.includes(referrerOrigin) ? referrerOrigin : null;
  } catch {
    return null;
  }
}

export function emitToParent(message: OutboundBridgeMessage): void {
  if (typeof window === 'undefined' || window.parent === window) return;

  const targetOrigin = getValidatedParentOrigin();
  if (!targetOrigin) return;

  window.parent.postMessage(message, targetOrigin);
}

function isInboundBridgeMessage(data: unknown): data is InboundBridgeMessage {
  if (typeof data !== 'object' || data === null) return false;
  const candidate = data as { type?: unknown; payload?: { sku?: unknown } };

  if (candidate.type === 'VTO_CLOSE') return true;
  if (
    candidate.type === 'VTO_SET_SKU' &&
    typeof candidate.payload?.sku === 'string' &&
    candidate.payload.sku.trim().length > 0
  ) {
    return true;
  }
  return false;
}

export function subscribeToParent(
  handler: (message: InboundBridgeMessage) => void,
): () => void {
  const listener = (event: MessageEvent<unknown>) => {
    if (!env.allowedParentOrigins.includes(event.origin)) return;
    if (!isInboundBridgeMessage(event.data)) return;
    handler(event.data);
  };

  window.addEventListener('message', listener);
  return () => window.removeEventListener('message', listener);
}
