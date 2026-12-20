/* global document */
/**
 * Draws every campaign and greeting picture: real people cut out crisp, big 3D words, presents and lights behind.
 * From apps/web:
 *   node scripts/greetings/compose.mjs [art | art:format]...      formats: pop push story hero og street
 *
 * It writes public/greetings (pop-ups, push pictures, flyers), public/campaign and the app's copies of
 * those (the campaign's heads), and public/og (its share links). `-win` heads say "Stand a chance to win"; the
 * app shows them only once staff have filled in the prize.
 *
 * layers/w-*.webp are words from lettering.mjs and layers/p-*.webp props from props.mjs, both rendered in 3D.
 * layers/friends.webp and hat.webp come from myHoodora's own campaign picture. Photos, background removed with
 * cut.swift: `gifts` Pexels 5522982, `couple` 5931734, `cheerman` 4605240, `bags` 16367687, `idea` 4584449,
 * The store badges are Google's and Apple's own: don't recolour them.
 */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import QR from "qrcode";
import sharp from "sharp";

const HERE = dirname(fileURLToPath(import.meta.url));
const WEB = join(HERE, "../..");
const PUBLIC = join(WEB, "public");
const APP = join(WEB, "../mobile/assets/images");

const C = { red: "#c8101a", green: "#0b7a3b", navy: "#101c66", gold: "#ffc400", ink: "#15231c", white: "#ffffff" };

const uri = (type, data) => `data:image/${type};base64,${Buffer.from(data).toString("base64")}`;
const qr = async (link) => uri("svg+xml", await QR.toString(link, { type: "svg", errorCorrectionLevel: "M", margin: 0, color: { dark: "#10231b", light: "#ffffff" } }));
const PICTURES = {
  ...Object.fromEntries(readdirSync(join(HERE, "layers")).map((file) => [file.replace(".webp", ""), uri("webp", readFileSync(join(HERE, "layers", file)))])),
  wordmark: uri("png", await sharp(join(PUBLIC, "logo/mascot-wordmark.svg"), { density: 300 }).resize(1200).trim().png().toBuffer()),
  icon: uri("png", await sharp(join(APP, "icon.png")).extract({ left: 42, top: 30, width: 940, height: 940 }).resize(400).png().toBuffer()),
  play: uri("png", await sharp(join(HERE, "badge-play.png")).trim().png().toBuffer()),
  ios: uri("svg+xml", readFileSync(join(HERE, "badge-ios.svg"))),
  playCode: await qr("https://play.google.com/store/apps/details?id=com.myhoodora.app"),
  iosCode: await qr("https://apps.apple.com/app/id6835366892"),
};
const at = (style, html = "") => `<div style="position:absolute;${style}">${html}</div>`;
const picture = (name, style) => `<img src="${PICTURES[name]}" style="position:absolute;${style}">`;

let seed = 11;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

/** A 3D word with its shadow on the ground behind it. */
const word = (name, width, style) => picture(`w-${name}`, `width:${width}px;filter:drop-shadow(0 ${width * 0.012}px ${width * 0.012}px rgba(0,0,0,.38));${style}`);
/** A person: a soft shadow and a little extra light, so they stand clear of the background. */
const person = (name, style, light = 1.06) => picture(name, `filter:brightness(${light}) saturate(1.06) drop-shadow(0 6px 22px rgba(0,0,0,.42));${style}`);
/** A prop: `far` puts it out of focus behind the people. */
const prop = (name, style, far = 0) => picture(`p-${name}`, `filter:${far ? `blur(${far}px) brightness(.9)` : "drop-shadow(0 10px 16px rgba(0,0,0,.4))"};${style}`);
/** Our mark: the app icon on its own, which carries our name. */
const logo = (size, style) => `<img src="${PICTURES.icon}" style="position:absolute;width:${size}px;height:${size}px;border-radius:${size * 0.23}px;box-shadow:0 0 0 ${size * 0.03}px #fff,0 8px 20px rgba(0,0,0,.28);${style}">`;

/** Out-of-focus lights. */
const lights = (count, width, top, height, colours) =>
  Array.from({ length: count }, () => {
    const size = 14 + random() * 60;
    return at(`left:${random() * width}px;top:${top + random() * height}px;width:${size}px;height:${size}px;border-radius:50%;background:${colours[Math.floor(random() * colours.length)]};opacity:${0.18 + random() * 0.4};filter:blur(${size / 12}px)`);
  }).join("");
