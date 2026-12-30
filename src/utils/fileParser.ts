import * as XLSX from 'xlsx';
import type { VesselVoyageRecord } from '../types/maritime';
import { classifyCargoVessel, normalizePortName } from '../data/jejuPorts';
import { calcStayHours } from '../services/portMisApi';

export interface ColumnMapping {
  prtAgNm: string;
  clsgn: string;
  vsslNm: string;
  vsslKndNm: string;
  vsslGrtg: string;
  vsslNltyNm: string;
  harborEntrpsNm: string;
  aprtfEtryptDt: string;
  tkoffDt: string;
  berth: string;
  cargoVolume: string;
  teu: string;
  primaryCargoItem: string;
  counterPort: string;
}

export interface ParsedSheetPreview {
  fileName: string;
  encoding: string;
  headers: string[];
  rows: Record<string, unknown>[];
  suggestedMapping: ColumnMapping;
}

const HEADER_CANDIDATES: Record<keyof ColumnMapping, string[]> = {
  prtAgNm: ['항만명', '청명', '항구', '항만', 'prtagnm', 'port'],
  clsgn: ['호출부호', '콜사인', '선박호출부호', 'clsgn', 'callsign', 'call_sign', 'call letter'],
  vsslNm: ['선명', '선박명', 'vsslnm', 'vessel', 'ship'],
  vsslKndNm: ['선종', '선박종류', '선종명', 'vsslkndnm', 'type'],
  vsslGrtg: ['총톤수', '총톤', 'gt', 'g/t', 'vsslgrtg', 'gross'],
  vsslNltyNm: ['국적', '선적국', '국적명', 'vsslnltynm', 'flag'],
  harborEntrpsNm: ['선사', '대리점', '해운대리점', '업체명', 'harborentrpsnm', 'agency'],
  aprtfEtryptDt: ['입항일시', '입출항일시', '입항일자', '입항시간', '관제일시', 'aprtfetryptdt', 'arrival', '일자', '일시'],
  tkoffDt: ['출항일시', '출항일자', '출항시간', 'tkoffdt', 'departure'],
  berth: ['선석', '부두', '시설명', '계류시설', 'fcltynm', 'berth'],
  cargoVolume: ['물동량', '운임톤', '화물량', '처리량', '화물톤수', 'cychgton', 'wtton', 'tonnage', 'volume', 'rt'],
  teu: ['teu', '컨테이너', '컨테이너수량'],
  primaryCargoItem: ['화물품목', '품목명', '품목', '화물종류', '화물명', 'frghtprdlstnm', 'cargo'],
  counterPort: ['상대항', '차항지', '전항지', '적양하항', 'lduldprtnm'],
};

export function decodeCsvBytes(buffer: ArrayBuffer): { text: string; encoding: string } {
  const bytes = new Uint8Array(buffer);
  // Check UTF-8 BOM
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return { text: new TextDecoder('utf-8').decode(bytes.slice(3)), encoding: 'UTF-8 (BOM)' };
  }
  try {
    const strictUtf8 = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return { text: strictUtf8, encoding: 'UTF-8' };
  } catch {
    try {
      const eucKr = new TextDecoder('euc-kr').decode(bytes);
      return { text: eucKr, encoding: 'EUC-KR (CP949)' };
    } catch {
      return { text: new TextDecoder('utf-8').decode(bytes), encoding: 'UTF-8 (Fallback)' };
    }
  }
}

export function inferColumnMapping(headers: string[]): ColumnMapping {
  const normalizedHeaders = headers.map((h) => ({
    raw: h,
    norm: h.toLowerCase().replace(/[\s_()\-/]/g, ''),
  }));

  const mapping: ColumnMapping = {
    prtAgNm: '',
    clsgn: '',
    vsslNm: '',
    vsslKndNm: '',
    vsslGrtg: '',
    vsslNltyNm: '',
    harborEntrpsNm: '',
    aprtfEtryptDt: '',
    tkoffDt: '',
    berth: '',
    cargoVolume: '',
    teu: '',
    primaryCargoItem: '',
    counterPort: '',
  };

  (Object.keys(HEADER_CANDIDATES) as Array<keyof ColumnMapping>).forEach((field) => {
    const candidates = HEADER_CANDIDATES[field];
    // Exact match first, then substring match
    const exact = normalizedHeaders.find((h) =>
      candidates.some((c) => h.norm === c.replace(/[\s_()\-/]/g, '')),
    );
    if (exact) {
      mapping[field] = exact.raw;
      return;
    }
    const partial = normalizedHeaders.find((h) =>
      candidates.some((c) => h.norm.includes(c.replace(/[\s_()\-/]/g, ''))),
    );
    if (partial) {
      mapping[field] = partial.raw;
    }
  });

  return mapping;
}

export async function parseUploadedFile(file: File): Promise<ParsedSheetPreview> {
  const buffer = await file.arrayBuffer();
  const isCsv = file.name.toLowerCase().endsWith('.csv');

  let workbook: XLSX.WorkBook;
  let encoding = 'XLSX/XLS';

  if (isCsv) {
    const decoded = decodeCsvBytes(buffer);
    encoding = decoded.encoding;
    workbook = XLSX.read(decoded.text, { type: 'string', raw: false });
  } else {
    workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
  }

  const sheetName = workbook.SheetNames[0];
  const sheet = workbook.Sheets[sheetName];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
  const headers = rows.length > 0 ? Object.keys(rows[0]) : [];

  return {
    fileName: file.name,
    encoding,
    headers,
    rows,
    suggestedMapping: inferColumnMapping(headers),
  };
}

