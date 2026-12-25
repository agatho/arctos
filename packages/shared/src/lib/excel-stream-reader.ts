// [OP-352] Make an .xlsx safe for exceljs' streaming WorkbookReader.
//
// exceljs 4.4.0 reads the archive front to back. A worksheet it meets
// before the shared strings and the workbook relationships is written to a
// temporary file and parsed after the loop. On that path the reader loses
// the entries that follow the worksheet: measured on 2026-10-20 with a
// workbook written by exceljs itself (order: rels, sheet1, sharedStrings,
// ..., workbook.xml), the reader never saw sharedStrings or workbook.xml.
// It then either throws `Cannot read properties of undefined (reading
// 'sheets')` — `this.model` is only assigned from xl/workbook.xml — or,
// with the model present, yields every text cell as an unresolved
// `{ sharedString: n }`, so the import reports all required columns as
// missing. Spreadsheet applications commonly store sharedStrings after the
// worksheets, so ordinary uploads take this path too.
//
// Two measures, both applied by every streaming import:
//
//   * moveWorksheetsLast() rewrites the archive so that every part outside
//     xl/worksheets/ comes first. The reader then has shared strings,
//     relationships and the workbook model before the first worksheet and
//     parses it on the spot, without the temporary-file path. Entries are
//     copied byte for byte — nothing is decompressed, so the zip-bomb
//     pre-flight in zip-safety.ts still describes what is read.
//   * guardWorkbookReaderModel() covers an archive without xl/workbook.xml,
//     which would otherwise crash the reader instead of yielding no sheet.
//
// Remove both once exceljs reads archives in any order. The regression
// tests are in packages/shared/tests/excel-stream-reader.test.ts.

const LOCAL_FILE_HEADER = 0x04034b50;
const CENTRAL_FILE_HEADER = 0x02014b50;
const EOCD = 0x06054b50;
const ZIP64_EOCD_LOCATOR = 0x07064b50;
const EOCD_MIN = 22;
const CENTRAL_MIN = 46;

interface CentralEntry {
  name: string;
  /** Byte range of this entry's record in the central directory. */
  cdStart: number;
  cdEnd: number;
  localOffset: number;
  /** End of the local record (header, data, descriptor) in the archive. */
  localEnd: number;
}

function isWorksheetPart(name: string): boolean {
  return name.startsWith("xl/worksheets/");
}

function findEocd(view: DataView): number {
  const min = Math.max(0, view.byteLength - EOCD_MIN - 0xffff);
  for (let i = view.byteLength - EOCD_MIN; i >= min; i--) {
    if (view.getUint32(i, true) === EOCD) return i;
  }
  return -1;
}

/**
 * Return the archive with every entry outside `xl/worksheets/` moved in
 * front of the worksheets, keeping the relative order within each group.
 * Entries are copied unchanged; only the central directory offsets are
 * rewritten. Returns the input itself when it is already in that order or
 * when its layout is not one this function rewrites safely (zip64, split
 * archives, leading data, inconsistent offsets) — exceljs then reads it as
 * before.
 */
export function moveWorksheetsLast(bytes: Uint8Array): Uint8Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocd = findEocd(view);
  if (eocd < 0) return bytes;
  if (eocd >= 20 && view.getUint32(eocd - 20, true) === ZIP64_EOCD_LOCATOR) {
    return bytes;
  }

  const diskNo = view.getUint16(eocd + 4, true);
  const cdDisk = view.getUint16(eocd + 6, true);
  const entriesOnDisk = view.getUint16(eocd + 8, true);
  const entryCount = view.getUint16(eocd + 10, true);
  const cdSize = view.getUint32(eocd + 12, true);
  const cdOffset = view.getUint32(eocd + 16, true);
  if (
    diskNo !== 0 ||
    cdDisk !== 0 ||
    entriesOnDisk !== entryCount ||
    entryCount === 0xffff ||
    cdOffset === 0xffffffff ||
    cdOffset + cdSize !== eocd
  ) {
    return bytes;
  }

  const decoder = new TextDecoder();
  const entries: CentralEntry[] = [];
  let pos = cdOffset;
  for (let i = 0; i < entryCount; i++) {
    if (
      pos + CENTRAL_MIN > eocd ||
      view.getUint32(pos, true) !== CENTRAL_FILE_HEADER
    ) {
      return bytes;
    }
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    const localOffset = view.getUint32(pos + 42, true);
    const cdEnd = pos + CENTRAL_MIN + nameLen + extraLen + commentLen;
    if (cdEnd > eocd || localOffset === 0xffffffff) return bytes;
    entries.push({
      name: decoder.decode(
        bytes.subarray(pos + CENTRAL_MIN, pos + CENTRAL_MIN + nameLen),
      ),
      cdStart: pos,
      cdEnd,
      localOffset,
      localEnd: 0,
    });
    pos = cdEnd;
  }
  if (pos !== eocd) return bytes;

  // Each local record runs to the start of the next one, the last to the
  // central directory. That includes a data descriptor without having to
  // parse it.
  const byOffset = [...entries].sort((a, b) => a.localOffset - b.localOffset);
  if (byOffset[0]?.localOffset !== 0) return bytes;
  for (const [i, entry] of byOffset.entries()) {
    const end = byOffset[i + 1]?.localOffset ?? cdOffset;
    if (
      end <= entry.localOffset ||
      view.getUint32(entry.localOffset, true) !== LOCAL_FILE_HEADER
    ) {
      return bytes;
    }
    entry.localEnd = end;
  }

  const ordered = [
    ...byOffset.filter((e) => !isWorksheetPart(e.name)),
    ...byOffset.filter((e) => isWorksheetPart(e.name)),
  ];
  if (ordered.every((e, i) => e === byOffset[i])) return bytes;

  const out = new Uint8Array(bytes.byteLength);
  const outView = new DataView(out.buffer);
  const newOffsets = new Map<CentralEntry, number>();
  let w = 0;
  for (const entry of ordered) {
    newOffsets.set(entry, w);
    out.set(bytes.subarray(entry.localOffset, entry.localEnd), w);
    w += entry.localEnd - entry.localOffset;
  }
  if (w !== cdOffset) return bytes;

  // Central directory in the new order, so that it lists the entries as
  // they are stored.
  for (const entry of ordered) {
    out.set(bytes.subarray(entry.cdStart, entry.cdEnd), w);
    outView.setUint32(w + 42, newOffsets.get(entry)!, true);
    w += entry.cdEnd - entry.cdStart;
  }
  // EOCD and comment unchanged: same directory size, same offset.
  out.set(bytes.subarray(eocd), w);
  return out;
}

/**
 * Prepare an exceljs `stream.xlsx.WorkbookReader` for an archive without
 * xl/workbook.xml, which would otherwise make it throw instead of yielding
 * the sheet. Call it right after construction, before iterating. Returns
 * the reader for chaining.
 */
export function guardWorkbookReaderModel<T extends object>(reader: T): T {
  const internal = reader as { model?: unknown };
  if (internal.model === undefined) {
    internal.model = { sheets: [] };
  }
  return reader;
}
