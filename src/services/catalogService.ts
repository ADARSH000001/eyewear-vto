import { env } from '../config/env';
import type { CatalogData, FrameFamily, FrameVariant } from '../types/catalog';

const LOCAL_CATALOG_PATH = '/catalog.json';

function extractCatalogPayload(value: unknown): CatalogData | null {
  if (typeof value !== 'object' || value === null) return null;

  const root = value as { families?: unknown; data?: { families?: unknown }; version?: unknown };
  if (Array.isArray(root.families) && root.families.length > 0) {
    return root as CatalogData;
  }
  if (root.data && Array.isArray(root.data.families) && root.data.families.length > 0) {
    return {
      version: typeof root.version === 'string' ? root.version : '1.0.0',
      families: root.data.families as FrameFamily[],
    };
  }
  return null;
}

async function fetchJsonCatalog(url: string): Promise<CatalogData> {
  const response = await fetch(url, {
    headers: { Accept: 'application/json' },
  });

  if (!response.ok) {
    throw new Error(`Failed to load catalog (${response.status} ${response.statusText})`);
  }

  const raw: unknown = await response.json();
  const parsed = extractCatalogPayload(raw);
  if (!parsed) {
    throw new Error('Catalog payload is missing expected families array');
  }

  return parsed;
}

/**
 * Loads eyewear families and 3D .glb model URLs.
 * - Standalone mode (default when VITE_API_BASE_URL is empty): loads /catalog.json + /models/*.glb.
 * - API mode (when VITE_API_BASE_URL is set): fetches from SecondEye API with fallback to /catalog.json.
 */
export async function loadCatalog(): Promise<CatalogData> {
  if (env.apiBaseUrl) {
    try {
      return await fetchJsonCatalog(`${env.apiBaseUrl}/catalog`);
    } catch (error) {
      console.warn(
        '[CatalogService] Remote API catalog unavailable, falling back to local /catalog.json',
        error,
      );
    }
  }

  return fetchJsonCatalog(LOCAL_CATALOG_PATH);
}

export interface VariantMatch {
  family: FrameFamily;
  variant: FrameVariant;
}

export function findVariantBySku(
  catalog: CatalogData,
  sku: string | null,
): VariantMatch | null {
  if (catalog.families.length === 0) return null;

  if (sku) {
    const normalizedSku = sku.trim().toLowerCase();
    for (const family of catalog.families) {
      const variant = family.variants.find(
        (item) => item.sku.toLowerCase() === normalizedSku,
      );
      if (variant) {
        return { family, variant };
      }
    }
  }

  const firstFamily = catalog.families[0];
  const firstVariant = firstFamily?.variants[0];
  if (!firstFamily || !firstVariant) return null;

  return { family: firstFamily, variant: firstVariant };
}
