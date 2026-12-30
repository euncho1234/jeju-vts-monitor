import type {
  CargoMonthlyStat,
  CoastalCargoRecord,
  ControlEventRecord,
  HarborMonthlyStat,
  VesselVoyageRecord,
} from '../types/maritime';
import { classifyCargoVessel, normalizePortName } from '../data/jejuPorts';

export interface KmaWarningItem {
  stnId: string;
  title: string;
  tmFc: string;
  tmSeq: string;
}

function getTagText(parent: Element, tagName: string): string {
  return parent.getElementsByTagName(tagName)[0]?.textContent?.trim() || '';
}

export function calcStayHours(arrivalIso: string, departureIso: string): number | null {
  if (!arrivalIso || !departureIso) return null;
  const a = new Date(arrivalIso).getTime();
  const d = new Date(departureIso).getTime();
  if (Number.isNaN(a) || Number.isNaN(d) || d <= a) return null;
  const hours = (d - a) / (1000 * 60 * 60);
  if (hours > 24 * 60) return null; // ignore > 60-day corrupted timestamps
  return Math.round(hours * 10) / 10;
}

export function parseCntlVsslXml(xmlText: string): {
  totalCount: number;
  items: VesselVoyageRecord[];
} {
  const doc = new DOMParser().parseFromString(xmlText, 'text/xml');
  const resultCode = doc.getElementsByTagName('resultCode')[0]?.textContent?.trim();
  if (resultCode && resultCode !== '00') {
    const msg = doc.getElementsByTagName('resultMsg')[0]?.textContent?.trim() || 'API 오류';
    throw new Error(`Port-MIS 관제정보 오류 (${resultCode}): ${msg}`);
  }

  const totalCount = Number(doc.getElementsByTagName('totalCount')[0]?.textContent || '0');
  const itemNodes = Array.from(doc.getElementsByTagName('item'));

  const items: VesselVoyageRecord[] = itemNodes.map((node, idx) => {
    const prtAgCd = getTagText(node, 'prtAgCd');
    const prtAgNm = normalizePortName(getTagText(node, 'prtAgNm'));
    const etryptYear = getTagText(node, 'etryptYear');
    const etryptCo = getTagText(node, 'etryptCo');
    const clsgn = getTagText(node, 'clsgn');
    const vsslKndCd = getTagText(node, 'vsslKndCd');
    const vsslKndNm = getTagText(node, 'vsslKndNm') || '미기재';
    const vsslNm = getTagText(node, 'vsslNm') || clsgn || '미상선박';
    const vsslGrtg = Number(getTagText(node, 'vsslGrtg') || '0');
    const vsslNltyNm = getTagText(node, 'vsslNltyNm') || '미기재';
    const aprtfEtryptDt = getTagText(node, 'aprtfEtryptDt');
    const tkoffDt = getTagText(node, 'tkoffDt');
    const harborEntrpsNm = getTagText(node, 'harborEntrpsNm') || '미기재';

    const detailNodes = Array.from(node.getElementsByTagName('detail'));
    const controlEvents: ControlEventRecord[] = detailNodes.map((d) => ({
      cntrlNm: getTagText(d, 'cntrlNm'),
      cntrlOpertDt: getTagText(d, 'cntrlOpertDt'),
      fcltyCd: getTagText(d, 'fcltyCd'),
      fcltyNm: getTagText(d, 'fcltyNm'),
    }));

    const firstBerth = controlEvents.find((e) => e.fcltyNm)?.fcltyNm || '';

    return {
      id: `${prtAgCd}-${etryptYear}-${etryptCo}-${clsgn}-${idx}`,
      prtAgCd,
      prtAgNm,
      etryptYear,
      etryptCo,
      clsgn,
      vsslKndCd,
      vsslKndNm,
      vsslNm,
      vsslGrtg: Number.isFinite(vsslGrtg) ? vsslGrtg : 0,
      vsslNltyNm,
      aprtfEtryptDt,
      tkoffDt,
      harborEntrpsNm,
      berth: firstBerth,
      cargoVolume: 0,
      primaryCargoItem: '',
      counterPort: '',
      stayHours: calcStayHours(aprtfEtryptDt, tkoffDt),
      isCargoVessel: classifyCargoVessel(vsslKndNm),
      controlEvents,
      cargoRecords: [],
      source: 'portmis-api',
    };
  });

  return { totalCount, items };
}

