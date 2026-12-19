import sharp from 'sharp';

const POLYS = [
  ['207,157 627,500 627,712 348,472 348,800 207,677', '#02FA51'],
  ['1048,157 627,500 627,712 907,472 907,800 1048,677', '#01A665'],
  ['421,634 627,811 627,1036 421,857', '#02FA51'],
  ['833,634 627,811 627,1036 833,857', '#01A665'],
];

// Mark spans x 207..1048 (w 841), y 157..1036 (h 879); centre (627.5, 596.5).
const MK = { cx: 627.5, cy: 596.5, h: 879 };

function svg({ canvas, markHeight, background }) {
  const s = markHeight / MK.h;
  const tx = canvas / 2 - MK.cx * s;
  const ty = canvas / 2 - MK.cy * s;
  const bg = background ? `<rect width="${canvas}" height="${canvas}" fill="${background}"/>` : '';
  const polys = POLYS.map(([pts, fill]) => `<polygon points="${pts}" fill="${fill}"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas}" height="${canvas}" viewBox="0 0 ${canvas} ${canvas}">
  ${bg}
  <g transform="translate(${tx} ${ty}) scale(${s})" shape-rendering="geometricPrecision">${polys}</g>
</svg>`;
}

async function out(file, opts) {
  await sharp(Buffer.from(svg(opts))).png().toFile(file);
  console.log('wrote', file);
}

const dir = 'assets';
const full = { canvas: 1024, markHeight: 690, background: '#000000' };
await out(`${dir}/icon.png`, full);
await out(`${dir}/icon-only.png`, full);
await out(`${dir}/icon-foreground.png`, { canvas: 1024, markHeight: 590, background: null });
await out(`${dir}/icon-background.png`, { canvas: 1024, markHeight: 0, background: '#000000' });
await out(`${dir}/splash.png`, { canvas: 2732, markHeight: 820, background: '#000000' });
