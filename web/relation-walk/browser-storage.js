export const preferenceKeys = /** @type {const} */ ({
  popView: 'music-tab',
  ambientMotion: 'music-ambient-motion',
  relationSimilarity: 'music-relation-similarity-v2',
  albumCrops: 'music-visual-atlas-crops',
  imageCrops: 'music-visual-atlas-image-crops',
});

// Remove this map and the migration branch after the compatibility period.
const oldKeys = {
  [preferenceKeys.popView]: 'chroma-tab',
  [preferenceKeys.ambientMotion]: 'chroma-ambient-motion',
  [preferenceKeys.relationSimilarity]: 'rym-relation-similarity-v2',
  [preferenceKeys.albumCrops]: 'visual-atlas-crops',
  [preferenceKeys.imageCrops]: 'visual-atlas-image-crops',
};

/** @param {keyof typeof oldKeys} key */
export function readPreference(key) {
  try {
    const value = localStorage.getItem(key);
    if (value !== null) return value;

    const oldKey = oldKeys[key];
    const oldValue = localStorage.getItem(oldKey);
    if (oldValue !== null) {
      try {
        localStorage.setItem(key, oldValue);
        localStorage.removeItem(oldKey);
      } catch {
        // Still use the old value if the migration cannot be saved.
      }
    }
    return oldValue;
  } catch {
    return null;
  }
}

/**
 * @param {keyof typeof oldKeys} key
 * @param {string} value
 */
export function writePreference(key, value) {
  try { localStorage.setItem(key, value); } catch {}
}

/** @param {keyof typeof oldKeys} key */
export function readStoredObject(key) {
  try {
    const value = JSON.parse(readPreference(key) ?? '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}
