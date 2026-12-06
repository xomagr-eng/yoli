// Μοναδικά avatar σε στυλ YOLISTA: πολύχρωμο gradient + λευκό σύμβολο.
// Αποθηκεύονται στο profile.avatar_url ως data-URI (δουλεύουν παντού ως <img>).

const GRADS = [
  ['#ff8a00', '#ec1e79', '#7b2ff7'],
  ['#22c1d6', '#2b6ef0'],
  ['#ffb03a', '#ff6a3d'],
  ['#a855f7', '#6c4cf1'],
  ['#2dd4bf', '#0ea5e9'],
  ['#fb7185', '#c026d3'],
  ['#f9d423', '#ff4e50'],
  ['#00d4ff', '#3b82f6'],
  ['#ff6a3d', '#e5187a'],
  ['#34e89e', '#0f9b8e'],
  ['#e5187a', '#7b2ff7'],
  ['#ffd54a', '#ff8a00'],
];

const GLYPHS = [
  // person (Yoli)
  `<circle cx='50' cy='33' r='9' fill='#fff'/><path d='M50 45c-11 5-19 1-25-8 5 16 13 15 13 24v14h24V61c0-9 8-8 13-24-6 9-14 13-25 8z' fill='#fff'/>`,
  // heart
  `<path d='M50 72C28 55 31 35 50 46C69 35 72 55 50 72Z' fill='#fff'/>`,
  // star
  `<path d='M50 24l7.3 15.6 17 2-12.6 11.7 3.3 16.9L50 79l-15 8.2 3.3-16.9L26 56.6l17-2z' fill='#fff'/>`,
  // chat bubble
  `<path d='M28 32h44a7 7 0 0 1 7 7v18a7 7 0 0 1-7 7H52l-13 10 2.5-10H28a7 7 0 0 1-7-7V39a7 7 0 0 1 7-7z' fill='#fff'/><g fill='#7b2ff7'><circle cx='40' cy='48' r='3.5'/><circle cx='50' cy='48' r='3.5'/><circle cx='60' cy='48' r='3.5'/></g>`,
  // smiley
  `<circle cx='38' cy='42' r='5' fill='#fff'/><circle cx='62' cy='42' r='5' fill='#fff'/><path d='M34 56c4 11 28 11 32 0' fill='none' stroke='#fff' stroke-width='6' stroke-linecap='round'/>`,
  // sun
  `<circle cx='50' cy='50' r='15' fill='#fff'/><g stroke='#fff' stroke-width='5' stroke-linecap='round'><line x1='50' y1='20' x2='50' y2='30'/><line x1='50' y1='70' x2='50' y2='80'/><line x1='20' y1='50' x2='30' y2='50'/><line x1='70' y1='50' x2='80' y2='50'/><line x1='29' y1='29' x2='36' y2='36'/><line x1='64' y1='64' x2='71' y2='71'/><line x1='71' y1='29' x2='64' y2='36'/><line x1='36' y1='64' x2='29' y2='71'/></g>`,
  // lightning
  `<path d='M56 22L32 56h14l-6 22 26-34H50z' fill='#fff'/>`,
  // crown
  `<path d='M26 64l-5-26 15 11 14-19 14 19 15-11-5 26z' fill='#fff'/>`,
  // rocket
  `<path d='M50 22c9 7 13 20 10 33l-4 9h-12l-4-9c-3-13 1-26 10-33z' fill='#fff'/><path d='M40 54l-8 11 11-3zM60 54l8 11-11-3z' fill='#fff'/><circle cx='50' cy='44' r='5' fill='#7b2ff7'/>`,
  // flower
  `<g fill='#fff'><circle cx='50' cy='32' r='9'/><circle cx='50' cy='68' r='9'/><circle cx='34' cy='41' r='9'/><circle cx='66' cy='41' r='9'/><circle cx='34' cy='59' r='9'/><circle cx='66' cy='59' r='9'/></g><circle cx='50' cy='50' r='8' fill='#ffd54a'/>`,
  // paw
  `<g fill='#fff'><circle cx='50' cy='57' r='14'/><circle cx='34' cy='42' r='6'/><circle cx='66' cy='42' r='6'/><circle cx='28' cy='55' r='5'/><circle cx='72' cy='55' r='5'/></g>`,
  // music
  `<path d='M44 30l26-5' fill='none' stroke='#fff' stroke-width='6' stroke-linecap='round'/><path d='M44 30v30M70 25v28' stroke='#fff' stroke-width='6' stroke-linecap='round'/><circle cx='38' cy='62' r='8' fill='#fff'/><circle cx='64' cy='55' r='8' fill='#fff'/>`,
];

function svgFor(i) {
  const stops = GRADS[i % GRADS.length];
  const glyph = GLYPHS[i % GLYPHS.length];
  const s = stops.map((c, k) => `<stop offset='${(k / (stops.length - 1)).toFixed(2)}' stop-color='${c}'/>`).join('');
  return `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><defs><linearGradient id='g${i}' x1='0' y1='0' x2='1' y2='1'>${s}</linearGradient></defs><rect width='100' height='100' rx='50' fill='url(#g${i})'/>${glyph}</svg>`;
}

export const AVATARS = GLYPHS.map((_, i) => ({ id: 'y' + i, svg: svgFor(i) }));

export function avatarUri(svg) {
  return 'data:image/svg+xml,' + encodeURIComponent(svg);
}
