import sharp from 'sharp';

const sampleSize = 48;
const hueBins = 24;

export async function ambientPalette(source) {
  try {
    const { data, info } = await sharp(source)
      .resize(sampleSize, sampleSize, { fit: 'inside' })
      .toColourspace('srgb').ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const bins = Array.from({ length: hueBins }, () => ({ x: 0, y: 0, saturation: 0, lightness: 0, weight: 0 }));
    let area = 0;
    for (let y = 1; y < info.height - 1; y++) {
      for (let x = 1; x < info.width - 1; x++) {
        const i = (y * info.width + x) * info.channels;
        const alpha = data[i + 3] / 255;
        if (alpha < .5) continue;
        area += alpha;
        const r = data[i] / 255, g = data[i + 1] / 255, b = data[i + 2] / 255;
        const high = Math.max(r, g, b), low = Math.min(r, g, b);
        const delta = high - low, lightness = (high + low) / 2;
        if (delta < .045 || lightness > .94 || lightness < .06) continue;
        const sector = high === r ? (g - b) / delta : high === g ? 2 + (b - r) / delta : 4 + (r - g) / delta;
        const hue = (sector / 6 + 1) % 1;
        const saturation = delta / (1 - Math.abs(2 * lightness - 1));
        const weight = alpha * Math.min(1, (1 - lightness) / .22) * (1 - .25 * saturation);
        const bin = bins[Math.round(hue * hueBins) % hueBins];
        bin.x += Math.cos(hue * Math.PI * 2) * weight;
        bin.y += Math.sin(hue * Math.PI * 2) * weight;
        bin.saturation += saturation * weight;
        bin.lightness += lightness * weight;
        bin.weight += weight;
      }
    }
    return bins.filter(bin => bin.weight >= Math.max(.01 * area, 1))
      .sort((a, b) => b.weight - a.weight).slice(0, 6).map(bin => [
        Math.round((Math.atan2(bin.y, bin.x) * 180 / Math.PI + 360) % 360) % 360,
        Math.round(bin.saturation / bin.weight * 100),
        Math.round(bin.lightness / bin.weight * 100),
        Math.round(bin.weight / area * 1000) / 1000
      ]);
  } catch {
    return [];
  }
}

