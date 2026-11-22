import sharp from 'sharp'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { crc32 } from 'node:zlib'

/**
 * Write a real RAR - one tiny PNG per entry in `filenames` - under whatever name it is given.
 *
 * Nothing on npm writes RAR, so this lays out RAR 4's stored (uncompressed) form by hand:
 * the marker block, an archive header, a header and the bytes for each file, and an end
 * block. Each header carries the low 16 bits of a CRC32 of itself, and each file a CRC32
 * of its bytes, which is what node-unrar-js checks before it will read one.
 */
export async function makeRar(dir: string, filenames: string[], outName = 'test.cbr'): Promise<string> {
  const block = (type: number, flags: number, body: Buffer) => {
    const head = Buffer.alloc(5)
    head.writeUInt8(type, 0)
    head.writeUInt16LE(flags, 1)
    head.writeUInt16LE(7 + body.length, 3)
    const crc = Buffer.alloc(2)
    crc.writeUInt16LE(crc32(Buffer.concat([head, body])) & 0xffff, 0)
    return Buffer.concat([crc, head, body])
  }

  const parts: Buffer[] = [Buffer.from('Rar!\x1a\x07\x00', 'latin1'), block(0x73, 0, Buffer.alloc(6))]
  let i = 0
  for (const name of filenames) {
    const data = await sharp({
      create: { width: 4, height: 4, channels: 3, background: { r: (i * 40) % 255, g: 0, b: 0 } },
    }).png().toBuffer()
    const nameBytes = Buffer.from(name, 'latin1')
    const fields = Buffer.alloc(25)
    fields.writeUInt32LE(data.length, 0) // packed size
    fields.writeUInt32LE(data.length, 4) // unpacked size
    fields.writeUInt8(2, 8) // host OS: Windows
    fields.writeUInt32LE(crc32(data), 9)
    fields.writeUInt32LE(0x5a210000, 13) // a DOS timestamp in 2025
    fields.writeUInt8(20, 17) // version needed: 2.0
    fields.writeUInt8(0x30, 18) // method: store
    fields.writeUInt16LE(nameBytes.length, 19)
    fields.writeUInt32LE(0x20, 21) // attributes: archive
    parts.push(block(0x74, 0x8000, Buffer.concat([fields, nameBytes])), data)
    i++
  }
  parts.push(block(0x7b, 0x4000, Buffer.alloc(0)))

  const outPath = join(dir, outName)
  writeFileSync(outPath, Buffer.concat(parts))
  return outPath
}
