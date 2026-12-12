/** @param {string} value */
export function descriptorKey(value) {
  return value.normalize('NFC').trim().toLowerCase().normalize('NFC');
}

/** @param {number} shared @param {number} a @param {number} b @param {number} smoothing */
export function association(shared, a, b, smoothing) {
  const union = a + b - shared;
  const jaccard = shared > 0 && union > 0 ? shared / union : 0;
  return { jaccard, weight: jaccard ? jaccard * shared / (shared + smoothing) : 0 };
}

