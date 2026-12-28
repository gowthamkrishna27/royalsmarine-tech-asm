/**
 * Cumulative Feed (as per chart) lookup table keyed by ABW (g),
 * sourced from the ABW Feed Chart Excel sheet (3.0 g to 34.0 g in 0.5 g steps).
 */
export const ABW_FEED_CHART = [
  [3.0, 333.90],
  [3.5, 417.38],
  [4.0, 500.85],
  [4.5, 547.31],
  [5.0, 593.78],
  [5.5, 640.24],
  [6.0, 686.70],
  [6.5, 737.10],
  [7.0, 787.50],
  [7.5, 837.90],
  [8.0, 888.30],
  [8.5, 941.85],
  [9.0, 995.40],
  [9.5, 1048.95],
  [10.0, 1102.50],
  [10.5, 1159.20],
  [11.0, 1215.90],
  [11.5, 1272.60],
  [12.0, 1329.30],
  [12.5, 1389.15],
  [13.0, 1449.00],
  [13.5, 1508.85],
  [14.0, 1568.70],
  [14.5, 1631.70],
  [15.0, 1694.70],
  [15.5, 1757.70],
  [16.0, 1820.70],
  [16.5, 1886.85],
  [17.0, 1953.00],
  [17.5, 2019.15],
  [18.0, 2085.30],
  [18.5, 2155.39],
  [19.0, 2225.48],
  [19.5, 2295.56],
  [20.0, 2365.65],
  [20.5, 2439.68],
  [21.0, 2513.70],
  [21.5, 2587.73],
  [22.0, 2661.75],
  [22.5, 2738.93],
  [23.0, 2816.10],
  [23.5, 2893.28],
  [24.0, 2970.45],
  [24.5, 3050.78],
  [25.0, 3131.10],
  [25.5, 3211.43],
  [26.0, 3291.75],
  [26.5, 3375.23],
  [27.0, 3458.70],
  [27.5, 3542.18],
  [28.0, 3625.65],
  [28.5, 3712.28],
  [29.0, 3798.90],
  [29.5, 3885.53],
  [30.0, 3972.15],
  [30.5, 4061.93],
  [31.0, 4151.70],
  [31.5, 4241.48],
  [32.0, 4331.25],
  [32.5, 4424.18],
  [33.0, 4517.10],
  [33.5, 4610.03],
  [34.0, 4702.95],
];

/**
 * Returns Cumulative Feed (as per chart) formatted to 2 decimal places for a given ABW (g),
 * using exact chart values and linear interpolation between 0.5 g steps.
 * Returns '' when ABW is invalid or outside the chart range [3.0, 34.0].
 */
export function getCumulativeFeedFromChart(abw) {
  const abwVal = parseFloat(abw);
  if (Number.isNaN(abwVal)) return '';

  const minAbw = ABW_FEED_CHART[0][0];
  const maxAbw = ABW_FEED_CHART[ABW_FEED_CHART.length - 1][0];
  if (abwVal < minAbw || abwVal > maxAbw) return '';

  for (let i = 0; i < ABW_FEED_CHART.length; i += 1) {
    const [chartAbw, chartFeed] = ABW_FEED_CHART[i];
    if (Math.abs(abwVal - chartAbw) < 1e-9) {
      return chartFeed.toFixed(2);
    }
    if (i < ABW_FEED_CHART.length - 1) {
      const [nextAbw, nextFeed] = ABW_FEED_CHART[i + 1];
      if (abwVal > chartAbw && abwVal < nextAbw) {
        const ratio = (abwVal - chartAbw) / (nextAbw - chartAbw);
        return (chartFeed + ratio * (nextFeed - chartFeed)).toFixed(2);
      }
    }
  }

  return '';
}
