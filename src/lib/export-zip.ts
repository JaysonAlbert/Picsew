export interface ZipEntry {
  name: string;
  data: Uint8Array;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let crc = i;
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc & 1) !== 0 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
    }
    table[i] = crc >>> 0;
  }
  return table;
})();

export function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc = CRC32_TABLE[(crc ^ data[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Builds an uncompressed (STORE, method 0) ZIP archive with UTF-8 filenames
 * and valid CRC-32 checksums. Ideal for already-compressed PNG and JPG slices.
 */
export function buildZipArchive(entries: ZipEntry[]): Uint8Array<ArrayBuffer> {
  const encoder = new TextEncoder();
  const encodedNames = entries.map((entry) => encoder.encode(entry.name));
  const checksums = entries.map((entry) => crc32(entry.data));

  let localSectionSize = 0;
  let centralSectionSize = 0;

  for (let i = 0; i < entries.length; i++) {
    const nameLen = encodedNames[i]!.length;
    const dataLen = entries[i]!.data.length;
    localSectionSize += 30 + nameLen + dataLen;
    centralSectionSize += 46 + nameLen;
  }

  const endOfCentralDirSize = 22;
  const totalSize = localSectionSize + centralSectionSize + endOfCentralDirSize;
  const output = new Uint8Array(totalSize);
  const view = new DataView(output.buffer);

  const offsets: number[] = [];
  let cursor = 0;

  // Local file headers + file data
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i]!;
    const nameBytes = encodedNames[i]!;
    const crc = checksums[i]!;
    const size = entry.data.length;

    offsets.push(cursor);
    view.setUint32(cursor, 0x04034b50, true); // Local file header signature
    view.setUint16(cursor + 4, 20, true); // Version needed to extract (2.0)
    view.setUint16(cursor + 6, 0x0800, true); // UTF-8 filename flag
    view.setUint16(cursor + 8, 0, true); // Compression method: 0 (STORE)
    view.setUint16(cursor + 10, 0, true); // Mod time
    view.setUint16(cursor + 12, 0, true); // Mod date
    view.setUint32(cursor + 14, crc, true); // CRC-32
    view.setUint32(cursor + 18, size, true); // Compressed size
    view.setUint32(cursor + 22, size, true); // Uncompressed size
    view.setUint16(cursor + 26, nameBytes.length, true); // Filename length
    view.setUint16(cursor + 28, 0, true); // Extra field length
    cursor += 30;

    output.set(nameBytes, cursor);
    cursor += nameBytes.length;

    output.set(entry.data, cursor);
    cursor += size;
  }

  const centralDirectoryOffset = cursor;

  // Central directory file headers
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i]!;
    const nameBytes = encodedNames[i]!;
    const crc = checksums[i]!;
    const size = entry.data.length;

    view.setUint32(cursor, 0x02014b50, true); // Central file header signature
    view.setUint16(cursor + 4, 20, true); // Version made by
    view.setUint16(cursor + 6, 20, true); // Version needed
    view.setUint16(cursor + 8, 0x0800, true); // UTF-8 filename flag
    view.setUint16(cursor + 10, 0, true); // Compression method: 0 (STORE)
    view.setUint16(cursor + 12, 0, true); // Mod time
    view.setUint16(cursor + 14, 0, true); // Mod date
    view.setUint32(cursor + 16, crc, true); // CRC-32
    view.setUint32(cursor + 20, size, true); // Compressed size
    view.setUint32(cursor + 24, size, true); // Uncompressed size
    view.setUint16(cursor + 28, nameBytes.length, true); // Filename length
    view.setUint16(cursor + 30, 0, true); // Extra field length
    view.setUint16(cursor + 32, 0, true); // Comment length
    view.setUint16(cursor + 34, 0, true); // Disk number start
    view.setUint16(cursor + 36, 0, true); // Internal file attributes
    view.setUint32(cursor + 38, 0, true); // External file attributes
    view.setUint32(cursor + 42, offsets[i]!, true); // Relative offset of local header
    cursor += 46;

    output.set(nameBytes, cursor);
    cursor += nameBytes.length;
  }

  // End of central directory record
  view.setUint32(cursor, 0x06054b50, true); // EOCD signature
  view.setUint16(cursor + 4, 0, true); // Number of this disk
  view.setUint16(cursor + 6, 0, true); // Disk where central directory starts
  view.setUint16(cursor + 8, entries.length, true); // Entries on this disk
  view.setUint16(cursor + 10, entries.length, true); // Total entries
  view.setUint32(cursor + 12, centralSectionSize, true); // Size of central directory
  view.setUint32(cursor + 16, centralDirectoryOffset, true); // Offset of central directory
  view.setUint16(cursor + 20, 0, true); // ZIP file comment length

  return output;
}
