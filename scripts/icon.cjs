const { mkdirSync, writeFileSync } = require('node:fs');
const { deflateSync } = require('node:zlib');

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (~crc) >>> 0;
}

function chunk(kind, data) {
  const named = Buffer.concat([Buffer.from(kind), data]);
  const size = Buffer.alloc(4);
  const crc = Buffer.alloc(4);
  size.writeUInt32BE(data.length);
  crc.writeUInt32BE(crc32(named));
  return Buffer.concat([size, named, crc]);
}

const length = 256;
const pixels = Buffer.alloc(length * (length * 4 + 1));
const header = Buffer.alloc(13);
header.writeUInt32BE(length, 0);
header.writeUInt32BE(length, 4);
header[8] = 8;
header[9] = 6;

for (let y = 0; y < length; y++) {
  for (let x = 0; x < length; x++) {
    const idx = y * (length * 4 + 1) + 1 + x * 4;
    const dx = Math.abs(x - 127.5);
    const dy = Math.abs(y - 127.5);
    if (Math.hypot(Math.max(0, dx - 81), Math.max(0, dy - 81)) > 38) continue;
    const diamond = dx + dy;
    const color = (diamond > 61 && diamond < 73) || diamond < 29
      ? [225, 191, 117] : [34, 35, 31];
    pixels.set([...color, 255], idx);
  }
}
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk('IHDR', header), chunk('IDAT', deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))
]);
const ico = Buffer.alloc(22);
ico.writeUInt16LE(1, 2);
ico.writeUInt16LE(1, 4);
ico.writeUInt16LE(1, 10);
ico.writeUInt16LE(32, 12);
ico.writeUInt32LE(png.length, 14);
ico.writeUInt32LE(22, 18);
mkdirSync('build', { recursive: true });
writeFileSync('build/icon.ico', Buffer.concat([ico, png]));
