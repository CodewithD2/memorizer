// يولّد أيقونات PNG (192 و 512 و maskable) من نفس تصميم icons/icon.svg — من غير مكتبات
// node tools/make-icons.mjs
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const BG = [0x0f, 0x76, 0x6e];
const FG = [0xf6, 0xf2, 0xe9];
const PILLS = [
  [300, 118, 1], [300, 226, 1], [196, 226, 0.75], [300, 334, 1], [196, 334, 0.75], [92, 334, 0.5],
];

function insideRRect(x, y, rx, ry, w, h, r) {
  if (x < rx || y < ry || x > rx + w || y > ry + h) return false;
  const cx = Math.min(Math.max(x, rx + r), rx + w - r);
  const cy = Math.min(Math.max(y, ry + r), ry + h - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}

function render(size, { maskable = false } = {}) {
  const px = new Uint8Array(size * size * 4);
  const S = 4; // supersampling
  // maskable: الخلفية تملا كل المربع والرسمة تصغر جوه منطقة الأمان (80%)
  const scale = maskable ? 0.72 : 1;
  const off = (512 - 512 * scale) / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let bgCov = 0; const acc = [0, 0, 0];
      for (let sy = 0; sy < S; sy++) {
        for (let sx = 0; sx < S; sx++) {
          const u = ((x + (sx + 0.5) / S) / size) * 512;
          const v = ((y + (sy + 0.5) / S) / size) * 512;
          const inBg = maskable || insideRRect(u, v, 0, 0, 512, 512, 112);
          if (!inBg) continue;
          bgCov++;
          let c = BG;
          const pu = (u - off) / scale, pv = (v - off) / scale;
          for (const [rx, ry, op] of PILLS) {
            if (insideRRect(pu, pv, rx, ry, 96, 60, 30)) {
              c = BG.map((b, k) => b + (FG[k] - b) * op);
              break;
            }
          }
          acc[0] += c[0]; acc[1] += c[1]; acc[2] += c[2];
        }
      }
      const i = (y * size + x) * 4;
      if (bgCov) {
        px[i] = acc[0] / bgCov; px[i + 1] = acc[1] / bgCov; px[i + 2] = acc[2] / bgCov;
      }
      px[i + 3] = Math.round((bgCov / (S * S)) * 255);
    }
  }
  return encodePNG(size, size, px);
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function encodePNG(w, h, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    Buffer.from(rgba.buffer, y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
}

const out = new URL('../icons/', import.meta.url);
writeFileSync(new URL('icon-192.png', out), render(192));
writeFileSync(new URL('icon-512.png', out), render(512));
writeFileSync(new URL('icon-maskable-512.png', out), render(512, { maskable: true }));
console.log('icons written');