/** Gold foil falling. `clear` keeps the words' middle free. */
const confetti = (count, width, height, clear = () => false) =>
  Array.from({ length: count }, () => {
    const [x, y] = [random() * width, random() * height];
    if (clear(x / width, y / height)) return "";
    const long = 12 + random() * 26;
    return at(`left:${x}px;top:${y}px;width:${long}px;height:${6 + random() * 5}px;border-radius:3px;background:linear-gradient(90deg,#ffe98a,#f0a400);transform:rotate(${random() * 180}deg) skewX(30deg);filter:blur(${random() < 0.25 ? 3 : 0}px);opacity:${0.65 + random() * 0.35}`);
  }).join("");
const glow = (x, y, size, colour, strength = 1) => at(`left:${x - size / 2}px;top:${y - size / 2}px;width:${size}px;height:${size}px;border-radius:50%;background:radial-gradient(circle,${colour},transparent 68%);opacity:${strength}`);
/** One firework. */
const firework = (x, y, r, colour, rays = 46) => {
  const id = `f${Math.round(x)}-${Math.round(y)}`;
  const lines = [1, 0.72, 0.44].flatMap((ring, k) =>
    Array.from({ length: Math.round(rays * [1.3, 1, 0.6][k]) }, () => {
      const a = random() * Math.PI * 2;
      const out = r * ring * (0.72 + random() * 0.34);
      const [c, s] = [Math.cos(a), Math.sin(a)];
      const fall = r * (0.05 + random() * 0.09);
      const end = [x + c * out, y + s * out + fall];
      const sparks = Array.from({ length: 3 }, () => `<circle cx="${end[0] + (random() - 0.5) * r * 0.16}" cy="${end[1] + (random() - 0.5) * r * 0.16}" r="${r * (0.003 + random() * 0.006)}" fill="${colour}"/>`).join("");
      return `<path d="M${x + c * out * 0.12} ${y + s * out * 0.12}Q${x + c * out * 0.62} ${y + s * out * 0.62} ${end[0]} ${end[1]}" stroke="url(#${id})" stroke-width="${r * (0.006 + random() * 0.009)}" fill="none" stroke-linecap="round" opacity="${0.55 + random() * 0.45}"/><circle cx="${end[0]}" cy="${end[1]}" r="${r * (0.008 + random() * 0.01)}" fill="#fff"/>${sparks}`;
    }),
  );
  return `<svg style="position:absolute;inset:0;overflow:visible;mix-blend-mode:screen;filter:drop-shadow(0 0 ${r * 0.05}px ${colour})" width="10" height="10"><defs><radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${x}" cy="${y}" r="${r}"><stop offset="0" stop-color="#fff"/><stop offset=".45" stop-color="${colour}"/><stop offset="1" stop-color="#fff"/></radialGradient><radialGradient id="${id}g"><stop offset="0" stop-color="${colour}" stop-opacity=".55"/><stop offset="1" stop-color="${colour}" stop-opacity="0"/></radialGradient></defs><circle cx="${x}" cy="${y}" r="${r * 1.05}" fill="url(#${id}g)"/>${lines.join("")}<circle cx="${x}" cy="${y}" r="${r * 0.3}" fill="url(#${id}g)"/></svg>`;
};
/** Lagos at night across the water: towers with their lights on, and the Lekki-Ikoyi bridge. */
const skyline = (width, bottom) => {
  const H = 330;
  let html = "";
  for (let x = -10; x < width; ) {
    const w = 46 + random() * 58;
    const h = 90 + random() * 170 * (1 - 0.35 * Math.cos((x / width) * 9));
    const bridge = x > width * 0.36 && x < width * 0.66;
    if (!bridge) {
      html += `<rect x="${x}" y="${H - h}" width="${w}" height="${h}" fill="#0a1038"/>`;
      for (let wy = H - h + 12; wy < H - 14; wy += 17) for (let wx = x + 8; wx < x + w - 9; wx += 13) if (random() < 0.46) html += `<rect x="${wx}" y="${wy}" width="6" height="9" fill="${random() < 0.7 ? "#ffcf6b" : "#ffe9b8"}" opacity="${0.5 + random() * 0.5}"/>`;
    }
    x += w + 3;
  }
  const [m, deck] = [width * 0.51, H - 58];
  const cables = Array.from({ length: 11 }, (_, i) => [-1, 1].map((s) => `<path d="M${m} ${30 + i * 9}L${m + s * width * 0.0158 * (11 - i + 1)} ${deck}" stroke="#ffd98a" stroke-width="2" opacity=".85"/>`).join("")).join("");
  return `<svg width="${width}" height="${H}" style="position:absolute;left:0;bottom:${bottom}px">${html}${cables}<path d="M${m - 20} ${H}L${m - 5} 12H${m + 5}L${m + 20} ${H}H${m + 11}L${m} 90L${m - 11} ${H}Z" fill="#0a1038" stroke="#ffd98a" stroke-width="1.5"/><rect y="${deck}" x="${width * 0.33}" width="${width * 0.36}" height="9" fill="#0a1038"/><path d="M${width * 0.33} ${deck}H${width * 0.69}" stroke="#ffcf6b" stroke-width="3" stroke-dasharray="3 13"/></svg>`;
};
/** Neighbours with their hands up, against the light. */
const crowd = (width, style) => {
  const one = (x, y, z, fill) => {
    const lean = (random() - 0.5) * 16;
    const arm = (side) => {
      const up = random();
      if (up < 0.4) return "";
      const [ex, ey] = [side * (44 + random() * 26), 18 - random() * 22];
      const [hx, hy] = [side * (30 + random() * 52), -62 - random() * 62];
      const tilt = side * (8 + random() * 16);
      const fingers = random() < 0.35 ? `<circle r="11"/>` : [-26, -9, 8, 25].map((a) => `<path d="M0 2L${Math.sin((a * Math.PI) / 180) * 24} ${-Math.cos((a * Math.PI) / 180) * 24}" stroke-width="6.4"/>`).join("") + `<path d="M0 4L${-side * 17} -5" stroke-width="6.4"/><ellipse rx="9.5" ry="11"/>`;
      return `<path d="M${side * 34} 62L${ex} ${ey}" stroke-width="21"/><path d="M${ex} ${ey}L${hx} ${hy}" stroke-width="13"/><g transform="translate(${hx} ${hy - 8}) rotate(${tilt})">${fingers}</g>`;
    };
    const hair = [`<ellipse cy="-9" rx="25" ry="27"/>`, `<circle cy="-34" r="13"/><ellipse cy="-5" rx="23" ry="24"/>`, `<ellipse cy="-8" rx="31" ry="29"/>`, `<path d="M-23 -6Q-30 44 -24 58H24Q30 44 23 -6Z"/><ellipse cy="-6" rx="24" ry="25"/>`][Math.floor(random() * 4)];
    return `<g transform="translate(${x} ${y}) scale(${z})" fill="${fill}" stroke="${fill}" stroke-linecap="round" stroke-width="0"><g transform="rotate(${lean * 0.5})">${hair}<ellipse rx="21" ry="27"/></g><path d="M-11 14H11V40H-11Z"/><path d="M-56 260V78Q-54 46 -14 38H14Q54 46 56 78V260Z"/>${arm(-1)}${arm(1)}</g>`;
  };
  const row = (step, y, z, fill) => Array.from({ length: Math.ceil(width / step) + 1 }, (_, i) => one(i * step + (random() - 0.5) * step * 0.4, y + random() * 26, z * (0.92 + random() * 0.18), fill)).join("");
  return at(`left:0;width:${width}px;height:330px;${style}`, `<svg width="${width}" height="330" style="overflow:visible"><g style="filter:drop-shadow(0 -2px 1px #ff9d5c)">${row(84, 150, 0.72, "#1a0f38")}</g><g style="filter:drop-shadow(0 -2px 1px #ffb071)">${row(126, 222, 1.06, "#080716")}</g></svg>`);
};
/** Paint across the card for words that aren't 3D. */
const brush = (width, height, fill, style, html) =>
  at(
    `width:${width}px;height:${height}px;${style}`,
    `<svg width="${width}" height="${height}" style="position:absolute;inset:0;overflow:visible"><defs><filter id="rough" x="-5%" y="-20%" width="110%" height="140%"><feTurbulence type="fractalNoise" baseFrequency=".006 .12" numOctaves="3" seed="5"/><feDisplacementMap in="SourceGraphic" scale="46"/></filter><linearGradient id="paint" x2="1"><stop stop-color="${fill[0]}"/><stop offset=".5" stop-color="${fill[1]}"/><stop offset="1" stop-color="${fill[0]}"/></linearGradient></defs><path filter="url(#rough)" fill="url(#paint)" d="M${width * 0.05} ${height * 0.16}L${width * 0.98} ${height * 0.06}L${width * 0.94} ${height * 0.86}L${width * 0.02} ${height * 0.95}Z"/></svg><div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center">${html}</div>`,
  );
