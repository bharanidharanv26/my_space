import sharp from 'sharp';
import { mkdir, writeFile } from 'node:fs/promises';
await mkdir('public/wallpapers', { recursive: true });
await mkdir('public/icons', { recursive: true });
const svg = body => `<svg xmlns="http://www.w3.org/2000/svg" width="2560" height="1440" viewBox="0 0 2560 1440">${body}</svg>`;
const gradient = (id, a, b) => `<linearGradient id="${id}" x2="0" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`;
const mountains = (sky, glow, back, mid, front, lake = false) => `<defs>${gradient('sky', sky, glow)}${gradient('water', mid, front)}<radialGradient id="sun"><stop stop-color="${glow}" stop-opacity=".7"/><stop offset="1" stop-color="${glow}" stop-opacity="0"/></radialGradient></defs><path fill="url(#sky)" d="M0 0h2560v1440H0z"/><ellipse cx="1860" cy="510" rx="960" ry="700" fill="url(#sun)"/><circle cx="1860" cy="400" r="88" fill="${glow}" opacity=".65"/><path d="M0 880 220 630 400 740 780 250 1120 680 1370 480 1800 820 2120 420 2560 790V1440H0" fill="${back}"/><path d="m780 250-143 190 150-56 98 64zM2120 420l-140 175 140-64 80 51z" fill="${glow}" opacity=".38"/><path d="M0 1030 360 720 720 980 1120 620 1480 1050 1910 690 2310 900 2560 680V1440H0" fill="${mid}"/><path d="M0 1110 310 1000 630 1160 1060 1000 1400 1200 1850 1020 2210 1140 2560 940V1440H0" fill="${front}"/>${lake ? '<path d="M950 1100 1300 1080 1670 1440H440Z" fill="url(#water)"/><path d="M1040 1160h200m-260 40h310m-410 90h470m-610 100h740" stroke="' + glow + '" stroke-width="2" opacity=".25"/>' : ''}`;
const forest = Array.from({ length: 100 }, (_, i) => { const x = (i * 277) % 2660 - 50; const y = 650 + (i * 101) % 650; const h = 130 + (i * 31) % 380; return `<path d="M${x} ${y - h}l${h / 3} ${h}h-${h * 2 / 3}Z" fill="${i % 3 === 0 ? '#183a39' : '#122b30'}" opacity=".75"/>`; }).join('');
const stars = Array.from({ length: 340 }, (_, i) => `<circle cx="${(i * 197) % 2560}" cy="${(i * 113) % 1200}" r="${i % 4 === 0 ? 2 : 1}" fill="#fff" opacity="${.2 + i % 6 * .13}"/>`).join('');
const images = {
  alpine: mountains('#203340', '#b3bfae', '#637877', '#374f54', '#152d37', true),
  forest: mountains('#34565d', '#c9d9bf', '#64817b', '#355957', '#142f35') + forest,
  cosmos: `<defs>${gradient('sky', '#111c37', '#332b4a')}<radialGradient id="nebula"><stop stop-color="#9d729f" stop-opacity=".35"/><stop offset="1" stop-color="#4a4564" stop-opacity="0"/></radialGradient></defs><path d="M0 0h2560v1440H0z" fill="url(#sky)"/><ellipse cx="1450" cy="550" rx="1200" ry="650" fill="url(#nebula)" transform="rotate(-24 1450 550)"/>${stars}<circle cx="1940" cy="500" r="190" fill="#a3a0b0"/><circle cx="1880" cy="450" r="190" fill="#26243e"/><path d="M0 1300 600 1090 1100 1220 1670 1040 2560 1230v300H0" fill="#111c2e"/>`,
  flow: `<defs>${gradient('sky', '#b6b8ac', '#5c7884')}${gradient('wave', '#d0ccc1', '#42616d')}</defs><path d="M0 0h2560v1440H0z" fill="url(#sky)"/><path d="M-200 1100C300-700 1350 1600 2760-200V1440H-200" fill="url(#wave)"/><path d="M-200 1300C400 0 1300 1750 2760 200v1240H-200" fill="#496976" opacity=".5"/><path d="M0 1440C700 480 1500 1900 2560 760v680Z" fill="#244c5c" opacity=".5"/>`,
  dunes: `<defs>${gradient('sky', '#ddd5c6', '#b8afa0')}${gradient('dune', '#c3b59c', '#918571')}</defs><path d="M0 0h2560v1440H0z" fill="url(#sky)"/><circle cx="1900" cy="400" r="110" fill="#eee4d3"/><path d="M0 1000Q900 450 2560 1050V1440H0" fill="url(#dune)"/><path d="M0 1280Q1600 500 2560 1060V1440H0" fill="#827c6f"/><path d="M0 1260Q1000 850 2560 1420v20H0" fill="#5f655f"/>`,
  lake: mountains('#4f6a7f', '#e3bda1', '#888892', '#626e7e', '#2f4859', true),
};
for (const [name, body] of Object.entries(images)) await sharp(Buffer.from(svg(body))).jpeg({ quality: 92 }).toFile(`public/wallpapers/${name}.jpg`);
const icon = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" rx="45" fill="#080d0a"/><rect x="16" y="16" width="224" height="224" rx="32" fill="none" stroke="#244b35" stroke-width="4"/><path d="m58 79 49 49-49 49m65 0h70" fill="none" stroke="#39ff88" stroke-width="16" stroke-linejoin="round" stroke-linecap="square"/></svg>`;
const png = await sharp(Buffer.from(icon)).png().toBuffer();
await writeFile('public/icons/app.png', png);
const header = Buffer.alloc(22); header.writeUInt16LE(1, 2); header.writeUInt16LE(1, 4); header.writeUInt16LE(1, 10); header.writeUInt16LE(32, 12); header.writeUInt32LE(png.length, 14); header.writeUInt32LE(22, 18);
await writeFile('public/icons/app.ico', Buffer.concat([header, png]));
console.log('Created six original offline wallpapers and application icons.');
