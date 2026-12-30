export interface JejuSeaZone {
  code: string;
  portName: string;
  label: string;
  seaZoneName: string;
  lat: number;
  lon: number;
  description: string;
}

export type HazmatCategory = '유조선·석유제품선' | 'LPG·가스 운반선' | '케미칼 운반선' | '';

export const JEJU_SEA_ZONES: JejuSeaZone[] = [
  {
    code: '900',
    portName: '제주',
    label: '제주항',
    seaZoneName: '제주북부(제주항)',
    lat: 33.53,
    lon: 126.54,
    description: '제주광역VTS 북부 핵심 무역항 · 내항 화물/위험물 하역 중심',
  },
  {
    code: '901',
    portName: '서귀포',
    label: '서귀포항',
    seaZoneName: '제주남부(서귀포항)',
    lat: 33.23,
    lon: 126.56,
    description: '제주광역VTS 남부 무역항 · 연안 화물/유류부두 기항',
  },
  {
    code: '900-W',
    portName: '한림·애월',
    label: '한림·애월 해역',
    seaZoneName: '제주서부(애월·한림)',
    lat: 33.42,
    lon: 126.25,
    description: '제주 서부 연안 해역',
  },
  {
    code: '900-E',
    portName: '성산포',
    label: '성산포 해역',
    seaZoneName: '제주동부(성산포)',
    lat: 33.47,
    lon: 126.94,
    description: '제주 동부 연안 해역',
  },
  {
    code: '900-N',
    portName: '추자도',
    label: '추자도 해역',
    seaZoneName: '제주북부 통과해역(추자도)',
    lat: 33.96,
    lon: 126.3,
    description: '제주-육지 주요 화물선 통과 해역',
  },
];

export const CARGO_VESSEL_KEYWORDS = [
  '화물',
  '컨테이너',
  '산물',
  '벌크',
  '시멘트',
  '유조',
  '석유',
  'LPG',
  'LNG',
  '운반선',
  '케미칼',
  '가스',
  '모래',
  '자동차',
  '냉동',
  '원목',
  '철강',
  '압항',
  '부선',
  '바지',
  '탱커',
  '로로',
  'RO-RO',
  '잡화',
];

export function classifyCargoVessel(vsslKndNm: string): boolean {
  const normalized = (vsslKndNm || '').toUpperCase();
  if (!normalized) return false;
  if (
    normalized.includes('여객') ||
    normalized.includes('크루즈') ||
    normalized.includes('유람') ||
    normalized.includes('어선') ||
    normalized.includes('관공')
  ) {
    return normalized.includes('화객') || normalized.includes('카페리');
  }
  return CARGO_VESSEL_KEYWORDS.some((kw) => normalized.includes(kw));
}

export function classifyHazmatCategory(vsslKndNm: string): HazmatCategory {
  const u = (vsslKndNm || '').toUpperCase();
  if (!u) return '';
  if (u.includes('LPG') || u.includes('LNG') || u.includes('가스')) {
    return 'LPG·가스 운반선';
  }
  if (u.includes('케미칼') || u.includes('화학')) {
    return '케미칼 운반선';
  }
  if (u.includes('원유') || u.includes('석유') || u.includes('유조') || u.includes('탱커')) {
    return '유조선·석유제품선';
  }
  return '';
}

export function normalizePortName(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '미기재';
  if (trimmed === '제주' || trimmed === '제주항') return '제주';
  if (trimmed === '서귀포' || trimmed === '서귀포항') return '서귀포';
  return trimmed.replace(/항$/, '');
}

export const INCIDENT_SCENARIOS = ['화재·폭발', '좌초·충돌', '기름·유해물질 유출'] as const;
export type IncidentScenario = (typeof INCIDENT_SCENARIOS)[number];

export const HAZMAT_RESPONSE_CHECKLISTS: Record<IncidentScenario, string[]> = {
  '화재·폭발': [
    'VHF CH.12/16 긴급 안전방송 및 주변 통항·정박 선박 안전이격 권고',
    '사고 선박 선종·적재 위험물(인화성 유류·LPG·케미칼) 및 승선원 수 즉시 확인',
    '풍향·풍속 확인 후 하류(풍하) 방향 인접 부두·여객선 대피 여부 검토',
    '제주해경 상황실·소방(119)·항만운영기관 및 예선(소화설비 탑재) 출동 요청',
    '사고 해역 항행경보 발령 및 입출항 통제선 설정',
  ],
  '좌초·충돌': [
    '사고 선박 위치·선체 기울기·파공 및 침수/화물탱크 손상 여부 확인',
    '항로 내 2차 충돌 방지를 위한 주변 통항 선박 감속·우회 관제 지시',
    '조석(간·만조) 시각 및 파고·풍속 확인(이초 작업 및 선체 파손 위험 평가)',
    '해양경찰 경비함정·구조대·방제정 및 예선 현장 급파 협조',
    '정박지 인근 시 인접 투묘선 주묘 감시 강화 및 필요 시 이동 권고',
  ],
  '기름·유해물질 유출': [
    '유출 물질 종류(벙커유·경유·LPG·케미칼) 및 추정 유출량·확산 방향 파악',
    '오일펜스 설치 및 방제정·해양환경공단 방제 인력 긴급 통보',
    '유출 해역 접근 선박 통제(화기·점화원 차단 및 항행 금지 구역 안내)',
    '풍향·조류 기반 연안·어장·항내 확산 경로 모니터링 및 지자체 공유',
    '사고 선박 잔존 연료유·화물탱크 차단 및 추가 유출 방지 조치 확인',
  ],
};
