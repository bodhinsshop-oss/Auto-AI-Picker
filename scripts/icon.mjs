import sharp from 'sharp'
import { mkdir, writeFile, copyFile } from 'node:fs/promises'
import { markBranches, markNodes } from '../src/brand.mjs'
await mkdir('assets', { recursive: true })
const art = `<svg viewBox="0 0 100 100" width="1024" height="1024" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="iris" x1="0" y1="0" x2="1" y2="1">
      <stop stop-color="#373544"/>
      <stop offset="1" stop-color="#12121b"/>
    </linearGradient>
  </defs>
  <rect width="100" height="100" rx="23" fill="url(#iris)"/>
  <g transform="translate(18 18)">
    <g fill="none" stroke="white" stroke-width="4.5" stroke-linecap="round">
      ${markBranches.map((path) => `<path d="${path}"/>`).join('')}
    </g>
    ${markNodes.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="4.5" fill="#c8beff"/>`).join('')}
  </g>
</svg>`
const source = Buffer.from(art)
await sharp(source).png().toFile('assets/icon.png')
const sizes = [16, 24, 32, 48, 64, 128, 256]
const pngs = await Promise.all(sizes.map((n) => sharp(source).resize(n, n).png().toBuffer()))
const header = Buffer.alloc(6 + sizes.length * 16)
header.writeUInt16LE(1, 2)
header.writeUInt16LE(sizes.length, 4)
let offset = header.length
pngs.forEach((png, i) => {
  let p = 6 + 16 * i
  header[p] = header[p + 1] = sizes[i] % 256
  header.writeUInt16LE(1, p + 4)
  header.writeUInt16LE(32, p + 6)
  header.writeUInt32LE(png.length, p + 8)
  header.writeUInt32LE(offset, p + 12)
  offset += png.length
})
await writeFile('assets/icon.ico', Buffer.concat([header, ...pngs]))
if (!process.argv.includes('--icon-only')) {
  for (const font of ['newsreader', 'inter'])
    await copyFile('node_modules/@fontsource-variable/' + font + '/LICENSE', 'assets/NOTICE-' + font + '.txt')
}
