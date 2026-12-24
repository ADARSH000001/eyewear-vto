import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const MODELS_DIR = path.join(ROOT_DIR, 'public', 'models');
const CATALOG_PATH = path.join(ROOT_DIR, 'public', 'catalog.json');

const GLTF_JSON_CHUNK_TYPE = 0x4e4f534a; // 'JSON'

const DEFAULT_CALIBRATION = {
  scale: 1,
  offsetX: 0,
  offsetY: 0,
  offsetZ: 0,
  rotationX: 0,
};

const DEFAULT_BRIDGE_MM = 18;
const DEFAULT_SWATCH_PALETTE = [
  '#1C1B1E', // C1
  '#6B1D2F', // C2
  '#8C6239', // C3
  '#5A3828', // C4
  '#3A5A6B', // C5
  '#A68B5B', // C6
  '#9CA3AF', // C7
  '#2F4F4F', // C8
  '#7C3AED', // C9
  '#B45309', // C10
  '#0F766E', // C11
  '#BE123C', // C12
  '#475569', // C13
];

const naturalCompare = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base',
}).compare;

// 5-part SKU: <FAMILY>-<LENS>-<BRIDGE>-<TEMPLE>-<COLOR> (e.g. M-1002-55-17-150-C4)
const FIVE_PART_RE = /^(.+?)-(\d{2,3})-(\d{2})-(\d{2,3})-([A-Za-z]+\d*)$/;
// 4-part SKU: <FAMILY>-<LENS>-<TEMPLE>-<COLOR> (e.g. M-5023-44-140-C1)
const FOUR_PART_RE = /^(.+?)-(\d{2,3})-(\d{2,3})-([A-Za-z]+\d*)$/;
const TRAILING_COLOR_RE = /^(.+?)-([A-Za-z]+\d*)$/;

function validateGlbFile(filePath) {
  let fd;
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size < 20) {
      return { valid: false, reason: `file too small (${stat.size} bytes)` };
    }

    const header = Buffer.alloc(20);
    fd = fs.openSync(filePath, 'r');
    const bytesRead = fs.readSync(fd, header, 0, 20, 0);
    if (bytesRead < 20) {
      return { valid: false, reason: 'unable to read 20-byte glTF header' };
    }

    const magic = header.toString('ascii', 0, 4);
    if (magic !== 'glTF') {
      return { valid: false, reason: `invalid magic header "${magic}"` };
    }

    const version = header.readUInt32LE(4);
    const declaredLen = header.readUInt32LE(8);
    const jsonChunkLen = header.readUInt32LE(12);
    const jsonChunkType = header.readUInt32LE(16);

    if (version !== 2) {
      return { valid: false, reason: `unsupported glTF version ${version}` };
    }
    if (declaredLen > stat.size) {
      return {
        valid: false,
        reason: `truncated GLB (${stat.size} < declared ${declaredLen} bytes)`,
      };
    }
    if (jsonChunkType !== GLTF_JSON_CHUNK_TYPE || 20 + jsonChunkLen > stat.size) {
      return { valid: false, reason: 'invalid or truncated JSON chunk header' };
    }

    return { valid: true };
  } catch (error) {
    return {
      valid: false,
      reason: error instanceof Error ? error.message : String(error),
    };
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {
        // Ignore close cleanup failure.
      }
    }
  }
}

function defaultSwatchForColor(colorCode) {
  const numMatch = /(\d+)/.exec(colorCode);
  const index = numMatch ? Math.max(0, Number(numMatch[1]) - 1) : 0;
  return DEFAULT_SWATCH_PALETTE[index % DEFAULT_SWATCH_PALETTE.length];
}

function parseModelFilename(fileName) {
  const rawStem = fileName.replace(/\.glb$/i, '');
  const sku = rawStem.trim();

  const fiveMatch = FIVE_PART_RE.exec(sku);
  if (fiveMatch) {
    const [, familyId, lens, bridge, temple, colorCode] = fiveMatch;
    return {
      sku,
      familyId,
      measurements: {
        lensWidthMm: Number(lens),
        bridgeWidthMm: Number(bridge),
        templeLengthMm: Number(temple),
      },
      colorCode: colorCode.toUpperCase(),
      hasExplicitMeasurements: true,
    };
  }

  const fourMatch = FOUR_PART_RE.exec(sku);
  if (fourMatch) {
    const [, familyId, lens, temple, colorCode] = fourMatch;
    return {
      sku,
      familyId,
      measurements: {
        lensWidthMm: Number(lens),
        bridgeWidthMm: DEFAULT_BRIDGE_MM,
        templeLengthMm: Number(temple),
      },
      colorCode: colorCode.toUpperCase(),
      hasExplicitMeasurements: true,
    };
  }

  const colorMatch = TRAILING_COLOR_RE.exec(sku);
  const familyId = colorMatch ? colorMatch[1] : sku;
  const colorCode = colorMatch ? colorMatch[2].toUpperCase() : 'C1';

  return {
    sku,
    familyId,
    measurements: {
      lensWidthMm: 50,
      bridgeWidthMm: DEFAULT_BRIDGE_MM,
      templeLengthMm: 140,
    },
    colorCode,
    hasExplicitMeasurements: false,
  };
}