/** A satin ribbon with folded ends. */
const ribbon = (width, style, html) => {
  const h = width * 0.21;
  return at(
    `width:${width}px;height:${h}px;filter:drop-shadow(0 12px 12px rgba(0,0,0,.35));${style}`,
    `<svg viewBox="0 0 600 126" width="${width}" height="${h}" style="position:absolute;inset:0;overflow:visible"><defs><linearGradient id="satin" y2="1" x2="0"><stop stop-color="#ffffff"/><stop offset=".5" stop-color="#fff4df"/><stop offset="1" stop-color="#f1dcb8"/></linearGradient></defs><path d="M-46 34H60V130H-46L-14 82Z" fill="#dcc59c"/><path d="M646 34H540V130H646L614 82Z" fill="#dcc59c"/><path d="M28 112 60 130V100ZM572 112 540 130V100Z" fill="#a98c5c"/><path d="M28 14Q300 -14 572 14V112Q300 84 28 112Z" fill="url(#satin)"/></svg><div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;padding-bottom:${h * 0.1}px">${html}</div>`,
  );
};
const script = (size, colour, text) => `<span style="font-family:'Kaushan Script';font-size:${size}px;color:${colour};line-height:1">${text}</span>`;

/** The foot of each flyer: our wordmark (the icon is at the top), what to do, and a code per store. */
const getTheApp = () => {
  const store = (code, badge) =>
    `<div style="display:flex;flex-direction:column;align-items:center;gap:16px"><img src="${PICTURES[code]}" style="width:200px;height:200px"><img src="${PICTURES[badge]}" style="width:200px;height:59px;object-fit:contain"></div>`;
  return `<div style="position:absolute;left:0;right:0;bottom:0;height:400px;background:#fff;border-radius:56px 56px 0 0;display:flex;align-items:center;justify-content:space-between;padding:8px 64px 0">
    <div style="color:${C.ink};font-size:28px;line-height:1.4;font-weight:500;width:430px"><img src="${PICTURES.wordmark}" style="width:250px;display:block;margin-bottom:18px"><div style="font-size:50px;font-weight:800;letter-spacing:-.02em;line-height:1.04;color:${C.green};margin-bottom:12px">Get the app</div>Scan with your camera,<br>or visit <b>myhoodora.com</b></div>
    <div style="display:flex;gap:34px">${store("playCode", "play")}${store("iosCode", "ios")}</div></div>`;
};

