// The auciv brand mark: a plain gold hex medallion (M4 art review). Original and deliberately neutral: no star, flag,
// Commonwealth Star or other national emblem; just a hexagon, the map's own unit, in the UI's gold on dark ink.
//
//   drawBrandMark(ctx, x, y, r)   canvas, centred at (x, y); r = the outer radius in the ctx's units
//   brandMarkSVG(size)            the same mark as an inline <svg> string (size in css px)
//
// The favicon in index.html is a hand-copied data-URI of brandMarkSVG; keep them in step.

const INK = "#120d06", GOLD_HI = "#ecd08e", GOLD = "#c9a45c", GOLD_LO = "#8a6a2e";

function hexPath(ctx, x, y, r) {
  ctx.beginPath();
  for (let k = 0; k < 6; k++) {
    const a = ((60 * k - 90) * Math.PI) / 180; // pointy-top, like the map's hexes
    const px = x + r * Math.cos(a), py = y + r * Math.sin(a);
    k ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
  }
  ctx.closePath();
}

export function drawBrandMark(ctx, x, y, r) {
  ctx.save();
  hexPath(ctx, x, y, r);
  ctx.fillStyle = INK;
  ctx.fill();
  hexPath(ctx, x, y, r * 0.88);
  const g = ctx.createLinearGradient(x, y - r, x, y + r);
  g.addColorStop(0, GOLD_HI);
  g.addColorStop(1, "#9c7633");
  ctx.fillStyle = g;
  ctx.fill();
  // an engraved inner hexagon and a small centre facet
  hexPath(ctx, x, y, r * 0.6);
  ctx.lineWidth = Math.max(1, r * 0.07);
  ctx.strokeStyle = GOLD_LO;
  ctx.stroke();
  hexPath(ctx, x, y, r * 0.22);
  ctx.fillStyle = GOLD_LO;
  ctx.fill();
  ctx.restore();
}

const pts = (r, cx = 12, cy = 12) => [0, 1, 2, 3, 4, 5].map((k) => {
  const a = ((60 * k - 90) * Math.PI) / 180;
  return `${(cx + r * Math.cos(a)).toFixed(2)},${(cy + r * Math.sin(a)).toFixed(2)}`;
}).join(" ");

export function brandMarkSVG(size = 24) {
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true">` +
    `<polygon points="${pts(11.5)}" fill="${INK}"/><polygon points="${pts(10.1)}" fill="${GOLD}"/>` +
    `<polygon points="${pts(6.9)}" fill="none" stroke="${GOLD_LO}" stroke-width="1.1"/>` +
    `<polygon points="${pts(2.5)}" fill="${GOLD_LO}"/></svg>`;
}
