// 外部素材的授權清單（assets/LICENSES.csv）：大地圖的 Credits 與素材的檢查共用

/** LICENSES.csv 的一列：欄位名 → 值 */
export type LicenseRow = Record<string, string>;

/** 解析 CSV：第一列是欄位名；雙引號包起來的欄位可以有逗號與換行，兩個雙引號代表一個雙引號；空白列略過 */
export function parseCsv(text: string): LicenseRow[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const endRow = () => {
    row.push(field);
    if (row.some((f) => f !== '')) rows.push(row);
    row = [];
    field = '';
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') field += text[i++];
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n') endRow();
    else if (c !== '\r') field += c;
  }
  endRow();
  const [head = [], ...body] = rows;
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}

/** Credits 的一行：素材（assets/ 底下的路徑）、作者、授權，有標示文字就接在後面 */
export const creditLine = (r: LicenseRow) =>
  [r.file.replace(/^assets\//, ''), r.author, r.license, r.attribution_text].filter(Boolean).join('　');

/** 作者自己做的素材：保留所有權利，不是第三方素材 */
export const OWN = { author: 'MaxC8763', license: 'All rights reserved' };

/** Credits 的每一行：只列第三方素材，作者自己做的不列。同一位作者的同一個素材包合成一行，只寫第一個檔案和總共幾個 */
export function creditLines(rows: LicenseRow[]): string[] {
  const packs = new Map<string, LicenseRow[]>();
  for (const r of rows) {
    if (r.license === OWN.license) continue;
    const key = [r.source_url, r.author, r.license, r.attribution_text].join('\n');
    packs.set(key, [...(packs.get(key) ?? []), r]);
  }
  return [...packs.values()].map((pack) => creditLine(pack.length > 1 ? { ...pack[0], file: `${pack[0].file} 等 ${pack.length} 個` } : pack[0]));
}