const WARM = ["#ffd56b", "#ffb52e", "#fff0c0"];
const RED = "radial-gradient(120% 80% at 50% 62%,#f5352b 0,#d3101b 42%,#8f0610 100%)";
const GREEN = "radial-gradient(120% 80% at 50% 62%,#2aa94f 0,#0c7c3a 45%,#04401f 100%)";
const NIGHT = "linear-gradient(#070f45 0,#14207a 38%,#5a2b9c 66%,#d0559a 84%,#ff9d5c 100%)";

/**
 * Each art: its ground; `words` in a box 1000 wide and `tall` high; `scene`, the people and props, in a box
 * 1080 wide standing on its bottom edge; and a line for the flyer. Each format places the two boxes.
 */
const ARTS = {
  hoodmas: {
    ground: RED,
    tall: 455,
    words:
      word("twelve", 330, "left:80px;top:0") + picture("hat", "width:250px;left:14px;top:-78px;transform:rotate(-4deg);filter:drop-shadow(0 8px 8px rgba(0,0,0,.35))") + word("daysof", 520, "left:430px;top:44px") + word("hoodmas", 940, "left:30px;top:232px"),
    sub: "Connect. Join in. Celebrate.",
    say: "Twelve small things to do with your neighbours.",
    shift: 0.085,
    scene:
      prop("tree", "width:400px;left:-90px;bottom:70px", 5) + prop("tree", "width:340px;left:800px;bottom:130px", 7) + prop("giftWhite", "width:300px;left:730px;bottom:420px", 4) +
      prop("giftGreen", "width:300px;left:850px;bottom:120px") + person("friends", "width:940px;left:-14px;bottom:-110px;-webkit-mask:linear-gradient(90deg,transparent 1%,#000 9%)") + prop("giftGold", "width:300px;left:-30px;bottom:-40px") + prop("giftRedWhite", "width:270px;left:235px;bottom:-110px") + prop("giftRed", "width:220px;left:890px;bottom:-60px"),
  },
  win: {
    ground: GREEN,
    tall: 440,
    shift: 0.07,
    words: word("stand", 940, "left:20px;top:0") + word("towin", 190, "left:30px;top:176px") + word("win", 750, "left:225px;top:118px"),
    sub: "Join in with your Hood this Hoodmas.",
    say: "See the prize and how it works in the app.",
    scene:
      prop("giftWhite", "width:290px;left:-60px;bottom:300px", 4) + prop("giftWhite", "width:300px;left:800px;bottom:370px", 5) + prop("trophy", "width:430px;left:690px;bottom:60px") + person("cheerman", "width:900px;left:-50px;bottom:-10px") +
      prop("giftRedWhite", "width:330px;left:-40px;bottom:-70px") + prop("giftGold", "width:280px;left:640px;bottom:-70px") + prop("giftGreen", "width:260px;left:860px;bottom:-60px"),
  },
  "join-in": {
    ground: `radial-gradient(560px 620px at 100% 56%,#ffe07a 0,#f7b008 99%,transparent 100%),${GREEN}`,
    tall: 560,
    words: word("dont", 590, "left:20px;top:0") + word("watch", 540, "left:40px;top:142px") + word("joinin", 720, "left:20px;top:280px"),
    sub: "",
    say: "",
    scene: prop("tree", "width:420px;left:-70px;bottom:20px", 4) + person("idea", "width:640px;left:440px;bottom:-270px", 1.2) + picture("hat", "width:385px;left:550px;bottom:415px;transform:rotate(-20deg) scaleX(-1);filter:drop-shadow(0 8px 8px rgba(0,0,0,.35))") + prop("giftRed", "width:270px;left:20px;bottom:-40px") + prop("giftGold", "width:250px;left:215px;bottom:-80px"),
  },
  christmas: {
    ground: GREEN,
    tall: 400,
    words: word("merry", 560, "left:200px;top:0") + word("christmas", 1000, "left:0;top:150px"),
    sub: "",
    say: "Peace, good food and good company on your street today.",
    scene:
      prop("tree", "width:520px;left:-130px;bottom:-60px") + prop("tree", "width:400px;left:760px;bottom:110px", 6) + prop("giftWhite", "width:290px;left:800px;bottom:150px", 2) + person("gifts", "width:540px;left:290px;bottom:-350px") +
      prop("giftGold", "width:290px;left:40px;bottom:-60px") + prop("giftRedWhite", "width:340px;left:770px;bottom:-60px"),
  },
  "boxing-day": {
    ground: RED,
    tall: 585,
    words: word("boxing", 760, "left:120px;top:0") + word("day", 480, "left:260px;top:150px") + ribbon(560, "left:220px;top:350px;transform:rotate(-4deg)", script(82, C.red, "Share it!")),
    sub: "",
    say: "More than you need? Someone nearby could use it.",
    flyer: 0.98,
    scene: prop("giftWhite", "width:280px;left:790px;bottom:330px", 4) + person("bags", "width:860px;left:90px;bottom:-30px") + prop("giftGreen", "width:280px;left:-30px;bottom:-60px") + prop("giftGold", "width:280px;left:850px;bottom:-50px"),
  },
  "new-year": {
    ground: NIGHT,
    tall: 720,
    words:
      word("happy", 440, "left:230px;top:0") + word("newyear", 960, "left:10px;top:150px") +
      brush(620, 230, ["#f2b632", "#ffe48a"], "left:190px;top:420px;transform:rotate(-4deg)", `<span style="font:italic 700 46px Kanit;color:${C.navy};line-height:1">Welcome to</span><span style="font:italic 900 124px Kanit;color:${C.navy};line-height:.95">2027</span>`),
    sub: "",
    say: "Thank you for looking out for each other. Happy New Year from all of us.",
    sky: (w, h) =>
      w > h
        ? firework(w * 0.56, h * 0.24, h * 0.27, "#ff7ac8") + firework(w * 0.86, h * 0.24, h * 0.3, "#ffd36b") + firework(w * 0.72, h * 0.42, h * 0.2, "#7cc4ff") + firework(w * 0.05, h * 0.62, h * 0.2, "#c79bff")
        : firework(w * 0.17, h * 0.13, 210, "#ff7ac8") + firework(w * 0.86, h * 0.1, 190, "#ffd36b") + firework(w * 0.93, h * 0.42, 150, "#7cc4ff") + firework(w * 0.07, h * 0.47, 150, "#c79bff"),
    scene: (width) => skyline(width, 130) + crowd(width, "bottom:0"),
  },
  celebrate: {
    ground: RED,
    tall: 445,
    words: word("happyg", 330, "left:30px;top:14px") + word("holidays", 600, "left:385px;top:0") + word("neighbour", 960, "left:20px;top:146px"),
    sub: "From all of us at myHoodora.",
    say: "To you and everyone on your street.",
    scene: prop("tree", "width:440px;left:-90px;bottom:40px", 4) + prop("tree", "width:380px;left:790px;bottom:90px", 5) + person("couple", "width:680px;left:200px;bottom:-240px") + prop("giftGold", "width:280px;left:-20px;bottom:-50px") + prop("giftGreen", "width:280px;left:850px;bottom:-60px"),
  },
};

