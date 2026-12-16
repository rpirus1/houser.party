/**
 * A mock of the profile page (MKT-01), for reviewing the grid before posting: the header with the
 * avatar and bio, the 3 × 2 grid as it looks after post 6 (newest top left, 3:4 tiles, 2 px gaps),
 * and every avatar option at real phone size. Generic app chrome, no platform logos.
 */
import { BASE_CSS } from './kit';
import { TILES } from './launch';

export const PROFILE = { width: 1080, height: 2400 } as const;

/** The bio as proposed in brand-kit.md (Instagram allows 150 characters). */
export const BIO = {
  name: 'Houser',
  lines: ['Hear the difference between house styles.', 'Daily game · 15 styles · A/B compares'],
  link: 'houser.party',
};

const FG = '#f5f5f5';
const MUTED = '#a8a8a8';

export function profileHtml(avatars: string[], tiles: { post: number; png: string }[]): string {
  const src = (post: number) => tiles.find((t) => t.post === post)?.png ?? '';
  const gap = 3;
  const tw = (PROFILE.width - 2 * gap) / 3;
  const th = (tw * 4) / 3;
  const grid = [...TILES]
    .sort((a, b) => a.row - b.row || a.col - b.col)
    .map(
      (t) =>
        `<div style="position:relative;width:${tw}px;height:${th}px"><img src="${src(t.post)}" style="width:100%;height:100%;display:block"><span style="position:absolute;right:10px;bottom:8px;font:700 26px Inter;color:#fff;text-shadow:0 0 6px #000">${t.post}</span></div>`,
    )
    .join('');
  const circle = (png: string, d: number) =>
    `<img src="${png}" style="width:${d}px;height:${d}px;border-radius:50%;display:block">`;
  const options = avatars
    .map(
      (png, i) => `<div style="display:flex;flex-direction:column;align-items:center;gap:18px">
        ${circle(png, 330)}
        <div style="display:flex;align-items:center;gap:22px">${circle(png, 110)}${circle(png, 40)}</div>
        <p style="font:700 34px Inter;color:${FG}">${'ABC'[i]}</p></div>`,
    )
    .join('');

  return `<!doctype html><html><head><meta charset="utf-8"><style>${BASE_CSS}
body{width:${PROFILE.width}px;background:#000;color:${FG};font-family:Inter}</style></head><body>
<div style="display:flex;align-items:center;justify-content:center;height:130px;font:700 44px Inter">houser.party</div>
<div style="display:flex;align-items:center;gap:60px;padding:10px 44px 0">
  ${circle(avatars[0] ?? '', 260)}
  <div style="display:flex;gap:70px;font:400 34px/1.25 Inter;text-align:center">
    <div><b style="font-size:44px">6</b><br>posts</div><div><b style="font-size:44px">0</b><br>followers</div><div><b style="font-size:44px">0</b><br>following</div>
  </div>
</div>
<div style="padding:30px 44px 0;font:400 36px/1.4 Inter">
  <b>${BIO.name}</b><br>${BIO.lines.join('<br>')}<br><span style="color:#e0f1ff">${BIO.link}</span>
</div>
<div style="display:flex;gap:16px;padding:36px 44px">
  <div style="flex:1;background:#262626;border-radius:20px;padding:22px;text-align:center;font:700 34px Inter">Follow</div>
  <div style="flex:1;background:#262626;border-radius:20px;padding:22px;text-align:center;font:700 34px Inter">Message</div>
</div>
<div style="height:4px;background:${FG};width:33.3%;margin-bottom:${gap}px"></div>
<div style="display:flex;flex-wrap:wrap;gap:${gap}px">${grid}</div>
<div style="padding:70px 44px 30px">
  <p style="font:700 40px Inter;margin-bottom:10px">Avatar options</p>
  <p style="font:400 30px/1.4 Inter;color:${MUTED};margin-bottom:40px">Profile size, then about 110 px and 40 px as next to a post.</p>
  <div style="display:flex;justify-content:space-between">${options}</div>
</div>
</body></html>`;
}
