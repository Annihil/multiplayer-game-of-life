const generation = document.querySelector("#generation")!;
const population = document.querySelector("#population")!;
const chart = document.querySelector("#history")!;
const samples: number[] = [];
let last = -1;

// Edits replace the latest point. Only simulation ticks advance the time axis.
export function updateStats(tick: number, count: number) {
  if (tick === last && samples.at(-1) === count) return;
  if (tick < last || tick > last + 1) samples.length = 0;
  if (tick === last) samples.pop();
  samples.push(count);
  if (samples.length > 30) samples.shift();
  last = tick;
  generation.textContent = String(tick);
  population.textContent = String(count);

  const high = Math.max(...samples);
  chart.toggleAttribute("hidden", !high || samples.length < 2);
  if (chart.hasAttribute("hidden")) return;
  const y = (n: number) => 19 - 16 * n / high;
  const points = samples.map((n, i) => `${3 + 84 * i / (samples.length - 1)},${y(n)}`);
  chart.querySelector("polyline")!.setAttribute("points", points.join(" "));
  chart.querySelector("circle")!.setAttribute("cy", String(y(count)));
  const summary = `Last ${samples.length} generations · Low ${Math.min(...samples)} · High ${high}`;
  chart.querySelector("title")!.textContent = summary;
  chart.setAttribute("aria-label", summary);
}