function loadExistingCatalogState() {
  const variantOverrides = new Map();
  let version = '1.0.0';

  if (!fs.existsSync(CATALOG_PATH)) {
    return { version, variantOverrides };
  }

  try {
    const existing = JSON.parse(fs.readFileSync(CATALOG_PATH, 'utf8'));
    if (typeof existing.version === 'string' && existing.version.trim()) {
      version = existing.version.trim();
    }
    if (Array.isArray(existing.families)) {
      for (const family of existing.families) {
        if (!Array.isArray(family?.variants)) continue;
        for (const variant of family.variants) {
          if (typeof variant?.sku !== 'string') continue;
          variantOverrides.set(variant.sku.trim().toLowerCase(), {
            swatchHex: variant.swatchHex,
            colorName: variant.colorName,
            calibration: variant.calibration,
          });
        }
      }
    }
  } catch (error) {
    console.warn('[sync-catalog] Could not parse existing catalog.json, starting fresh:', error);
  }

  return { version, variantOverrides };
}

function sanitizeCalibration(existing) {
  if (!existing || typeof existing !== 'object') {
    return { ...DEFAULT_CALIBRATION };
  }
  return {
    scale: Number.isFinite(existing.scale) ? existing.scale : DEFAULT_CALIBRATION.scale,
    offsetX: Number.isFinite(existing.offsetX) ? existing.offsetX : DEFAULT_CALIBRATION.offsetX,
    offsetY: Number.isFinite(existing.offsetY) ? existing.offsetY : DEFAULT_CALIBRATION.offsetY,
    offsetZ: Number.isFinite(existing.offsetZ) ? existing.offsetZ : DEFAULT_CALIBRATION.offsetZ,
    rotationX: Number.isFinite(existing.rotationX) ? existing.rotationX : DEFAULT_CALIBRATION.rotationX,
  };
}

function main() {
  if (!fs.existsSync(MODELS_DIR)) {
    throw new Error(`Models directory not found: ${MODELS_DIR}`);
  }

  const glbFiles = fs
    .readdirSync(MODELS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.glb'))
    .map((entry) => entry.name)
    .sort(naturalCompare);

  const { version, variantOverrides } = loadExistingCatalogState();

  const invalidFiles = [];
  const bySku = new Map();
  let duplicateSkipped = 0;

  for (const fileName of glbFiles) {
    const validation = validateGlbFile(path.join(MODELS_DIR, fileName));
    if (!validation.valid) {
      invalidFiles.push({ fileName, reason: validation.reason });
      continue;
    }

    const parsed = parseModelFilename(fileName);
    const key = parsed.sku.toLowerCase();
    const isExactCleanName = fileName.replace(/\.glb$/i, '') === parsed.sku;

    if (bySku.has(key)) {
      const prev = bySku.get(key);
      if (!prev.isExactCleanName && isExactCleanName) {
        console.warn(
          `[sync-catalog] Duplicate SKU "${parsed.sku}": preferring "${fileName}" over "${prev.fileName}"`,
        );
        bySku.set(key, { fileName, parsed, isExactCleanName });
      } else {
        console.warn(
          `[sync-catalog] Duplicate SKU "${parsed.sku}": skipping "${fileName}" (already using "${prev.fileName}")`,
        );
      }
      duplicateSkipped++;
      continue;
    }

    bySku.set(key, { fileName, parsed, isExactCleanName });
  }

  if (invalidFiles.length > 0) {
    console.warn(
      `[sync-catalog] WARNING: Skipped ${invalidFiles.length} invalid/corrupt .glb file(s):`,
    );
    for (const item of invalidFiles) {
      console.warn(`  - ${item.fileName}: ${item.reason}`);
    }
  }

  const familyMap = new Map();
  let fallbackCount = 0;

  for (const { fileName, parsed } of bySku.values()) {
    if (!parsed.hasExplicitMeasurements) {
      fallbackCount++;
    }

    const existing = variantOverrides.get(parsed.sku.toLowerCase());
    const variant = {
      sku: parsed.sku,
      colorCode: parsed.colorCode,
      colorName: existing?.colorName || `Color ${parsed.colorCode}`,
      swatchHex: existing?.swatchHex || defaultSwatchForColor(parsed.colorCode),
      modelUrl: `/models/${encodeURIComponent(fileName)}`,
      calibration: sanitizeCalibration(existing?.calibration),
    };

    let familyEntry = familyMap.get(parsed.familyId);
    if (!familyEntry) {
      familyEntry = {
        id: parsed.familyId,
        name: parsed.familyId,
        measurements: parsed.measurements,
        variants: [],
      };
      familyMap.set(parsed.familyId, familyEntry);
    }

    familyEntry.variants.push(variant);
  }

  const families = Array.from(familyMap.values())
    .sort((a, b) => naturalCompare(a.id, b.id))
    .map((family) => ({
      ...family,
      variants: family.variants.sort((a, b) => naturalCompare(a.colorCode, b.colorCode)),
    }));

  const catalog = {
    version,
    families,
  };

  fs.writeFileSync(CATALOG_PATH, `${JSON.stringify(catalog, null, 2)}\n`, 'utf8');

  const totalVariants = families.reduce((sum, family) => sum + family.variants.length, 0);
  console.log(
    `[sync-catalog] Synced ${families.length} families and ${totalVariants} variants from ${glbFiles.length} .glb files` +
      (duplicateSkipped > 0 ? ` (${duplicateSkipped} duplicate skipped)` : '') +
      (invalidFiles.length > 0 ? ` (${invalidFiles.length} invalid skipped)` : '') +
      (fallbackCount > 0 ? ` (${fallbackCount} fallback-parsed)` : ''),
  );
}

main();
