// Every surface in the city: facade tiles painted here on canvas, plus shaders added to three.js standard materials.
import * as THREE from 'three';
export const U = { night: { value: 0 }, time: { value: 0 }, eye: { value: new THREE.Vector3() }, wet: { value: 0 }, sunD: { value: new THREE.Vector3(0, 1, 0) }, sunC: { value: new THREE.Color() }, skyT: { value: new THREE.Color() }, skyH: { value: new THREE.Color() } };
// matte surfaces: light from the sky without the costly reflection lookups
export const AMB = 'irradiance+=3.14159*mix(uSkyH,mix(uSkyH,uSkyT,.45),clamp(.5+.5*inverseTransformDirection(geometryNormal,viewMatrix).y,0.,1.));';
export const ambient = s => { s.uniforms.uSkyT = U.skyT; s.uniforms.uSkyH = U.skyH; s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uSkyT,uSkyH;').replace('#include <lights_fragment_maps>', AMB); };
const load = (f, srgb) => { const t = new THREE.TextureLoader().load(new URL('../tex/' + f, import.meta.url).href); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
export const tex = {}; for (const n of ['asphalt', 'sand', 'grass', 'paver', 'concrete']) { tex[n] = load(n + '.jpg', true); tex[n + 'N'] = load(n + '_n.jpg'); }
export const groundMap = new THREE.TextureLoader().load(new URL('../data/ground.png', import.meta.url).href); groundMap.flipY = false; groundMap.generateMipmaps = false; groundMap.minFilter = THREE.LinearFilter;
export const colourMap = new THREE.TextureLoader().load(new URL('../data/colour.jpg', import.meta.url).href); colourMap.flipY = false; // from Sentinel-2: brightness, greenness, warmth
// tiling smooth noise
const noise = (() => { const n = 128, d = new Uint8Array(n * n * 4), lat = [8, 16, 32, 64].map(k => Float32Array.from({ length: k * k }, Math.random)); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) for (let c = 0; c < 4; c++) { let v = 0, a = .5; [8, 16, 32, 64].forEach((k, q) => { const L = lat[q], u = x / n * k, w = y / n * k, i = u | 0, j = w | 0, f = u - i, g = w - j, s = f * f * (3 - 2 * f), t = g * g * (3 - 2 * g), P = (a, b) => L[((b + c * 3) % k) * k + (a + c * 5) % k]; v += a * ((P(i, j) * (1 - s) + P(i + 1, j) * s) * (1 - t) + (P(i, j + 1) * (1 - s) + P(i + 1, j + 1) * s) * t); a *= .5; }); d[(y * n + x) * 4 + c] = v / .9375 * 255; } const t = new THREE.DataTexture(d, n, n); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t; })();
export { noise };

// ---------- facade tiles: each is one bay wide and one floor tall. Transparent paint = takes the building's colour.
const S = 256, LAYERS = 13;
function facade() {
  const col = new Uint8Array(S * S * 4 * LAYERS), mask = new Uint8Array(S * S * 4 * LAYERS);
  const cv = () => { const c = document.createElement('canvas'); c.width = c.height = S; return c.getContext('2d', { willReadFrequently: true }); };
  const R = (g, x, y, w, h, f) => { g.fillStyle = f; g.fillRect(x * S, y * S, w * S, h * S); };
  const draw = (i, f) => { const g = cv(), m = cv(), t = cv(); R(g, 0, 0, 1, 1, '#fff'); R(m, 0, 0, 1, 1, '#000'); R(t, 0, 0, 1, 1, '#fff'); R(g, 0, 0, 1, .012, 'rgba(0,0,0,.28)'); R(g, 0, .985, 1, .015, 'rgba(0,0,0,.18)');
    // solid(): not tinted by wall colour. glass(): shiny, may light up at night
    const solid = (x, y, w, h, f) => { R(g, x, y, w, h, f); R(t, x, y, w, h, '#000'); }, glass = (x, y, w, h, top = '#5f7480', bot = '#1c2529') => { const a = g.createLinearGradient(0, y * S, 0, (y + h) * S); a.addColorStop(0, top); a.addColorStop(1, bot); solid(x, y, w, h, '#000'); R(g, x, y, w, h, a); R(m, x, y, w, h, '#ff0'); }, shade = (x, y, w, h, a = .35) => { const q = g.createLinearGradient(0, y * S, 0, (y + h) * S); q.addColorStop(0, `rgba(20,14,8,${a})`); q.addColorStop(1, 'rgba(20,14,8,0)'); R(g, x, y, w, h, q); };
    f({ g, m, t, solid, glass, shade }); const A = g.getImageData(0, 0, S, S).data, B = m.getImageData(0, 0, S, S).data, C = t.getImageData(0, 0, S, S).data; for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const s = ((S - 1 - y) * S + x) * 4, d = (i * S * S + y * S + x) * 4; col[d] = A[s]; col[d + 1] = A[s + 1]; col[d + 2] = A[s + 2]; col[d + 3] = C[s]; mask[d] = B[s]; mask[d + 1] = B[s + 1]; mask[d + 3] = 255; } };
  const win = (q, x, y, w, h, frame, bars = 5, cross = 2) => { q.solid(x - .025, y - .025, w + .05, h + .05, '#e9e2d4'); q.solid(x, y, w, h, frame); const p = w / cross; for (let i = 0; i < cross; i++) { q.glass(x + i * p + .012, y + .014, p - .024, h * .26); q.glass(x + i * p + .012, y + h * .26 + .028, p - .024, h * .74 - .042); } q.g.globalAlpha = .75; for (let i = 1; i < bars * 2; i++) R(q.g, x + w * i / (bars * 2), y, .005, h, '#2b2622'); for (let i = 1; i < 4; i++) R(q.g, x, y + h * i / 4, w, .007, '#2b2622'); q.g.globalAlpha = 1; q.shade(x, y, w, h * .5, .75); q.solid(x - .04, y + h + .02, w + .08, .026, '#cfc6b4'); };
  draw(0, () => { });
  draw(1, q => { q.shade(.18, .22, .64, .2, .3); win(q, .24, .27, .52, .42, '#5a3a24'); });
  draw(2, q => { win(q, .38, .25, .24, .2, '#8c8a84', 3, 1); q.g.globalAlpha = .5; R(q.g, .8, 0, .025, 1, '#8d8478'); q.g.globalAlpha = 1; });
  draw(3, q => { q.shade(0, 0, 1, .55, .5); q.solid(.2, .24, .3, .76, '#6b4428'); for (const y of [.29, .53, .77]) { q.solid(.23, y, .11, .19, '#7d5333'); q.solid(.36, y, .11, .19, '#7d5333'); } q.solid(.45, .62, .02, .04, '#caa24a'); win(q, .58, .3, .28, .36, '#6b4428', 3, 1); });
  draw(4, q => { q.solid(.04, .14, .92, .86, '#7f8a92'); for (let i = 0; i < 26; i++) { R(q.g, .04, .14 + i * .033, .92, .012, i % 2 ? '#a3adb3' : '#5d666d'); } q.solid(.04, .06, .92, .08, '#4a5056'); q.solid(.44, .93, .12, .04, '#2a2d30'); q.shade(.04, .14, .92, .3, .5); });
  draw(5, q => { q.solid(.03, .1, .94, .9, '#2a221a'); const c = ['#c9402e', '#e2b13c', '#3f7fb5', '#e8e2d2', '#4b9a57', '#d9772b', '#b34a7c', '#e9d9a0']; let s = 7; const r = () => (s = s * 16807 % 2147483647) / 2147483647; for (let y = 0; y < 6; y++) { let x = .05; while (x < .93) { const w = .025 + r() * .04; q.solid(x, .2 + y * .1, w, .075, c[r() * 8 | 0]); x += w + .008; } q.solid(.04, .275 + y * .1, .92, .012, '#8a6c48'); } q.solid(.08, .8, .84, .2, '#a98a62'); q.solid(.08, .79, .84, .025, '#d8c49a'); q.solid(.1, .115, .8, .025, '#fff6da'); R(q.g, .03, .1, .94, .69, 'rgba(30,20,12,.42)'); q.shade(.03, .1, .94, .5, .5); R(q.m, .03, .1, .94, .9, '#0f0'); });
  draw(6, q => { q.solid(0, 0, 1, 1, '#8d969c'); for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) q.glass(i / 3 + .008, j / 2 + .012, 1 / 3 - .016, .5 - .024, '#7ea6bd', '#36586c'); q.solid(0, .86, 1, .14, '#5b6c78'); });
  draw(7, q => { q.shade(0, .16, 1, .12, .4); q.solid(0, .22, 1, .5, '#d8d4ca'); for (let i = 0; i < 4; i++) q.glass(i / 4 + .012, .25, .226, .44); q.shade(0, .22, 1, .2, .6); });
  draw(8, q => { q.solid(0, 0, 1, 1, '#fff'); R(q.t, 0, 0, 1, 1, '#fff'); for (let i = 0; i < 20; i++) { const g = q.g.createLinearGradient(i / 20 * S, 0, (i + 1) / 20 * S, 0); g.addColorStop(0, 'rgba(0,0,0,.26)'); g.addColorStop(.5, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(0,0,0,.26)'); R(q.g, i / 20, 0, 1 / 20, 1, g); } });
  draw(9, q => { q.shade(.1, .12, .8, .3, .5); q.solid(.18, .2, .64, .8, '#d9cfbc'); q.solid(.22, .24, .56, .76, '#5b3218'); for (const x of [.25, .52]) for (const y of [.29, .53, .77]) { q.solid(x, y, .23, .2, '#7a4726'); q.solid(x + .03, y + .03, .17, .14, '#683a1d'); } q.solid(.47, .6, .025, .07, '#d3ab4c'); q.solid(.505, .6, .025, .07, '#d3ab4c'); });
  draw(10, q => { q.shade(.1, .2, .8, .16, .35); win(q, .14, .24, .72, .46, '#e6e6e2', 0, 3); });
  draw(11, q => { q.solid(.2, .2, .6, .56, '#c98d6c'); q.g.fillStyle = '#efe0c6'; q.g.beginPath(); q.g.moveTo(.27 * S, .72 * S); q.g.lineTo(.27 * S, .42 * S); q.g.quadraticCurveTo(.3 * S, .3 * S, .5 * S, .24 * S); q.g.quadraticCurveTo(.7 * S, .3 * S, .73 * S, .42 * S); q.g.lineTo(.73 * S, .72 * S); q.g.fill(); q.glass(.33, .42, .34, .3, '#4a5a62', '#1b2225'); q.g.strokeStyle = '#7a4a30'; q.g.lineWidth = 2; for (let i = 0; i < 9; i++) for (let j = 0; j < 8; j++) q.g.strokeRect((.33 + i * .038) * S, (.42 + j * .038) * S, .038 * S, .038 * S); });
  draw(12, q => { for (let i = 0; i < 2; i++) { const x = .25 + i * .5; q.solid(x - .2, .12, .4, .88, '#e8a35c'); q.g.fillStyle = '#6a2f1c'; q.g.beginPath(); q.g.moveTo((x - .14) * S, S); q.g.lineTo((x - .14) * S, .45 * S); q.g.quadraticCurveTo((x - .1) * S, .25 * S, x * S, .2 * S); q.g.quadraticCurveTo((x + .1) * S, .25 * S, (x + .14) * S, .45 * S); q.g.lineTo((x + .14) * S, S); q.g.fill(); } q.solid(0, .03, 1, .06, '#d2542c'); });
  const T = d => { const t = new THREE.DataArrayTexture(d, S, S, LAYERS); t.format = THREE.RGBAFormat; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t; }; return [T(col), T(mask)];
}
// ---------- helper: adds code to a standard material
function patch({ roughness, envMapIntensity, ...opt }, o) {
  const m = new THREE.MeshLambertMaterial(opt); m.onBeforeCompile = s => {
    Object.assign(s.uniforms, { uNight: U.night, uTime: U.time, uNoise: { value: noise } }, o.uniforms || {}); ambient(s);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vW;${o.vhead || ''}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${o.vert || ''}`).replace('#include <project_vertex>', `#include <project_vertex>\n#ifdef USE_INSTANCING\n vW=(modelMatrix*instanceMatrix*vec4(transformed,1.)).xyz;\n#else\n vW=(modelMatrix*vec4(transformed,1.)).xyz;\n#endif`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vW;uniform float uNight,uTime;uniform sampler2D uNoise;float gRough,gGlow;vec3 gN;vec3 gEm;\n#define N2(p) texture2D(uNoise,p)\n${o.head || ''}`).replace('#include <map_fragment>', `gRough=1.;gN=vec3(0.);gEm=vec3(0.);\n${o.frag || ''}`).replace('#include <normal_fragment_maps>', `if(dot(gN,gN)>0.)normal=normalize(normal+(viewMatrix*vec4(gN,0.)).xyz);`).replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=gEm;');
  }; m.customProgramCacheKey = () => o.key; return m;
}
const HASH = `uint hh(uint s,uint e,uint b,uint f){uint a=(s*0x9E3779B1u)^(e*0x85EBCA6Bu+b*0xC2B2AE35u+f*0x27D4EB2Fu);a^=a>>15;a*=0x2C1B3C6Du;a^=a>>12;return a;}
int pick(int t,int e,int b,int f,int nb,uint s){int r=int(hh(s,uint(e),uint(b),uint(f))&15u);
if(t==3)return(f==1&&r<5)?2:8;if(t==5)return(e==0&&b==0)?9:(r<4?2:0);if(t==6)return 12;
if(t==4){int k=int(s&3u);return k==0?6:k==1?7:r<13?10:2;}
if(t==2&&f==0&&e==0)return r<9?5:4;
if(t==1)return(e&1)==0?(r<6?3:r<14?10:2):(r<8?10:r<11?2:0);
if(e==0){if(f==0&&b==(nb>>1))return 9;if(f>0&&r<6)return 3;if(r<12)return 1;return r==12?11:0;}
return r<5?1:r<8?2:0;}`;
export function buildingMaterial() {
  const [a, b] = facade();
  return patch({ roughness: .88, envMapIntensity: .9 }, { key: 'bld', uniforms: { tA: { value: a }, tM: { value: b }, tC: { value: tex.concrete }, uSunD: U.sunD, uSunC: U.sunC },
    vhead: 'attribute vec2 aU;attribute vec4 aB,aC;varying vec3 vNw;varying vec2 vU;flat varying vec4 vB,vC;', vert: 'vU=aU;vB=aB;vC=aC;vNw=normal;',
    head: `varying vec3 vNw;uniform vec3 uSunD,uSunC;precision highp sampler2DArray;uniform sampler2DArray tA,tM;uniform sampler2D tC;varying vec2 vU;flat varying vec4 vB,vC;${HASH}`,
    frag: `uint seed=uint(vB.x+.5)+uint(vB.y+.5)*256u;int ty=int(vB.z+.5),ew=int(vB.w+.5),ed=ew>>4,nb=ew&15;vec3 pc=pow(vC.rgb/255.,vec3(2.2));
vec4 nz=N2(vW.xz*.013+vW.y*.021);
if(ew==255){float g=N2(vU*.09).r;vec3 c=texture2D(tC,vU*.8).rgb;diffuseColor.rgb=mix(vec3(.50,.47,.43),vec3(.72,.68,.62),g)*(.55+c.g*2.6)*(ty==3?vec3(.86,.92,.97):mix(vec3(1.),pc*1.25,.3));gRough=.95;}
else{vec2 cell=floor(vU);cell.y=min(cell.y,vC.a-1.);vec2 f=clamp(vU-cell,0.,1.);
int L=vU.y<0.?0:pick(ty,ed,int(cell.x),int(cell.y),nb,seed);
vec2 dx=dFdx(vU),dy=dFdy(vU);vec4 t=textureGrad(tA,vec3(f,float(L)),dx,dy);vec4 m=textureGrad(tM,vec3(f,float(L)),dx,dy);t.rgb=pow(t.rgb,vec3(2.2));
float grime=texture2D(tC,vec2(vU.x*1.1,vU.y*.9)).g;float streak=N2(vec2(vU.x*.31+vB.x*.1,vU.y*.03)).g,run=smoothstep(.52,.85,streak)*smoothstep(0.,1.,fract(vU.y/vC.a));
vec3 wall=pc*(.80+grime*1.05)*mix(1.,.72,run)*mix(.84,1.05,nz.r);
float low=1.-smoothstep(0.,.5,vU.y);wall=mix(wall,wall*vec3(.66,.58,.5),low*.7);
diffuseColor.rgb=mix(t.rgb,t.rgb*wall,t.a);gRough=mix(.9,.07,m.r);
uint w=hh(seed,uint(ed)+40u,uint(cell.x),uint(cell.y));float on=step(float(w&255u)/255.,m.g>.5&&m.r<.5?.85:.34);vec3 lamp=(w>>9&3u)==0u?vec3(.75,.88,1.):vec3(1.,.72,.4);
gEm=lamp*on*uNight*m.g*(m.r<.5?t.rgb*2.2+.05:vec3(.55));gEm*=.35+.65*float(w>>12&7u)/7.;
if(m.r>.3){vec3 V=normalize(vW-cameraPosition),R=reflect(V,vNw);float F=.07+.93*pow(1.-clamp(-dot(V,vNw),0.,1.),5.);gEm+=m.r*(mix(uSkyH,uSkyT,clamp(R.y*1.4,0.,1.))*1.6*F+uSunC*pow(max(dot(R,uSunD),0.),220.)*1.2);}}` });
}
export function roadMaterial() {
  return patch({ roughness: .93, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }, { key: 'road', uniforms: { tA: { value: tex.asphalt }, tN: { value: tex.asphaltN }, tS: { value: tex.sand }, tC: { value: tex.concrete }, uWet: U.wet }, vhead: 'attribute vec2 aU;attribute vec4 aR;varying vec2 vU;varying vec4 vR;', vert: 'vU=aU;vR=aR;',
    head: 'uniform sampler2D tA,tN,tS,tC;uniform float uWet;varying vec2 vU;varying vec4 vR;float ln(float d,float w){float a=fwidth(d);return(1.-smoothstep(w-a*.5,w+a,abs(d)))*min(1.,w*2./a);}',
    frag: `vec2 p=vW.xz;float hw=vR.x/10.,ac=abs(vU.y),cl=floor(vR.y+.5);vec4 n1=N2(p*.007),n2=N2(p*.05);
vec3 a=texture2D(tA,p*.23).rgb,a2=texture2D(tA,p*.061+.3).rgb;vec3 c=a*(.55+a2*4.2);float maj=1.-smoothstep(1.5,2.5,cl);c*=1.18;
c*=mix(mix(1.55,2.1,n1.r),mix(1.35,1.7,n1.g),maj)*vec3(1.06,1.,.93);
{vec2 mh=vec2(mod(vU.x+hw*7.,46.)-23.,vU.y-hw*.45*(fract(floor((vU.x+hw*7.)/46.)*.618)>.5?1.:-1.));float md=length(mh);if(cl<4.&&md<.42){float rg=step(.31,md);c=mix(vec3(.11,.105,.1)*(1.+.5*step(.5,fract(mh.x*9.))*step(.5,fract(mh.y*9.))),vec3(.33,.32,.3),rg);}}
float pt=smoothstep(.66,.68,N2(p*.021+.5).b);c*=mix(1.,.76,pt);float crk=1.-smoothstep(.0,.018,abs(N2(p*.035).a-.5));c*=1.-crk*.16*(1.-maj*.7);
float lane=hw>4.6?3.4:hw;float tr=abs(fract(ac/max(lane,1.)*1.)-.5);c*=mix(.9,1.03,smoothstep(.05,.3,abs(tr-.22)));
vec3 sd=texture2D(tS,p*.3).rgb*vec3(1.08,1.06,.98);float e=smoothstep(hw-mix(1.1,.55,maj),hw+.05,ac+(n2.r-.5)*1.3);float jn=step(2.5,vR.z);e*=1.-jn;float dust=max(e*.85,smoothstep(.52,.8,n1.b)*mix(.42,.12,maj));c=mix(c,sd,dust);
float k=floor(vR.z+.5);float wear=smoothstep(.2,.62,n2.g+.2);vec3 paint=vec3(.78,.77,.72);float q=0.;
if(k==1.){float two=1.-vR.w;q=max(q,ln(ac-(hw-.32),.07));float nl=max(1.,floor(hw*2./3.3+.5)),w=hw*2./nl,x=(vU.y+hw)/w,d=(abs(fract(x+.5)-.5))*w;float in_=step(.5,x)*step(x,nl-.5);if(cl<3.)q=max(q,ln(d,.065)*in_*step(fract(vU.x/9.),.36));if(two>.5&&nl<2.)q=max(q,ln(vU.y,.06)*step(fract(vU.x/9.),.36));}
if(k==2.)q=step(fract(vU.y/1.1),.5)*step(ac,hw-.5)*.92;
c=mix(c,paint,q*wear*.88);diffuseColor.rgb=c;gRough=mix(.96,.72,maj)-uWet*.45*(1.-e);vec3 nn=texture2D(tN,p*.23).xyz-.5;gN=vec3(nn.x,0.,-nn.y)*.7;` });
}
export function groundMaterial() {
  return patch({ roughness: 1 }, { key: 'gnd', uniforms: { tM: { value: groundMap }, tS: { value: tex.sand }, tN: { value: tex.sandN }, tG: { value: tex.grass }, tK: { value: colourMap } }, head: 'uniform sampler2D tM,tS,tN,tG,tK;',
    frag: `vec2 p=vW.xz;vec4 m=texture2D(tM,(p+3072.)/6144.);if(m.r>.503)discard;vec4 n=N2(p*.006),k=N2(p*.043);
vec3 s=texture2D(tS,p*.21).rgb,s2=texture2D(tS,p*.037).rgb,g=texture2D(tG,p*.27).rgb;vec3 c=mix(s,s2,.4)*mix(vec3(1.12,1.08,.98),vec3(.98,1.,.97),n.r);vec3 sat=texture2D(tK,(p+3072.)/6144.).rgb;c=mix(c,c*vec3(.8,.78,.76),m.b*.35);c*=mix(1.,clamp(sat.r*2.,.45,1.5),.75)*mix(vec3(1.),vec3(.6+sat.b*.8,1.,1.4-sat.b*.8),.5);
float gr=smoothstep(.49,.52,m.g+(k.r-.5)*.03)*.92+smoothstep(.2,.62,sat.g+(n.g-.5)*.3+(k.g-.5)*.35)*.9;c=mix(c,g*vec3(.78,1.02,.5)*(.75+k.b*.5),clamp(gr,0.,1.));diffuseColor.rgb=c;vec3 nn=texture2D(tN,p*.21).xyz-.5;gN=vec3(nn.x,0.,-nn.y)*.8;` });
}
export function pavingMaterial() {
  return patch({ roughness: .92, side: THREE.DoubleSide }, { key: 'pave', uniforms: { tP: { value: tex.paver }, tN: { value: tex.paverN }, tG: { value: tex.grass }, tC: { value: tex.concrete } }, vhead: 'attribute vec2 aU;attribute vec4 aR;varying vec2 vU;varying float vK;', vert: 'vU=aU;vK=aR.x;', head: 'uniform sampler2D tP,tN,tG,tC;varying vec2 vU;varying float vK;',
    frag: `vec4 n=N2(vW.xz*.05);if(vK<.5){diffuseColor.rgb=texture2D(tP,vU*.42).rgb*mix(vec3(1.05,.82,.7),vec3(1.2,1.1,1.),n.r)*1.1;vec3 q=texture2D(tN,vU*.42).xyz-.5;gN=vec3(q.x,0.,-q.y)*.8;}else if(vK<2.5){diffuseColor.rgb=mix(texture2D(tG,vU*.3).rgb*vec3(.7,1.,.45),vec3(.42,.32,.2),smoothstep(.5,.7,n.g)*.6);}else if(vK<5.){diffuseColor.rgb=texture2D(tC,vU*.15).rgb*2.6;}
else{float st=step(.5,fract(vU.x/3.));vec3 a=vK<10.5?vec3(.7,.68,.63):vec3(.82,.6,.08);diffuseColor.rgb=mix(a,vec3(.06),st)*(.6+n.r*.7);}` });
}
export const propMaterial = () => patch({ roughness: .85, side: THREE.DoubleSide }, { key: 'prop', uniforms: { tC: { value: tex.concrete } }, vhead: 'attribute vec4 aC;varying vec4 vC;', vert: 'vC=aC;', head: 'varying vec4 vC;uniform sampler2D tC;', frag: `vec3 c=pow(vC.rgb,vec3(2.2));float k=vC.a*255.;float g=texture2D(tC,vW.xy*.31+vW.zy*.27).g;if(k>240.)c*=.72+g*1.4;else if(k>150.)gRough=.42;else gEm=c*uNight*2.5;diffuseColor.rgb=c;` });
// ---------- sky
export function sky() {
  const u = { sun: { value: new THREE.Vector3(0, 1, 0) }, top: { value: new THREE.Color() }, hor: { value: new THREE.Color() }, glow: { value: new THREE.Color() }, disc: { value: 1 }, uNight: U.night, uTime: U.time, uNoise: { value: noise } };
  const m = new THREE.ShaderMaterial({ uniforms: u, side: THREE.BackSide, depthWrite: false, fog: false, vertexShader: 'varying vec3 d;void main(){d=position;vec4 p=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.);gl_Position=p.xyww;}',
    fragmentShader: `varying vec3 d;uniform vec3 sun,top,hor,glow;uniform float disc,uNight,uTime;uniform sampler2D uNoise;void main(){vec3 v=normalize(d);float h=max(v.y,0.);vec3 c=mix(hor,top,pow(smoothstep(0.,.75,h),.55));float s=max(dot(v,sun),0.);c+=glow*(pow(s,6.)*.28+pow(s,60.)*.5);c+=glow*disc*smoothstep(.99985,.99996,s)*30.;
if(v.y>.02){vec2 p=v.xz/(v.y+.12);float n=texture2D(uNoise,p*.045+uTime*.00012).r*.65+texture2D(uNoise,p*.13-uTime*.0002).g*.35;float k=smoothstep(.54,.78,n)*smoothstep(.02,.22,v.y)*.55;c=mix(c,mix(hor*1.12+glow*.25*pow(s,3.),vec3(.05,.055,.07),uNight*.9),k);
vec2 g=floor(v.xz/(v.y+.3)*170.);float r=fract(sin(dot(g,vec2(12.9898,78.233)))*43758.5453);c+=step(.9965,r)*uNight*uNight*(1.-k*1.6)*.35*smoothstep(.05,.4,v.y);}
gl_FragColor=vec4(c,1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}` });
  const o = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), m); o.frustumCulled = false; o.renderOrder = -10; o.u = u; return o;
}