const SIZES = { pop: [1080, 1350], push: [1200, 600], story: [1080, 1920], hero: [1440, 756], og: [1440, 756], street: [1440, 544] };
const sub = (text, size, width) => (text ? `<div style="font:italic 600 ${size}px/1.25 Kanit;color:#fff;text-align:center;text-wrap:balance;width:${width}px;text-shadow:0 3px 8px rgba(0,0,0,.35)">${text}</div>` : "");
const box = (width, height, left, style, zoom, html) => at(`width:${width}px;${height ? `height:${height}px;` : ""}left:${left}px;${style};transform:scale(${zoom})`, html);
/** What's behind: lights, a glow at the people's shoulders, foil; or fireworks. */
const backdrop = (art, width, height) => (art.sky ? art.sky(width, height) : glow(width * 0.5, height * 0.66, height * 0.9, "rgba(255,214,110,.5)") + lights(34, width, height * 0.3, height * 0.6, WARM)) + confetti(46, width, height, (x, y) => y > 0.62);
const upright = (art, top, bottom, zoom, lineTop, text, size) =>
  box(1080, 0, 0, `bottom:${bottom}px;height:760px;transform-origin:50% 100%`, zoom, art.sky ? art.scene(1080) : art.scene) + box(1000, art.tall, 40, `top:${top}px;transform-origin:50% 0`, 1, art.words) + (text ? at(`left:40px;width:1000px;top:${lineTop}px;display:flex;justify-content:center`, sub(text, size, 1000)) : "");
