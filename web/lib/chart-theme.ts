const chartColors = ['blue', 'ochre', 'green', 'purple', 'rose', 'gold'];

export function chartColor(key: string) {
  let hash = 2166136261;
  for (const character of key) hash = Math.imul(hash ^ character.codePointAt(0)!, 16777619);
  const id = hash >>> 0;
  const color = `var(--chart-${chartColors[id % chartColors.length]})`;
  const shade = Math.floor(id / chartColors.length) % 3;
  return shade === 0 ? color : `color-mix(in srgb, ${color} ${shade === 1 ? 75 : 88}%, var(--bg-deep))`;
}

