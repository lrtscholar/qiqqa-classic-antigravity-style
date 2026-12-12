// Original vector landscape. All coordinates are generated locally from a
// fixed seed so the view stays still when the timer, music or goal changes.
import { html, type SafeHtml } from './html_util';

export const SCENES = [
  { id: 'blue', label: 'Blue hour' },
  { id: 'dawn', label: 'Daybreak' },
  { id: 'night', label: 'Moonrise' },
  { id: 'plain', label: 'Plain' },
] as const;

function points(seed: number): () => number {
  let n = seed;
  return () => {
    n = (Math.imul(n, 1664525) + 1013904223) >>> 0;
    return n / 4294967296;
  };
}

type Point = [number, number];
const r = Math.round;
function ridge(anchors: Point[], seed: number): string {
  const random = points(seed);
  function between(a: Point, b: Point, depth: number): string {
    if (depth === 0) return `L${r(b[0])} ${r(b[1])}`;
    const mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + (random() - 0.5) * (b[0] - a[0]) * 0.23];
    return between(a, mid, depth - 1) + between(mid, b, depth - 1);
  }
  return `M${anchors[0].join(' ')}` + anchors.slice(1).map((p, i) => between(anchors[i], p, 4)).join('');
}

function forest(x: number, y: number, width: number, rise: number, height: number, count: number): SafeHtml[] {
  const random = points(x * y + height);
  return Array.from({ length: count }, (_, i) => {
    const f = (i + random()) / count;
    const t = r(x + width * f);
    const base = r(y - rise * f + random() * 5);
    const size = (0.3 + random() * 0.7) * height;
    return html`<use href="#ff-fir" transform="translate(${t} ${base}) scale(${(size / 100).toFixed(3)})" />`;
  });
}

function skyMarks(): SafeHtml {
  const random = points(78);
  const stars = Array.from({ length: 152 }, () => {
    const x = r(random() * 1440), y = r(random() * 351), radius = random();
    return `M${x} ${y}h${(0.25 + 1.4 * radius).toFixed(1)}`;
  }).join('');
  return html`
    <g class="fr-stars" fill="none" stroke="var(--fr-sun)" stroke-linecap="round">
      <path d="${stars}" stroke-width="1.8" opacity=".78"/>
      <path d="M1027 180l46 20 44-49 55 15 28-51M1073 200l46 25 53-59" opacity=".38"/>
      ${[[1027,180],[1073,200],[1117,151],[1172,166],[1200,115],[1119,225]].map(([x, y]) =>
        html`<circle cx="${x}" cy="${y}" r="2.6" fill="var(--fr-sun)"/>`)}
      <path d="M1129 296h14m-7-7v14 M233 104h10m-5-5v10 M857 115h9m-4-4v9" stroke-width="1.4"/>
    </g>
    <g class="fr-birds" fill="none" stroke="var(--fr-shadow)" stroke-width="2.6" stroke-linecap="round">
      <path d="M418 302q11-3 18 8 2-11 13-13m-52 27q11 0 14 7 3-9 12-9m33-33q9-1 12 5 3-9 11-10"/>
      <path d="M473 318q6-1 10 4 2-6 9-7m-48 24q8 1 10 6 3-7 10-7"/>
    </g>`;
}

function glints(): SafeHtml {
  const random = points(3031);
  let gold = '', light = '', dark = '';
  for (let i = 0; i < 390; i++) {
    const f = random();
    const x = r(i < 125 ? 363 + (random() - 0.5) * (70 + f * 240) : random() * 1440);
    const y = r(611 + f * (i < 125 ? 268 : 380));
    const mark = `M${x} ${y}h${r(4 + random() * 34 * (0.4 + f))}`;
    if (i < 125) gold += mark;
    else if (i % 2) light += mark;
    else dark += mark;
  }
  return html`<g fill="none" stroke-linecap="round">
    <path d="${dark}" stroke="var(--fr-shadow)" stroke-width="1.5" opacity=".28"/>
    <path d="${light}" stroke="var(--fr-mist)" stroke-width="1.2" opacity=".34"/>
    <path d="${gold}" stroke="var(--fr-sun)" stroke-width="2.1" opacity=".68"/>
  </g>`;
}

