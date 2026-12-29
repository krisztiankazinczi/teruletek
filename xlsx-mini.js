// Minimális .xlsx-író (tömörítés nélküli zip). makeXlsx([{name, widths, rows}]) -> Blob
// Cella: szöveg, szám vagy {d:'ÉÉÉÉ-HH-NN'} dátum. Az első sor fejléc.
const makeXlsx = (() => {
  const enc = new TextEncoder();
  const tab = Array.from({length: 256}, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const crc = u => { let c = ~0; for (const b of u) c = tab[(c ^ b) & 255] ^ (c >>> 8); return ~c >>> 0; };
  const x = s => String(s).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
  const col = i => String.fromCharCode(65 + i);
  function zip(files) {
    const parts = [], cen = []; let off = 0;
    for (const [name, text] of files) {
      const n = enc.encode(name), d = enc.encode(text), c = crc(d);
      const h = new DataView(new ArrayBuffer(30)), e = new DataView(new ArrayBuffer(46));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x800, true); h.setUint16(12, 33, true);
      h.setUint32(14, c, true); h.setUint32(18, d.length, true); h.setUint32(22, d.length, true); h.setUint16(26, n.length, true);
      e.setUint32(0, 0x02014b50, true); e.setUint16(4, 20, true); e.setUint16(6, 20, true); e.setUint16(8, 0x800, true); e.setUint16(14, 33, true);
      e.setUint32(16, c, true); e.setUint32(20, d.length, true); e.setUint32(24, d.length, true); e.setUint16(28, n.length, true); e.setUint32(42, off, true);
      parts.push(h.buffer, n, d); cen.push(e.buffer, n); off += 30 + n.length + d.length;
    }
    const size = cen.reduce((s, p) => s + p.byteLength, 0), z = new DataView(new ArrayBuffer(22));
    z.setUint32(0, 0x06054b50, true); z.setUint16(8, files.length, true); z.setUint16(10, files.length, true); z.setUint32(12, size, true); z.setUint32(16, off, true);
    return new Blob([...parts, ...cen, z.buffer], {type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
  }
  return sheets => {
    const H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', M = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', P = 'http://schemas.openxmlformats.org/package/2006/';
    const cell = (v, r, c) => {
      const ref = col(c) + (r + 1);
      if (v === '' || v == null) return '';
      if (v.d) { const [y, m, d] = v.d.split('-').map(Number); return `<c r="${ref}" s="1"><v>${Date.UTC(y, m - 1, d) / 864e5 + 25569}</v></c>`; }
      if (typeof v === 'number') return `<c r="${ref}"><v>${v}</v></c>`;
      return `<c r="${ref}" t="inlineStr"${r ? '' : ' s="2"'}><is><t xml:space="preserve">${x(v)}</t></is></c>`;
    };
    return zip([
      ['[Content_Types].xml', `${H}<Types xmlns="${P}content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`],
      ['_rels/.rels', `${H}<Relationships xmlns="${P}relationships"><Relationship Id="r1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
      ['xl/workbook.xml', `${H}<workbook xmlns="${M}" xmlns:r="${R}"><sheets>${sheets.map((s, i) => `<sheet name="${x(s.name)}" sheetId="${i + 1}" r:id="r${i + 1}"/>`).join('')}</sheets></workbook>`],
      ['xl/_rels/workbook.xml.rels', `${H}<Relationships xmlns="${P}relationships">${sheets.map((_, i) => `<Relationship Id="r${i + 1}" Type="${R}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rs" Type="${R}/styles" Target="styles.xml"/></Relationships>`],
      ['xl/styles.xml', `${H}<styleSheet xmlns="${M}"><numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy\\.mm\\.dd"/></numFmts><fonts count="2"><font><sz val="10"/><name val="Arial"/></font><font><b/><sz val="10"/><name val="Arial"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf xfId="0"/><xf numFmtId="164" xfId="0" applyNumberFormat="1"/><xf fontId="1" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`],
      ...sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, `${H}<worksheet xmlns="${M}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${s.widths.map((w, c) => `<col min="${c + 1}" max="${c + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${s.rows.map((r, y) => `<row r="${y + 1}">${r.map((v, c) => cell(v, y, c)).join('')}</row>`).join('')}</sheetData><autoFilter ref="A1:${col(s.widths.length - 1)}${s.rows.length}"/></worksheet>`])
    ]);
  };
})();