const LAYOUT = {
  pop: (art) => backdrop(art, 1080, 1350) + upright(art, 206, 0, 1, 200 + art.tall, art.sub, 44) + logo(150, "left:465px;top:26px"),
  story: (art) => backdrop(art, 1080, 1560) + upright(art, 250, 352, art.flyer ?? 1.12, 256 + art.tall, [art.sub, art.say].filter(Boolean).join("<br>"), 42) + logo(180, "left:450px;top:34px") + getTheApp(),
  push: (art) => backdrop(art, 1200, 600) + wide(art, 1200, 600, 0.56, 0.74) + logo(116, "left:40px;top:26px"),
};
/** Words on the left, people on the right. */
const wide = (art, width, height, words, scene) =>
  (art.sky ? box(width / scene, 760, 0, "bottom:0;transform-origin:0 100%", scene, art.scene(width / scene)) : box(1080, 760, width - 1080 * (0.5 + scene / 2) + (art.shift ?? 0.05) * width, "bottom:0;transform-origin:50% 100%", scene, art.scene)) + box(1000, art.tall, 44, `top:${(height - art.tall * words) / 2 + (art.sky ? 52 : 34)}px;transform-origin:0 0`, words, art.words);


/** The campaign's two heads, wide. `name`: with our logo; share links carry their own. */
const head = (art, win, name) => {
  const look = win && art === "hoodmas" ? ARTS.win : ARTS[art];
  const prize = win && art === "new-year" ? at("left:780px;top:196px", word("stand", 560, "left:0;top:0") + word("towin", 118, "left:0;top:106px") + word("win", 440, "left:124px;top:70px")) : "";
  // The prize picture still says whose it is.
  const whose = look === ARTS.win ? at(`left:${name ? 220 : 52}px;top:${name ? 34 : 60}px;width:1000px;transform:scale(.3);transform-origin:0 0`, ARTS.hoodmas.words) : "";
  // New Year's share card keeps two lines of words under it.
  const height = art === "new-year" && !name ? 554 : 756;
  return { height, ground: look === ARTS.win ? RED : look.ground, html: backdrop(look, 1440, height) + wide(look, 1440, height, height / 1112, height / 822) + whose + prize + (name ? logo(136, "left:48px;top:26px") : "") };
};

/**
 * The progress street: a house per challenge, standing where campaign-art.ts's STREET says. Drawn once with
 * every window dark and once with every one lit; the apps lay each finished house's strip over the dark one.
 */