export function roomLandscape(): SafeHtml {
  const far = ridge([[0,377],[160,441],[235,392],[329,450],[413,387],[538,494],[612,455],[745,519],
    [858,430],[916,461],[1031,370],[1104,423],[1240,272],[1390,364],[1440,328]], 72);
  const near = ridge([[0,352],[122,396],[188,449],[249,467],[358,526],[441,519],[567,561],[713,572],
    [880,535],[990,482],[1060,498],[1183,407],[1213,425],[1360,330],[1440,352]], 530);
  return html`
    <svg class="fr-scene" viewBox="0 0 1440 1000" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="ff-sky" x2="0" y2="1">
          <stop stop-color="var(--fr-zenith)"/>
          <stop offset=".46" stop-color="var(--fr-sky)"/>
          <stop offset=".79" stop-color="var(--fr-halo)"/>
          <stop offset="1" stop-color="var(--fr-mist)"/>
        </linearGradient>
        <linearGradient id="ff-water" x2="0" y2="1">
          <stop stop-color="var(--fr-mist)"/>
          <stop offset=".23" stop-color="var(--fr-water)"/>
          <stop offset="1" stop-color="var(--fr-depth)"/>
        </linearGradient>
        <linearGradient id="ff-rock" x2="0" y2="1">
          <stop stop-color="var(--fr-range)"/>
          <stop offset="1" stop-color="var(--fr-mist)"/>
        </linearGradient>
        <radialGradient id="ff-glow">
          <stop stop-color="var(--fr-sun)" stop-opacity=".82"/>
          <stop offset=".5" stop-color="var(--fr-halo)" stop-opacity=".46"/>
          <stop offset="1" stop-color="var(--fr-halo)" stop-opacity="0"/>
        </radialGradient>
        <path id="ff-fir" d="M-1 0v-12l-20 4 6-9-5 1 9-12-8 3 10-14-7 2 10-16-6 3 8-16-5 1 6-15-3 2 6-22 5 20-2-1 7 17-6-3 8 17-6-2 10 15-7-3 10 15-8-3 10 14-6-2 6 8-19-4V0Z"/>
        <g id="ff-mountains">
          <path d="${far}V620H0Z" fill="url(#ff-rock)"/>
          <path fill="var(--fr-mist)" opacity=".44" d="M1125 401l115-129-4 35 16 36-32-17-5 28-15-11-28 27 3-14Zm-186 53 92-84 20 15-17-4-18 32-3-10-41 35 10-16ZM286 421l-51-29-56 44 47-20-6 12 27-15Z"/>
          <path d="${near}V613H0Z" fill="var(--fr-mid)"/>
          <path d="M0 474Q145 470 271 555T773 598Q942 534 1100 555T1440 410V611H0Z" fill="var(--fr-water)" opacity=".72"/>
        </g>
      </defs>
      <rect width="1440" height="615" fill="url(#ff-sky)"/>
      <circle cx="362" cy="277" r="329" fill="url(#ff-glow)"/>
      <g fill="var(--fr-sun)">
        <circle cx="362" cy="277" r="78" opacity=".07"/>
        <circle cx="362" cy="277" r="56" opacity=".15"/>
        <circle cx="362" cy="277" r="43"/>
      </g>
      <g fill="var(--fr-mist)" opacity=".28">
        <path d="M0 221q70-20 147 2t154 14l115 9-416 9Zm23 73 153-8 52 6 92 8-280 3Z"/>
        <path d="M1440 285l-269-21-103 12-162 9 534 14Zm-160 47-146-5-138 14 301-3Z"/>
        <path d="M0 357q130-32 246 2l124 10H0Zm456-192-147 4-90 8 263-3Z"/>
      </g>
      ${skyMarks()}
      <use href="#ff-mountains"/>
      <rect y="609" width="1440" height="391" fill="url(#ff-water)"/>
      <use href="#ff-mountains" transform="translate(0 1158) scale(1 -.9)" opacity=".27"/>
      ${glints()}
      <g fill="var(--fr-depth)">
        <path d="M0 480L273 573 348 597 298 611H0ZM1440 429L1124 550 929 608 1440 620Z"/>
        ${forest(0,494,297,-105,62,95)}
        ${forest(971,608,500,158,63,160)}
        <path d="M635 639l106-18 75-7 122 12-30 10Z"/>
        ${forest(677,635,110,19,38,41)}
        ${forest(786,620,145,-14,34,55)}
      </g>
      <g fill="var(--fr-shadow)">
        <path d="M0 540L112 633 267 697 342 716 291 722H0ZM1440 533L1155 695 984 738 868 780 1076 813 1440 842Z"/>
        ${forest(0,603,282,-113,108,102)}
        ${forest(1014,738,310,75,125,72)}
        <path d="M1440 747Q1230 742 1114 742L947 768 852 779 810 792 924 803 987 814 1021 836 1440 915Z"/>
      </g>
      <g transform="translate(964 759)">
        <path d="M-2-8l19-28 61 9 15 31-94 3Z" fill="var(--fr-zenith)"/>
        <path d="M7-7l15-31L43-8v18H7Z" fill="var(--fr-depth)"/>
        <path d="M-5-8l25-32h57L99-7H40L20-35 0-8Z" fill="var(--fr-evergreen)"/>
        <path d="M16-21h8v6h-8Zm-4 11h9V4h-9Zm14 0h10V4H26Zm25 6h7v7h-7Zm17 0h6v7h-6Z" fill="#fff2b8"/>
        <path d="M28-25h2v33h-2ZM15-13h2V6h-2ZM8-6h29v1H8Z" fill="var(--fr-shadow)"/>
        <path d="M57-39h6v12h-6Z" fill="var(--fr-evergreen)"/>
        <path d="M60-44q4-15-12-18t-3-21" fill="none" stroke="var(--fr-mist)" opacity=".56" stroke-width="3"/>
      </g>
      <g fill="none" stroke-linecap="round">
        <path d="M890 786h112m28 9h117m-131 32h40m1 13h26M189 732h76m-34 5h118m-61 6h21" stroke="var(--fr-mist)" opacity=".47"/>
        <path d="M967 791h21m-8 9h19m-2 10h16" stroke="#ffd294" stroke-width="3" opacity=".77"/>
      </g>
      <g fill="var(--fr-evergreen)">
        <path d="M0 616l134 151 155 96 110 49 108 13 54 21 74 24 125 30H0ZM1440 694l-170 117-120 67-88 52-146 33-88 37h612Z"/>
        ${forest(0,688,222,-151,270,51)}
        ${forest(233,863,196,-65,105,40)}
        ${forest(1092,938,367,194,298,65)}
        <use href="#ff-fir" transform="translate(202 880) scale(3.6)"/>
        <use href="#ff-fir" transform="translate(296 961) scale(2.1)"/>
        <use href="#ff-fir" transform="translate(1159 972) scale(3.2)"/>
        <use href="#ff-fir" transform="translate(1288 898) scale(4.7)"/>
      </g>
    </svg>`;
}

