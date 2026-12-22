/**
 * Converts a binary glTF (.glb) into JSON glTF with its buffer embedded as a data URI.
 * Used only for hosts that refuse .glb files. three.js loads both forms.
 *   node tools/gltf-embed.mjs <in.glb> <out.json>
 */
import { readFileSync, writeFileSync } from 'node:fs';

const [, , input, output] = process.argv;
if (!input || !output) {
  console.error('usage: node tools/gltf-embed.mjs <in.glb> <out.json>');
  process.exit(2);
}
const glb = readFileSync(input);
if (glb.toString('utf8', 0, 4) !== 'glTF') throw new Error(`${input} is not a .glb file`);
let offset = 12;
let json = null;
let bin = null;
while (offset < glb.length) {
  const length = glb.readUInt32LE(offset);
  const type = glb.readUInt32LE(offset + 4);
  const chunk = glb.subarray(offset + 8, offset + 8 + length);
  if (type === 0x4e4f534a) json = JSON.parse(chunk.toString('utf8'));
  else if (type === 0x004e4942) bin = chunk;
  offset += 8 + length;
}
if (!json) throw new Error('no JSON chunk');
if (bin && json.buffers?.[0]) {
  json.buffers[0].uri = `data:application/octet-stream;base64,${bin.toString('base64')}`;
}
writeFileSync(output, JSON.stringify(json));
console.log(`${output}: ${(JSON.stringify(json).length / 1024).toFixed(0)} KB`);