const STREET = [0, 0.172, 0.357, 0.518, 0.668, 0.856, 1];
const street = (chapter, lit) => {
  const hoodmas = chapter === "hoodmas";
  const walls = [["#f04a3c", "#a5121a"], ["#ffd25a", "#e08e00"], ["#3fbf74", "#0a6a35"], ["#fff6e2", "#e2c9a0"], ["#ff9a5c", "#d4551c"], ["#5f86f0", "#26409c"]];
  const roofs = ["#7a0b12", "#b3121b", "#063f20", "#c8101a", "#7c2a0a", "#141f5c"];
  const shade = (hex) => (lit ? hex : `color-mix(in srgb, ${hex} 42%, ${hoodmas ? "#2c0407" : "#0d1238"})`);
  const G = 478;
  const defs = walls.map(([a, b], i) => `<linearGradient id="w${i}" x2=".25" y2="1"><stop style="stop-color:${shade(a)}"/><stop offset="1" style="stop-color:${shade(b)}"/></linearGradient>`).join("");
  const glass = lit ? "url(#lamp)" : hoodmas ? "#25060a" : "#0d1230";
  const houses = walls.map((_, i) => {
    const x = STREET[i] * 1440 + 16;
    const w = (STREET[i + 1] - STREET[i]) * 1440 - 32;
    const top = [236, 170, 262, 196, 276, 182][i];
    const roof = shade(roofs[i]);
    const pane = (wx, wy, ww = w * 0.22, hh = 50) =>
      `<rect x="${wx - 6}" y="${wy - 6}" width="${ww + 12}" height="${hh + 12}" rx="7" style="fill:${shade("#ffffff")}"/><rect x="${wx}" y="${wy}" width="${ww}" height="${hh}" rx="3" fill="${glass}"/><path d="M${wx + ww / 2} ${wy}v${hh}M${wx} ${wy + hh / 2}h${ww}" style="stroke:${shade("#ffffff")}" stroke-width="5"/><rect x="${wx - 9}" y="${wy + hh + 5}" width="${ww + 18}" height="7" rx="3" style="fill:${shade("#f3e3c4")}"/>`;
    const floors = top < 200 ? [top + 40, top + 118] : [top + 46];
    const dw = w * 0.22;
    const dx = x + w * 0.39;
    const high = G - 96;
    const hat = i % 2 ? `<rect x="${x - 12}" y="${top - 24}" width="${w + 24}" height="30" rx="6" style="fill:${roof}"/><rect x="${x + 6}" y="${top - 44}" width="${w - 12}" height="22" rx="4" style="fill:${shade("#ffffff")}" opacity=".9"/>` : `<path d="M${x - 18} ${top + 6}L${x + w / 2} ${top - 92}L${x + w + 18} ${top + 6}Z" style="fill:${roof}" stroke-linejoin="round"/><path d="M${x + w / 2} ${top - 92}L${x + w + 18} ${top + 6}H${x + w / 2}Z" fill="#000" opacity=".14"/><circle cx="${x + w / 2}" cy="${top - 34}" r="15" fill="${glass}" style="stroke:${shade("#ffffff")}" stroke-width="5"/>`;
    // Bulbs along the eaves, and a wreath on the door.
    const n = Math.round(w / 24);
    const bulbs = Array.from({ length: n }, (_, k) => {
      const bx = x + ((k + 0.5) * w) / n;
      const by = top + 12 + Math.sin(((k % 4) / 4) * Math.PI) * 9;
      const colour = ["#ffd54a", "#ff5a4a", "#7be08f", "#8cc4ff"][k % 4];
      return lit ? `<circle cx="${bx}" cy="${by}" r="13" fill="${colour}" opacity=".3"/><circle cx="${bx}" cy="${by}" r="5.5" fill="${colour}"/>` : `<circle cx="${bx}" cy="${by}" r="5" fill="#5b6a63"/>`;
    }).join("");
    const wreath = `<circle cx="${dx + dw / 2}" cy="${high + 34}" r="13" fill="none" style="stroke:${shade("#1c9a4b")}" stroke-width="8"/><circle cx="${dx + dw / 2}" cy="${high + 48}" r="5" style="fill:${shade("#ff3b30")}"/>`;
    const low = [x + w * 0.09, x + w * 0.67].map((wx) => (floors.length === 1 ? "" : `<rect x="${wx}" y="${high + 30}" width="${w * 0.24}" height="34" rx="4" fill="${glass}"/>`)).join("");
    return `${lit ? `<ellipse cx="${x + w / 2}" cy="${top + 130}" rx="${w * 0.85}" ry="190" fill="url(#halo)"/>` : ""}<rect x="${x}" y="${top}" width="${w}" height="${G - top}" fill="url(#w${i})"/><rect x="${x + w * 0.9}" y="${top}" width="${w * 0.1}" height="${G - top}" fill="#000" opacity=".12"/>${hat}<rect x="${x}" y="${top + 6}" width="${w}" height="9" fill="#000" opacity=".16"/>${bulbs}${floors.flatMap((y) => [pane(x + w * 0.11, y), pane(x + w * 0.64, y)]).join("")}${low}
      <path d="M${dx - 7} ${G}V${high}a7 7 0 0 1 7 -7h${dw}a7 7 0 0 1 7 7V${G}Z" style="fill:${shade("#ffffff")}"/><rect x="${dx}" y="${high}" width="${dw}" height="${G - high}" style="fill:${roof}"/><circle cx="${dx + dw * 0.82}" cy="${high + 60}" r="4" fill="#ffd54a"/>${hoodmas ? wreath : ""}${lit ? `<path d="M${dx - 10} ${G}L${dx - 44} 544H${dx + dw + 44}L${dx + dw + 10} ${G}Z" fill="#ffd98a" opacity=".28"/>` : ""}`;
  });
  const stars = Array.from({ length: 60 }, () => `<circle cx="${random() * 1440}" cy="${random() * 230}" r="${0.8 + random() * 1.9}" fill="#fff" opacity="${0.3 + random() * 0.6}"/>`).join("");
  return {
    ground: hoodmas ? "linear-gradient(#7a060d,#c8202a 88%)" : "linear-gradient(#070f45,#3a2490 88%)",
    html: `<svg width="1440" height="544" style="position:absolute;inset:0"><defs>${defs}<linearGradient id="lamp" y2="1" x2="0"><stop stop-color="#fff3b8"/><stop offset="1" stop-color="#ffb92e"/></linearGradient><radialGradient id="halo"><stop stop-color="#ffd56b" stop-opacity=".34"/><stop offset="1" stop-color="#ffd56b" stop-opacity="0"/></radialGradient></defs>${stars}<path d="M0 372Q240 250 520 350T1080 320T1440 350V544H0Z" fill="#000" opacity=".2"/>${houses.join("")}<rect y="${G}" width="1440" height="14" fill="${lit ? "#cdbb9a" : "#4b5750"}"/><rect y="${G + 14}" width="1440" height="60" fill="#1d2430"/><path d="M0 519H1440" stroke="#fff" stroke-width="4" stroke-dasharray="46 34" opacity=".55"/></svg>`,
  };
};