/** A full circle is the time still available. The shared scheduler updates
 * only its dash offset. The real text timer is independent of SVG support. */
export function roomDial(): SafeHtml {
  return html`<div class="fr-dial">
    <svg viewBox="0 0 300 300" aria-hidden="true" focusable="false">
      <circle cx="150" cy="150" r="135" fill="var(--fr-clock)" stroke="var(--fr-edge)"/>
      <circle cx="150" cy="150" r="140" fill="none" stroke="var(--fr-track)" stroke-width="4"/>
      <circle data-ff-ring cx="150" cy="150" r="140" pathLength="100" stroke-dasharray="100" stroke-dashoffset="0"
        transform="rotate(-90 150 150)" fill="none" stroke="var(--fr-light)" stroke-width="4" stroke-linecap="round"/>
      <g stroke="var(--fr-bright)">
        ${Array.from({ length: 60 }, (_, index) => html`
          <path transform="rotate(${index * 6} 150 150)" d="${index % 5 ? 'M150 22v3' : 'M150 21v7'}"
            opacity="${index % 5 ? '.35' : '.82'}" stroke-width="${index % 5 ? '1' : '1.5'}"/>`)}
      </g>
    </svg>
    <div class="fr-dial-label">
      <span class="fr-small" data-fr-phase></span>
      <span role="timer" class="ff-clock" data-ff-clock></span>
      <span class="fr-dial-status" data-fr-duration></span>
    </div>
  </div>`;
}
