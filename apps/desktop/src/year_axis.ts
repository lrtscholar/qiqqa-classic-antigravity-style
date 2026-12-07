/**
 * Ordinal year axis for timelines with few papers: each distinct year gets an equal step, so a
 * single old paper does not squeeze every recent paper into the last fifth of the chart.
 */
export interface YearAxis {
  /** Distinct years, ascending. */
  years: number[];
  /** Position of a year between 0 and 1 (unknown years sit at the start). */
  position(year: number | null | undefined): number;
  /** Years to label on the axis, at most `maxTicks`, always including the first and last. */
  ticks(maxTicks: number): number[];
}

export function buildYearAxis(values: (number | null | undefined)[]): YearAxis {
  const years = [...new Set(values.filter((y): y is number => typeof y === 'number' && Number.isFinite(y)))].sort(
    (a, b) => a - b
  );
  const index = new Map(years.map((y, i) => [y, i]));
  return {
    years,
    position(year) {
      if (years.length <= 1) return 0.5;
      const i = year == null ? undefined : index.get(year);
      if (i === undefined) {
        // A year not in the list sits between its neighbours.
        if (year == null) return 0;
        const after = years.findIndex((y) => y > year);
        if (after <= 0) return after === 0 ? 0 : 1;
        const lo = years[after - 1];
        const hi = years[after];
        return (after - 1 + (year - lo) / (hi - lo)) / (years.length - 1);
      }
      return i / (years.length - 1);
    },
    ticks(maxTicks) {
      if (years.length <= maxTicks) return years;
      const step = (years.length - 1) / (maxTicks - 1);
      const out: number[] = [];
      for (let k = 0; k < maxTicks; k++) out.push(years[Math.round(k * step)]);
      return [...new Set(out)];
    },
  };
}