function parseNumeric(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  const cleaned = String(val ?? '')
    .replace(/,/g, '')
    .replace(/[^\d.-]/g, '')
    .trim();
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : 0;
}

function normalizeDateTime(val: unknown): string {
  if (!val) return '';
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${val.getFullYear()}-${pad(val.getMonth() + 1)}-${pad(val.getDate())}T${pad(val.getHours())}:${pad(val.getMinutes())}:00+09:00`;
  }
  const s = String(val).trim();
  if (!s) return '';
  // Handle YYYYMMDD or YYYY-MM-DD HH:mm
  if (/^\d{8}$/.test(s)) {
    return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T09:00:00+09:00`;
  }
  const match = s.match(/^(\d{4})[./-](\d{1,2})[./-](\d{1,2})(?:[ T](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/);
  if (match) {
    const [, y, m, d, hh = '09', mm = '00', ss = '00'] = match;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}T${hh.padStart(2, '0')}:${mm.padStart(2, '0')}:${ss.padStart(2, '0')}+09:00`;
  }
  const parsed = new Date(s);
  return Number.isNaN(parsed.getTime()) ? '' : parsed.toISOString();
}

export function mapRowsToVoyages(
  rows: Record<string, unknown>[],
  mapping: ColumnMapping,
): VesselVoyageRecord[] {
  return rows
    .map((row, idx): VesselVoyageRecord | null => {
      const getVal = (field: keyof ColumnMapping) => (mapping[field] ? row[mapping[field]] : '');
      const vsslNm = String(getVal('vsslNm') || '').trim();
      const clsgn = String(getVal('clsgn') || '').trim();
      const arrivalIso = normalizeDateTime(getVal('aprtfEtryptDt'));
      if (!vsslNm && !clsgn) return null;

      const departureIso = normalizeDateTime(getVal('tkoffDt'));
      const prtAgNm = normalizePortName(String(getVal('prtAgNm') || '제주'));
      const vsslKndNm = String(getVal('vsslKndNm') || '일반화물선').trim();
      const cargoVolume = parseNumeric(getVal('cargoVolume'));
      const teuRaw = mapping.teu ? parseNumeric(getVal('teu')) : undefined;
      const berth = String(getVal('berth') || '').trim();
      const primaryCargoItem = String(getVal('primaryCargoItem') || '').trim();
      const counterPort = String(getVal('counterPort') || '').trim();

      return {
        id: `upload-${idx}-${clsgn || vsslNm}`,
        prtAgCd: prtAgNm === '서귀포' ? '901' : '900',
        prtAgNm,
        etryptYear: arrivalIso ? arrivalIso.slice(0, 4) : '',
        etryptCo: String(idx + 1).padStart(3, '0'),
        clsgn: clsgn || `VSL-${idx + 1}`,
        vsslKndCd: '',
        vsslKndNm,
        vsslNm: vsslNm || clsgn,
        vsslGrtg: parseNumeric(getVal('vsslGrtg')),
        vsslNltyNm: String(getVal('vsslNltyNm') || '대한민국').trim(),
        harborEntrpsNm: String(getVal('harborEntrpsNm') || '미기재').trim(),
        aprtfEtryptDt: arrivalIso,
        tkoffDt: departureIso,
        berth,
        cargoVolume,
        teu: teuRaw && teuRaw > 0 ? teuRaw : undefined,
        primaryCargoItem,
        counterPort,
        stayHours: calcStayHours(arrivalIso, departureIso),
        isCargoVessel: classifyCargoVessel(vsslKndNm) || cargoVolume > 0,
        controlEvents: arrivalIso
          ? [{ cntrlNm: '입항', cntrlOpertDt: arrivalIso, fcltyCd: '', fcltyNm: berth }]
          : [],
        cargoRecords:
          cargoVolume > 0
            ? [
                {
                  tkinTkoutNm: '반입/반출',
                  frghtPrdlstNm: primaryCargoItem || '일반화물',
                  frghtDetailNm: primaryCargoItem || '일반화물',
                  lduldPrtNm: counterPort,
                  laidupFcltyNm: berth,
                  cychgTon: cargoVolume,
                  wtTon: cargoVolume,
                  packngKndNm: '',
                },
              ]
            : [],
        source: 'file-upload',
      };
    })
    .filter((v): v is VesselVoyageRecord => v !== null);
}

export function downloadStandardTemplate(): void {
  const sampleRows = [
    {
      항만명: '제주',
      호출부호: 'D6A4402',
      선명: '프론티어',
      선종: '산물선(벌크선)',
      총톤수: 9889,
      국적: '코모로',
      선사: '(주)세주',
      입항일시: '2026-12-01 06:45',
      출항일시: '2026-12-02 17:45',
      선석: '제10부두 1선석',
      화물품목: '시멘트/건축자재',
      물동량: 4500,
      TEU: 0,
      상대항: '부산',
    },
  ];
  const ws = XLSX.utils.json_to_sheet(sampleRows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'PortMIS_표준양식');
  XLSX.writeFile(wb, '제주광역VTS_입출항물동량_표준템플릿.xlsx');
}