export function parseCoastalCargoXml(xmlText: string): CoastalCargoRecord[] {
  const doc = new DOMParser().parseFromString(xmlText, 'text/xml');
  const resultCode = doc.getElementsByTagName('resultCode')[0]?.textContent?.trim();
  if (resultCode && resultCode !== '00') return [];

  return Array.from(doc.getElementsByTagName('item')).map((node) => {
    const cychgTon = Number(getTagText(node, 'cychgTon') || getTagText(node, 'wtTon') || '0');
    const wtTon = Number(getTagText(node, 'wtTon') || '0');
    return {
      tkinTkoutNm: getTagText(node, 'tkinTkoutNm'),
      frghtPrdlstNm: getTagText(node, 'frghtClNm') || getTagText(node, 'frghtPrdlstKorNm'),
      frghtDetailNm: getTagText(node, 'frghtPrdlstKorNm'),
      lduldPrtNm: getTagText(node, 'lduldPrtNm'),
      laidupFcltyNm: getTagText(node, 'laidupFcltyNm'),
      cychgTon: Number.isFinite(cychgTon) ? cychgTon : 0,
      wtTon: Number.isFinite(wtTon) ? wtTon : 0,
      packngKndNm: getTagText(node, 'packngKndNm'),
    };
  });
}

export function parseHarborMonthlyXml(xmlText: string): HarborMonthlyStat[] {
  const doc = new DOMParser().parseFromString(xmlText, 'text/xml');
  const resultCode = doc.getElementsByTagName('resultCode')[0]?.textContent?.trim();
  if (resultCode && resultCode !== '00') {
    const msg = doc.getElementsByTagName('resultMsg')[0]?.textContent?.trim() || 'API 오류';
    throw new Error(`항만별 선박입출항실적 오류 (${resultCode}): ${msg}`);
  }

  const out: HarborMonthlyStat[] = [];
  for (const node of Array.from(doc.getElementsByTagName('item'))) {
    const prtAgNm = normalizePortName(getTagText(node, 'prtAgNm'));
    if (prtAgNm !== '제주' && prtAgNm !== '서귀포') continue;

    const stat: HarborMonthlyStat = {
      useYm: getTagText(node, 'useYm'),
      prtAgNm,
      domesticCount: 0,
      domesticGt: 0,
      foreignCount: 0,
      foreignGt: 0,
      coastalCount: 0,
      coastalGt: 0,
      arrivalCount: 0,
      departureCount: 0,
      arrivalGt: 0,
      departureGt: 0,
    };

    for (const d of Array.from(node.getElementsByTagName('detail'))) {
      const nm = getTagText(d, 'nm');
      const ec = Number(getTagText(d, 'etrVsslCo') || '0');
      const eg = Number(getTagText(d, 'etrGrtg') || '0');
      const sc = Number(getTagText(d, 'satVsslCo') || '0');
      const sg = Number(getTagText(d, 'satGrtg') || '0');

      stat.arrivalCount += ec;
      stat.departureCount += sc;
      stat.arrivalGt += eg;
      stat.departureGt += sg;

      if (nm === '국적선') {
        stat.domesticCount += ec + sc;
        stat.domesticGt += eg + sg;
      } else if (nm === '외국선') {
        stat.foreignCount += ec + sc;
        stat.foreignGt += eg + sg;
      } else if (nm === '연안선') {
        stat.coastalCount += ec + sc;
        stat.coastalGt += eg + sg;
      }
    }
    out.push(stat);
  }
  return out;
}

export function parseCargoItemMonthlyXml(
  xmlText: string,
  prtAgCd: string,
  prtAgNm: string,
): CargoMonthlyStat[] {
  const doc = new DOMParser().parseFromString(xmlText, 'text/xml');
  const resultCode = doc.getElementsByTagName('resultCode')[0]?.textContent?.trim();
  if (resultCode && resultCode !== '00') {
    const msg = doc.getElementsByTagName('resultMsg')[0]?.textContent?.trim() || 'API 오류';
    throw new Error(`품목별 화물처리실적 오류 (${resultCode}): ${msg}`);
  }

  return Array.from(doc.getElementsByTagName('item')).map((node) => ({
    useYm: getTagText(node, 'useYm'),
    prtAgCd,
    prtAgNm,
    frghtPrdlstCd: getTagText(node, 'frghtPrdlstCd'),
    frghtPrdlstNm: getTagText(node, 'frghtPrdlstNm'),
    total: Number(getTagText(node, 'total') || '0'),
    etrypt: Number(getTagText(node, 'etrypt') || '0'),
    tkoff: Number(getTagText(node, 'tkoff') || '0'),
  }));
}

