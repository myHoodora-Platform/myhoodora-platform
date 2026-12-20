/* global make */
/**
 * The 3D words in the pictures, layers/w-*.webp: node scripts/greetings/lettering.mjs [name]...
 * three.js and the fonts (Lilita One, Kanit and Poppins, all open licence) load from the web as it runs;
 * nothing here ships.
 */
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import sharp from "sharp";
const LAYERS = join(dirname(fileURLToPath(import.meta.url)), "layers");

const LILITA = "https://fonts.gstatic.com/s/lilitaone/v17/i7dPIFZ9Zz-WBtRtedDbUEY.ttf";
const KANIT = "https://fonts.gstatic.com/s/kanit/v17/nKKS-Go6G5tXcraQI4GnVaQ.ttf";
const POPPINS = "https://fonts.gstatic.com/s/poppins/v24/pxiDyp8kv8JHgFVrJJLm81xlEA.ttf";
/** name: [text, font, look, slant, depth]. A look is the face's colour, then the side's. */
const WORDS = {
  merry: ["MERRY", KANIT, "whiteg"],
  christmas: ["CHRISTMAS!", KANIT, "gold"],
  twelve: ["12", LILITA, "gold", 0.14],
  daysof: ["DAYS OF", LILITA, "gold", 0.14],
  hoodmas: ["HOODMAS", LILITA, "white", 0.14],
  stand: ["STAND A CHANCE", KANIT, "whiter"],
  towin: ["TO", KANIT, "whiter"],
  win: ["WIN!", KANIT, "goldr", 0, 40],
  happy: ["Happy", POPPINS, "whiten"],
  newyear: ["New Year!", POPPINS, "goldn"],
  boxing: ["BOXING", KANIT, "whiter"],
  day: ["DAY", KANIT, "goldr"],
  dont: ["Don't just", POPPINS, "white"],
  watch: ["watch...", POPPINS, "white"],
  joinin: ["Join in!", POPPINS, "goldr"],
  happyg: ["Happy", POPPINS, "white"],
  holidays: ["Holidays,", POPPINS, "goldg"],
  neighbour: ["Neighbour!", POPPINS, "white"],
};
const only = process.argv.slice(2);
const b = await chromium.launch({ channel: "chrome", args: ["--use-angle=metal", "--ignore-gpu-blocklist", "--enable-gpu"] });
const p = await b.newPage();
p.on("pageerror", (e) => console.log(String(e)));
await p.setContent(`<script type="importmap">{"imports":{"three":"https://unpkg.com/three@0.170.0/build/three.module.js","three/addons/":"https://unpkg.com/three@0.170.0/examples/jsm/"}}</script><script type="module">
import * as T from "three";import{TTFLoader}from"three/addons/loaders/TTFLoader.js";import{Font}from"three/addons/loaders/FontLoader.js";import{TextGeometry}from"three/addons/geometries/TextGeometry.js";import{RoomEnvironment}from"three/addons/environments/RoomEnvironment.js";
const fonts={};window.make=async({text,url,look,tilt=[.0,.0],skew=0,depth=26,track=0})=>{fonts[url]??=new Font(await new TTFLoader().loadAsync(url));
 const r=new T.WebGLRenderer({alpha:true,antialias:true,preserveDrawingBuffer:true});r.toneMapping=T.NeutralToneMapping;r.toneMappingExposure=1.0;const W=2600,H=1100;r.setSize(W,H);
 const s=new T.Scene();const pm=new T.PMREMGenerator(r);s.environment=pm.fromScene(new RoomEnvironment(),.02).texture;s.environmentIntensity=.5;
 const L=(c,i,x,y,z)=>{const l=new T.DirectionalLight(c,i);l.position.set(x,y,z);s.add(l)};L(0xffffff,2.1,-90,170,200);L(0xfff0d0,.7,220,40,160);L(0xffffff,.7,0,-200,90);
 const g=new T.Group();const G=[0xfff04a,0xffc400,0xf58a00],Wh=[0xffffff,0xffffff,0xdfe6ea];const A={gold:[G,.12,.22,0x8a3c00],goldr:[G,.12,.22,0x7a0508],goldg:[G,.12,.22,0x063a1e],goldn:[G,.12,.22,0x0a1550],white:[Wh,0,.25,0x07502a],whiter:[Wh,0,.25,0x8a0a10],whiten:[Wh,0,.25,0x14287a],whiteg:[Wh,0,.25,0x9aa5a8],red:[[0xff4a3a,0xe0181f,0xa80a10],0,.22,0x5a0408]}[look];
 const face=new T.MeshBasicMaterial({vertexColors:true,toneMapped:false});const side=new T.MeshPhysicalMaterial({vertexColors:true,metalness:0,roughness:.6,specularIntensity:.15});side.envMapIntensity=.25;const rim=new T.Color(A[3]===undefined?0:A[0][0]).lerp(new T.Color(0xffffff),.35),dk=new T.Color(A[3]);
 let x=0;for(const ch of text){if(ch===" "){x+=22;continue}const ge=new TextGeometry(ch,{font:fonts[url],size:100,depth,curveSegments:24,bevelEnabled:true,bevelThickness:5,bevelSize:2.6,bevelSegments:8});ge.computeBoundingBox();{const P=ge.attributes.position,col=new Float32Array(P.count*3),cs=A[0].map(c=>new T.Color(c)),q=new T.Color();for(let i=0;i<P.count;i++){const t=Math.min(1,Math.max(0,P.getY(i)/72));t>.5?q.lerpColors(cs[1],cs[0],(t-.5)*2):q.lerpColors(cs[2],cs[1],t*2);col.set([q.r,q.g,q.b],i*3)}const sg=ge.groups[1];for(let i=sg.start;i<sg.start+sg.count;i+=3){const f=Math.min(P.getZ(i),P.getZ(i+1),P.getZ(i+2))>=depth-.05;for(let k=0;k<3;k++){const c=f?rim:dk;col.set([c.r,c.g,c.b],(i+k)*3)}}ge.setAttribute("color",new T.BufferAttribute(col,3));}const m=new T.Mesh(ge,[face,side]);m.position.x=x;g.add(m);const gl=fonts[url].data.glyphs[ch];x+=gl.ha*100/fonts[url].data.resolution*(100/72>2?1:1)+track;}
 const bb=new T.Box3().setFromObject(g),c=bb.getCenter(new T.Vector3());for(const m of g.children)m.position.sub(c);const k=new T.Group();k.add(g);if(skew){g.matrixAutoUpdate=false;g.matrix.makeShear(0,0,skew,0,0,0);}
 k.rotation.set(tilt[0],tilt[1],0);s.add(k);const w=bb.max.x-bb.min.x,h=bb.max.y-bb.min.y;const cam=new T.PerspectiveCamera(22,W/H,1,9000);const d=Math.max((w*1.2)/(2*Math.tan(11*Math.PI/180)*W/H),(h*1.6)/(2*Math.tan(11*Math.PI/180)));cam.position.set(0,0,d);r.render(s,cam);return r.domElement.toDataURL()};window.ready=1</script>`);
await p.waitForFunction("window.ready", null, { timeout: 60000 });

for (const [name, [text, url, look, skew = 0, depth = 30]] of Object.entries(WORDS)) {
  if (only.length && !only.includes(name)) continue;
  const png = await p.evaluate((job) => make(job), { text, url, look, skew, depth, tilt: [-0.34, -0.15] });
  const trimmed = await sharp(Buffer.from(png.split(",")[1], "base64"))
    .trim({ background: { r: 0, g: 0, b: 0, alpha: 0 }, threshold: 2 })
    .toBuffer();
  await sharp(trimmed)
    .resize({ width: 1400, withoutEnlargement: true })
    .webp({ quality: 92 })
    .toFile(join(LAYERS, `w-${name}.webp`));
}
await b.close();