/** Where each picture goes, and how it's compressed. */
const save = (art, format, win, png) => {
  const image = sharp(png);
  const head = art === "hoodmas" ? "hoodmas" : "goals";
  if (format === "pop") return image.webp({ quality: 88 }).toFile(join(PUBLIC, `greetings/${art}.webp`));
  if (format === "push") return image.jpeg({ quality: 82, mozjpeg: true }).toFile(join(PUBLIC, `greetings/${art}-push.jpg`));
  if (format === "story") return image.jpeg({ quality: 86, mozjpeg: true }).toFile(join(PUBLIC, `greetings/${art}-poster.jpg`));
  const end = win ? "-win" : "";
  if (format === "street") return Promise.all([join(PUBLIC, "campaign"), join(APP, "campaign")].map((dir) => image.clone().webp({ quality: 82 }).toFile(join(dir, `${head}-${win ? "lit" : "dark"}.webp`))));
  if (format === "hero") return Promise.all([join(PUBLIC, "campaign"), join(APP, "campaign")].map((dir) => image.clone().webp({ quality: 82 }).toFile(join(dir, `${head}-hero${end}.webp`))));
  // Share links: Hoodmas fills the card, New Year sits above two lines of words.
  if (art === "hoodmas") return image.resize(1200, 630).jpeg({ quality: 84, mozjpeg: true }).toFile(join(PUBLIC, `og/hoodmas${end}.jpg`));
  return image.resize(1200, 462).jpeg({ quality: 84, mozjpeg: true }).toFile(join(PUBLIC, "og/new-year.jpg"));
};


const FONTS = `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Kanit:ital,wght@1,600;1,700;1,900&family=Kaushan+Script&family=Outfit:wght@500;700;800&display=block">`;
// For the share cards, which add the mark themselves.
await sharp(Buffer.from(PICTURES.icon.split(",")[1], "base64")).resize(264).png({ palette: true }).toFile(join(PUBLIC, "og/app-icon.png"));

const only = process.argv.slice(2);
const browser = await chromium.launch({ channel: "chrome" });
async function draw(art, format, win = false) {
  if (only.length && !only.includes(art) && !only.includes(`${art}:${format}`)) return;
  seed = 11;
  const [width, usual] = SIZES[format];
  const { ground, html, height = usual } = format in LAYOUT ? { ground: ARTS[art].ground, html: LAYOUT[format](ARTS[art]) } : format === "street" ? street(art, win) : head(art, win, format === "hero");
  const page = await browser.newPage({ viewport: { width, height } });
  await page.setContent(`<!doctype html>${FONTS}<style>*{box-sizing:border-box;margin:0}body{width:${width}px;height:${height}px;overflow:hidden;position:relative;font:500 16px Outfit;background:${ground}}</style>${html}`);
  await page.evaluate(async () => {
    await Promise.all(["italic 600 40px Kanit", "italic 700 40px Kanit", "italic 900 40px Kanit", "40px Kaushan Script", "500 40px Outfit", "700 40px Outfit", "800 40px Outfit"].map((font) => document.fonts.load(font)));
    await Promise.all([...document.images].map((image) => image.decode()));
  });
  await save(art, format, win, await page.screenshot());
  await page.close();
}
for (const art of Object.keys(ARTS)) for (const format of Object.keys(LAYOUT)) await draw(art, format);
for (const win of [false, true]) {
  await draw("hoodmas", "hero", win);
  await draw("hoodmas", "og", win);
  await draw("new-year", "hero", win);
  await draw("hoodmas", "street", win);
  await draw("new-year", "street", win);
}
await draw("new-year", "og");
await browser.close();
