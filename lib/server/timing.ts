/** High-resolution elapsed ms (trace shells, workers). */
export function nowMs(): number {
  const [s, ns] = process.hrtime();
  return s * 1000 + ns / 1e6;
}

/** `start` from `process.hrtime()`. */
export function elapsedMsSince(start: [number, number]): number {
  const diff = process.hrtime(start);
  return diff[0] * 1000 + diff[1] / 1e6;
}
