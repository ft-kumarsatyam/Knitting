// The Knitting knot: one source for the logo and the loader.
// No <style> or <use>: the sender's CSP and the CRM app sandbox do not allow them.

// Two ribbons circle the centre and cross six times, taking turns on top.
const MID = 53; // radius of the circle the ribbons swing around
const SWING = 15;
const SPACING = 5.8; // between neighbouring lines of one ribbon

const point = (ribbon, offset, angle) => {
  const side = ribbon ? -1 : 1;
  const at = (a) => {
    const r = MID + side * SWING * Math.cos(3 * a);
    return [100 + r * Math.cos(a), 100 + r * Math.sin(a)];
  };
  const [x, y] = at(angle);
  const [x0, y0] = at(angle - 1e-4);
  const [x1, y1] = at(angle + 1e-4);
  const length = Math.hypot(x1 - x0, y1 - y0);
  return [x + (offset * (y1 - y0)) / length, y - (offset * (x1 - x0)) / length];
};

// One line of a ribbon between two angles (degrees), as smooth cubic curves.
const curve = (ribbon, offset, from, to) => {
  const parts = 4;
  const step = (((to - from) / parts) * Math.PI) / 180;
  const start = (from * Math.PI) / 180;
  const p = (a) => point(ribbon, offset, a);
  const slope = (a) => {
    const [x0, y0] = p(a - 1e-4);
    const [x1, y1] = p(a + 1e-4);
    return [(x1 - x0) / 2e-4, (y1 - y0) / 2e-4];
  };
  const text = (x, y) => `${x.toFixed(2)} ${y.toFixed(2)}`;
  let d = `M${text(...p(start))}`;
  for (let i = 0; i < parts; i += 1) {
    const a = start + i * step;
    const b = a + step;
    const [[ax, ay], [bx, by], [adx, ady], [bdx, bdy]] = [p(a), p(b), slope(a), slope(b)];
    d += `C${text(ax + (adx * step) / 3, ay + (ady * step) / 3)} ${text(bx - (bdx * step) / 3, by - (bdy * step) / 3)} ${text(bx, by)}`;
  }
  return d;
};

export const LIGHT = { bg: '#F4F4F2', fg: '#1E353F' };
export const DARK = { bg: '#0D1117', fg: '#E8C48E' };

// Each ribbon in six pieces, one per crossing. The second ribbon is drawn the other way round,
// so that in the loader the two come in from opposite directions.
const PIECES = [0, 1].flatMap((ribbon) =>
  [0, 1, 2, 3, 4, 5].map((n) => ({
    ribbon,
    crossing: 30 + n * 60,
    over: n % 2 === ribbon,
    step: ribbon ? 5 - n : n,
  })),
);

// small: three heavier lines, for favicons where five hairlines blur together.
// animated: adds the classes the loader stylesheet draws with.
export const knot = ({ colors = LIGHT, small = false, animated = false, tile = true, size = 200 } = {}) => {
  const offsets = (small ? [-1.45, 0, 1.45] : [-2, -1, 0, 1, 2]).map((n) => n * SPACING);
  const width = small ? 3.8 : 1.75;
  const body = [...PIECES]
    .sort((a, b) => a.over - b.over)
    .map(({ ribbon, crossing, over, step }) => {
      const [from, to] = ribbon ? [crossing + 30, crossing - 30] : [crossing - 30, crossing + 30];
      // On top: clear a gap through the ribbon underneath first.
      const cut = over
        ? `<path d="${curve(ribbon, 0, crossing - 20, crossing + 20)}" stroke="${colors.bg}" stroke-width="29.4"/>`
        : '';
      const loader = animated ? ` class="k-line k-step-${step}" pathLength="1"` : '';
      const lines = offsets
        .map((offset) => `<path${loader} d="${curve(ribbon, offset, from, to)}" stroke="${colors.fg}" stroke-width="${width}" stroke-linecap="round"/>`)
        .join('');
      return cut + lines;
    })
    .join('');
  // Without a tile the knot is cropped to its own edge.
  const box = tile ? '0 0 200 200' : '18 18 164 164';
  const backing = tile ? `<rect width="200" height="200" rx="40" fill="${colors.bg}"/>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" width="${size}" height="${size}" fill="none">${backing}${body}</svg>`;
};

// The two ribbons draw in from opposite directions, hold as the full knot, then draw out.
export const loaderCss = () => `
.k-line { stroke-dasharray: 1 1; animation: k-draw 3.2s linear infinite backwards; }
${[1, 2, 3, 4, 5].map((step) => `.k-step-${step} { animation-delay: ${(step * 0.2).toFixed(1)}s; }`).join('\n')}
@keyframes k-draw {
  0% { stroke-dashoffset: 1; opacity: 0; }
  0.5% { opacity: 1; }
  6.25% { stroke-dashoffset: 0; }
  62% { stroke-dashoffset: 0; opacity: 1; }
  68.25% { stroke-dashoffset: -1; opacity: 1; }
  69%, 100% { stroke-dashoffset: -1; opacity: 0; }
}
@media (prefers-reduced-motion: reduce) { .k-line { animation: none; } }
`;