export async function checkLocalProxyHealth(proxyBase: string): Promise<{
  ok: boolean;
  hasEnvKey?: boolean;
}> {
  try {
    const res = await fetch(`${proxyBase.replace(/\/$/, '')}/api/health`);
    if (!res.ok) return { ok: false };
    return (await res.json()) as { ok: boolean; hasEnvKey?: boolean };
  } catch {
    return { ok: false };
  }
}

export async function fetchLivePortMisVoyages(params: {
  proxyBase: string;
  serviceKey: string;
  prtAgCd: string;
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD
  includeCoastalCargo: boolean;
  onProgress?: (msg: string) => void;
}): Promise<VesselVoyageRecord[]> {
  const base = params.proxyBase.replace(/\/$/, '');
  const sde = params.startDate.replaceAll('-', '');
  const ede = params.endDate.replaceAll('-', '');

  const allItems: VesselVoyageRecord[] = [];
  let pageNo = 1;
  while (true) {
    params.onProgress?.(`Port-MIS 관제정보 조회 중 (${params.prtAgCd}, ${pageNo}페이지)...`);
    const qs = new URLSearchParams({
      serviceKey: params.serviceKey,
      pageNo: String(pageNo),
      numOfRows: '100',
      prtAgCd: params.prtAgCd,
      sde,
      ede,
    });
    const res = await fetch(`${base}/api/portmis/cntl?${qs.toString()}`);
    if (!res.ok) {
      throw new Error(`로컬 프록시 또는 API 응답 오류 (HTTP ${res.status})`);
    }
    const xmlText = await res.text();
    const { totalCount, items } = parseCntlVsslXml(xmlText);
    allItems.push(...items);
    if (allItems.length >= totalCount || items.length === 0 || pageNo >= 10) break;
    pageNo++;
  }

  if (params.includeCoastalCargo && allItems.length > 0) {
    const maxEnrich = Math.min(allItems.length, 60);
    for (let i = 0; i < maxEnrich; i++) {
      const v = allItems[i];
      if (!v.clsgn || !v.etryptYear || !v.etryptCo) continue;
      if (i % 10 === 0) {
        params.onProgress?.(`내항화물 반출입 물동량 연계 중 (${i + 1}/${maxEnrich})...`);
      }
      try {
        const qs = new URLSearchParams({
          serviceKey: params.serviceKey,
          pageNo: '1',
          numOfRows: '30',
          prtAgCd: v.prtAgCd,
          etryptYear: v.etryptYear,
          etryptCo: v.etryptCo,
          clsgn: v.clsgn,
        });
        const res = await fetch(`${base}/api/portmis/coastal?${qs.toString()}`);
        if (res.ok) {
          const recs = parseCoastalCargoXml(await res.text());
          if (recs.length > 0) {
            v.cargoRecords = recs;
            v.cargoVolume = Math.round(recs.reduce((s, r) => s + r.cychgTon, 0) * 100) / 100;
            const top = recs.reduce((a, b) => (b.cychgTon > a.cychgTon ? b : a), recs[0]);
            v.primaryCargoItem = top.frghtPrdlstNm || top.frghtDetailNm;
            v.counterPort = top.lduldPrtNm;
            if (!v.berth && top.laidupFcltyNm) v.berth = top.laidupFcltyNm;
          }
        }
      } catch {
        // Ignore individual voyage enrichment failures
      }
    }
  }

  return allItems;
}

export async function fetchKmaJejuWarnings(params: {
  proxyBase: string;
  serviceKey: string;
}): Promise<KmaWarningItem[]> {
  const base = params.proxyBase.replace(/\/$/, '');
  const qs = new URLSearchParams({
    serviceKey: params.serviceKey,
    pageNo: '1',
    numOfRows: '10',
    dataType: 'JSON',
    stnId: '184', // 제주지방기상청
  });
  const res = await fetch(`${base}/api/kma/warning?${qs.toString()}`);
  if (!res.ok) throw new Error(`기상청 특보 API 오류 (HTTP ${res.status})`);
  const data = (await res.json()) as {
    response?: {
      header?: { resultCode?: string; resultMsg?: string };
      body?: { items?: { item?: KmaWarningItem[] | KmaWarningItem } };
    };
  };
  const code = data.response?.header?.resultCode;
  if (code === '03') return []; // NO_DATA (특보 없음)
  if (code && code !== '00') {
    throw new Error(`기상청 특보 오류 (${code}): ${data.response?.header?.resultMsg || ''}`);
  }
  const raw = data.response?.body?.items?.item;
  if (!raw) return [];
  return Array.isArray(raw) ? raw : [raw];
}
