/* global make */
/**
 * The presents, trophy and tree in the pictures, layers/p-*.webp, modelled here in 3D:
 *   node scripts/greetings/props.mjs [name]...
 * three.js loads from the web as it runs; nothing here ships.
 */
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import sharp from "sharp";
const LAYERS = join(dirname(fileURLToPath(import.meta.url)), "layers");
const only = process.argv.slice(2);
const b = await chromium.launch({ channel: "chrome", args: ["--use-angle=metal", "--ignore-gpu-blocklist", "--enable-gpu"] });
const p = await b.newPage();
p.on("pageerror", (e) => console.log(String(e)));
await p.setContent(`<script type="importmap">{"imports":{"three":"https://unpkg.com/three@0.170.0/build/three.module.js","three/addons/":"https://unpkg.com/three@0.170.0/examples/jsm/"}}</script><script type="module">
import * as T from "three";import{RoundedBoxGeometry}from"three/addons/geometries/RoundedBoxGeometry.js";import{RoomEnvironment}from"three/addons/environments/RoomEnvironment.js";
let seed=7;const rnd=()=>(seed=(seed*16807)%2147483647)/2147483647;
const phys=(color,o={})=>new T.MeshPhysicalMaterial({color,roughness:.38,clearcoat:.5,clearcoatRoughness:.2,side:T.DoubleSide,...o});
const gold=(o={})=>new T.MeshPhysicalMaterial({color:0xffcb45,metalness:1,roughness:.16,clearcoat:.4,side:T.DoubleSide,...o});
const satin=c=>c==="gold"?new T.MeshPhysicalMaterial({color:0xffc02a,metalness:.55,roughness:.28,clearcoat:.5,side:T.DoubleSide}):phys(c,{roughness:.3,sheen:.6,clearcoat:.35});
const mesh=(g,m)=>{const x=new T.Mesh(g,m);x.castShadow=x.receiveShadow=true;return x};
function loop(L,H,W,lift,mat){const n=60,pos=[],idx=[];for(let i=0;i<=n;i++){const t=i/n,x=L*(1-Math.cos(2*Math.PI*t))/2,y=H*Math.sin(2*Math.PI*t)*(.35+.65*Math.sin(Math.PI*t))+lift*x,w=W*(.3+.7*Math.sin(Math.PI*t));for(const s of[-1,-.5,0,.5,1])pos.push(x,y-(1-s*s)*.02*-1,s*w/2)}
 for(let i=0;i<n;i++)for(let k=0;k<4;k++){const a=i*5+k;idx.push(a,a+5,a+1,a+1,a+5,a+6)}const g=new T.BufferGeometry();g.setAttribute("position",new T.Float32BufferAttribute(pos,3));g.setIndex(idx);g.computeVertexNormals();return mesh(g,mat)}
function tail(len,W,mat,drop){const n=24,pos=[],idx=[];for(let i=0;i<=n;i++){const t=i/n,x=len*t,y=.05+Math.sin(t*3.1)*.09-drop*t*t,cut=0;for(const s of[-1,0,1])pos.push(x+(i===n&&s===0?-.09:0),y+Math.sin(t*9)*.012,s*W/2*(.5+.5*t))}for(let i=0;i<n;i++)for(let k=0;k<2;k++){const a=i*3+k;idx.push(a,a+3,a+1,a+1,a+3,a+4)}const g=new T.BufferGeometry();g.setAttribute("position",new T.Float32BufferAttribute(pos,3));g.setIndex(idx);g.computeVertexNormals();return mesh(g,mat)}
function bow(mat,s=1){const g=new T.Group();[[.52,.2,.25,6,0],[.42,.18,.75,5,.4]].forEach(([L,H,lift,n,o])=>{for(let i=0;i<n;i++){const l=loop(L,H,.24,lift,mat);const h=new T.Group();h.add(l);h.rotation.y=o+i/n*Math.PI*2;g.add(h)}});const k=mesh(new T.SphereGeometry(.09,32,24),mat);k.scale.y=.7;k.position.y=.12;g.add(k);g.scale.setScalar(s);return g}
function gift(w,h,d,paper,rib,o={}){const g=new T.Group(),pm=phys(paper,{roughness:.42}),rm=satin(rib),rw=Math.min(w,d)*.17;const body=mesh(new RoundedBoxGeometry(w,h,d,5,.018),pm);body.position.y=h/2;const lh=Math.min(.26,h*.26);const lid=mesh(new RoundedBoxGeometry(w+.07,lh,d+.07,5,.02),pm);lid.position.y=h-lh/2+.02;g.add(body,lid);
 const band=(bw,bh,bd,y)=>{const m=mesh(new RoundedBoxGeometry(bw,bh,bd,3,.006),rm);m.position.y=y;g.add(m)};band(rw,h,d+.02,h/2);band(w+.02,h,rw,h/2);band(rw,lh+.02,d+.092,h-lh/2+.02);band(w+.092,lh+.02,rw,h-lh/2+.02);
 if(o.dots){const dm=phys(o.dots,{roughness:.4});const dg=new T.SphereGeometry(.035,16,12);for(const f of[0,1])for(let r=0;r<Math.floor(h/.17);r++)for(let c=0;c<Math.floor(w/.17);c++){const u=(c+.5+(r%2)*.5)*.17-w/2;if(Math.abs(u)<rw*.75||Math.abs(u)>w/2-.07)continue;const y=(r+.5)*.17;if(y>h-.02)continue;const inLid=y>h-lh,z=d/2+(inLid?.035:0);const m=new T.Mesh(dg,dm);m.scale.set(1,1,.12);if(f)m.position.set(u,y,z);else{m.position.set(w/2+(inLid?.035:0),y,u);m.rotation.y=Math.PI/2}g.add(m)}}
 const B=bow(rm,o.bow??Math.min(w,d)*.85);B.position.y=h+.02;g.add(B);for(const a of[.5,2.5]){const t=tail(Math.min(w,d)*.52,.17,rm,.0);t.position.y=h+.02;t.rotation.y=-a;g.add(t)}return g}
function starShape(R,r){const s=new T.Shape();for(let i=0;i<10;i++){const a=Math.PI/2+i*Math.PI/5,q=i%2?r:R;s[i?"lineTo":"moveTo"](Math.cos(a)*q,Math.sin(a)*q)}s.closePath();return s}
const star=(R,m,d=.08)=>{const g=new T.ExtrudeGeometry(starShape(R,R*.45),{depth:d,bevelEnabled:true,bevelThickness:R*.18,bevelSize:R*.06,bevelSegments:4});g.center();return mesh(g,m)};
const P={
 trophy(){const g=new T.Group(),m=gold();const pts=[[0,.92],[.14,.93],[.1,1.0],[.085,1.12],[.12,1.2],[.085,1.28],[.16,1.36],[.4,1.52],[.58,1.8],[.66,2.2],[.7,2.62],[.75,2.66],[.75,2.72],[.69,2.73],[.64,2.64],[.6,2.2],[.5,1.8],[0,1.55]].map(a=>new T.Vector2(...a));const c=new T.SplineCurve(pts);g.add(mesh(new T.LatheGeometry(pts.flatMap((q,i)=>i<pts.length-1?[0,.25,.5,.75].map(t=>c.getPoint((i+t)/(pts.length-1))):[q]),96),m));
  for(const s of[-1,1]){const h=new T.CatmullRomCurve3([[.66,2.5,0],[1.0,2.62,0],[1.2,2.36,0],[1.1,1.98,0],[.82,1.76,0],[.56,1.72,0]].map(([x,y,z])=>new T.Vector3(x*s,y,z)));g.add(mesh(new T.TubeGeometry(h,80,.055,20),m))}
  const foot=mesh(new T.CylinderGeometry(.3,.42,.16,64),m);foot.position.y=.86;g.add(foot);const base=mesh(new RoundedBoxGeometry(1.06,.7,1.06,6,.05),phys(0x7a0c12,{roughness:.25,clearcoat:1}));base.position.y=.43;g.add(base);const plate=mesh(new RoundedBoxGeometry(.7,.34,.04,4,.02),m);plate.position.set(0,.43,.54);g.add(plate);
  const s=star(.27,gold({roughness:.3,emissive:0xff9d00,emissiveIntensity:.35}));s.position.set(0,2.2,.64);s.rotation.x=-.08;g.add(s);return g},
 giftGreen:()=>gift(1.3,1.05,1.3,0x0a7a3e,"gold"), giftRed:()=>gift(1.15,1.4,1.15,0xc40e18,"gold"), giftWhite:()=>gift(1.5,.8,1.2,0xfffaf0,0xc40e18,{dots:0xc40e18}), giftGold:()=>gift(1.2,1.0,1.2,0xf5b21a,0xc40e18), giftRedWhite:()=>gift(1.5,.95,1.2,0xc40e18,0xffffff,{dots:0xffffff}),
 bauble(c="gold"){const g=new T.Group();const s=mesh(new T.SphereGeometry(1,96,64),c==="gold"?gold({roughness:.12}):phys(c,{roughness:.12,metalness:.35,clearcoat:1}));g.add(s);const cap=mesh(new T.CylinderGeometry(.17,.19,.2,40),gold());cap.position.y=1.06;g.add(cap);const r=mesh(new T.TorusGeometry(.1,.025,16,40),gold());r.position.y=1.24;g.add(r);return g},
 baubleRed:()=>P.bauble(0xc80d18), baubleGreen:()=>P.bauble(0x08713a),
 tree(){const g=new T.Group(),N=26000,m=new T.InstancedMesh(new T.ConeGeometry(.012,.2,4),new T.MeshStandardMaterial({roughness:.75}),N),o=new T.Object3D(),c=new T.Color();m.castShadow=m.receiveShadow=true;const tier=7,prof=y=>{const t=y/3.4,k=(t*tier)%1;return (1-t)*1.25*(1-.36*k)+.03};
  for(let i=0;i<N;i++){const y=3.4*(1-Math.sqrt(rnd())),a=rnd()*6.283,br=.5+.5*Math.sin(a*9+Math.floor(y*2.1)*2.1),R=prof(y)*(.72+.28*br)*Math.pow(rnd(),.22);o.position.set(Math.cos(a)*R,y+.35-R*.16,Math.sin(a)*R);o.lookAt(Math.cos(a)*9,y-.8+rnd()*1.6,Math.sin(a)*9);o.rotateX(Math.PI/2);o.rotateZ((rnd()-.5)*1.3);o.rotateX((rnd()-.5)*1.1);o.scale.setScalar(.8+rnd()*.7);o.updateMatrix();m.setMatrixAt(i,o.matrix);c.setHSL(.37+rnd()*.03,.75,.035+rnd()*.085*(R/prof(y)));m.setColorAt(i,c)}g.add(m);
  const G=gold(),Rm=phys(0xc40e18,{roughness:.12,clearcoat:1});for(let i=0;i<74;i++){const y=.1+3.0*(i/74),a=i*2.39996,R=prof(y)*.98;const s=mesh(new T.SphereGeometry(.085-.02*y/3.4,32,24),i%2?G:Rm);s.position.set(Math.cos(a)*R,y+.28-R*.16,Math.sin(a)*R);g.add(s)}
  const lm=new T.MeshBasicMaterial({color:0xfff0b0,toneMapped:false});for(let i=0;i<260;i++){const y=3.2*(i/260),a=i*.61,R=prof(y)*1.02;const s=new T.Mesh(new T.SphereGeometry(.021,10,8),lm);s.position.set(Math.cos(a)*R,y+.36-R*.16,Math.sin(a)*R);g.add(s)}
  const st=star(.26,gold({emissive:0xffa200,emissiveIntensity:.8}));st.position.y=3.95;g.add(st);const tr=mesh(new T.CylinderGeometry(.1,.13,.5,20),phys(0x4a2a14));tr.position.y=0;g.add(tr);return g}};
window.make=({name,yaw=-.55,pitch=.22,W=1600,H=1600})=>{const r=new T.WebGLRenderer({alpha:true,antialias:true,preserveDrawingBuffer:true});r.setSize(W,H);r.toneMapping=T.NeutralToneMapping;r.toneMappingExposure=1.0;r.shadowMap.enabled=true;r.shadowMap.type=T.PCFSoftShadowMap;const s=new T.Scene();s.environment=new T.PMREMGenerator(r).fromScene(new RoomEnvironment(),.02).texture;s.environmentIntensity=.8;
 const g=P[name]();g.rotation.y=yaw;s.add(g);const bb=new T.Box3().setFromObject(g),c=bb.getCenter(new T.Vector3()),R=bb.getBoundingSphere(new T.Sphere()).radius;
 const k=new T.DirectionalLight(0xfff4e2,2.3);k.position.copy(c).add(new T.Vector3(-R*2,R*3.2,R*2.6));k.target.position.copy(c);k.castShadow=true;k.shadow.mapSize.set(4096,4096);Object.assign(k.shadow.camera,{left:-R*1.3,right:R*1.3,top:R*1.3,bottom:-R*1.3,near:.01,far:R*9});k.shadow.radius=6;k.shadow.bias=-.0006;k.shadow.normalBias=.012;s.add(k,k.target);const f=new T.DirectionalLight(0xffffff,.8);f.position.set(R*3,R,R*2);s.add(f);
 const cam=new T.PerspectiveCamera(24,W/H,.1,200),D=R*1.08/Math.sin(12*Math.PI/180);cam.position.set(c.x,c.y+Math.sin(pitch)*D,c.z+Math.cos(pitch)*D);cam.lookAt(c);r.render(s,cam);const u=r.domElement.toDataURL();r.dispose();return u};window.ready=1</script>`);
await p.waitForFunction("window.ready", null, { timeout: 60000 });
const jobs = [
  { name: "trophy", yaw: 0.0, pitch: 0.06 },
  { name: "giftGreen" },
  { name: "giftRed", yaw: -0.7 },
  { name: "giftWhite", yaw: -0.45 },
  { name: "giftGold", yaw: -0.5 },
  { name: "giftRedWhite", yaw: -0.6 },
  { name: "tree", yaw: 0, pitch: 0.05 },
];

for (const job of jobs) {
  if (only.length && !only.includes(job.name)) continue;
  const png = await p.evaluate((j) => make(j), job);
  const trimmed = await sharp(Buffer.from(png.split(",")[1], "base64"))
    .trim({ background: { r: 0, g: 0, b: 0, alpha: 0 }, threshold: 2 })
    .toBuffer();
  await sharp(trimmed)
    .resize({ width: 800, withoutEnlargement: true })
    .webp({ quality: 92 })
    .toFile(join(LAYERS, `p-${job.name}.webp`));
}
await b.close();
