/**
 * Small sample files for tests: just enough bytes for each type's content signature.
 * Office files are real (uncompressed) ZIP archives with a central directory.
 */

/** A ZIP archive (stored entries) containing empty files with the given names. */
export function zipWithEntries(names: string[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const name of names) {
    const nameBytes = Buffer.from(name, 'utf8');
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(nameBytes.length, 26);
    locals.push(local, nameBytes);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBytes);
    offset += local.length + nameBytes.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(names.length, 8);
  eocd.writeUInt16LE(names.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, eocd]);
}

const padded = (head: Buffer, size = 256) => Buffer.concat([head, Buffer.alloc(size)]);

export const sampleFiles = {
  pdf: () => Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n%%EOF\n'),
  png: () => padded(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  jpeg: () => padded(Buffer.from([0xff, 0xd8, 0xff, 0xe0])),
  gif: () => padded(Buffer.from('GIF89a')),
  webp: () => padded(Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP')])),
  mp4: () => padded(Buffer.concat([Buffer.from([0, 0, 0, 0x20]), Buffer.from('ftypisom')])),
  quicktime: () => padded(Buffer.concat([Buffer.from([0, 0, 0, 0x20]), Buffer.from('ftypqt  ')])),
  webm: () =>
    padded(
      Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x82]), Buffer.from('webm')]),
    ),
  docx: () => zipWithEntries(['[Content_Types].xml', '_rels/.rels', 'word/document.xml']),
  pptx: () => zipWithEntries(['[Content_Types].xml', 'ppt/presentation.xml']),
  xlsx: () => zipWithEntries(['[Content_Types].xml', 'xl/workbook.xml']),
  docm: () => zipWithEntries(['[Content_Types].xml', 'word/document.xml', 'word/vbaProject.bin']),
  plainZip: () => zipWithEntries(['notes.txt']),
  /** A Windows program ("MZ" header), e.g. renamed to .pdf by an attacker. */
  exe: () => padded(Buffer.from('MZ\x90\x00')),
  html: () => Buffer.from('<!doctype html><script>alert(1)</script>'),
  svg: () => Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
};
