export interface ControlEventRecord {
  cntrlNm: string;      // 입항, 출항, 접안, 이안, 이동 등
  cntrlOpertDt: string; // ISO datetime
  fcltyCd: string;
  fcltyNm: string;      // 실제 선석명 (예: 제10부두 1선석)
}

export interface CoastalCargoRecord {
  tkinTkoutNm: string;   // 반입, 반출, 수출, 수입
  frghtPrdlstNm: string; // 화물 분류명
  frghtDetailNm: string; // 상세 품목명
  lduldPrtNm: string;    // 상대항명
  laidupFcltyNm: string; // 선석명
  cychgTon: number;      // 운임톤 (R/T)
  wtTon: number;         // 중량톤
  packngKndNm: string;
}

export interface VesselVoyageRecord {
  id: string;
  prtAgCd: string;        // '900' 제주, '901' 서귀포 등
  prtAgNm: string;        // '제주', '서귀포' 등
  etryptYear: string;
  etryptCo: string;
  clsgn: string;          // 호출부호 (Call Sign)
  vsslKndCd: string;
  vsslKndNm: string;      // 선종 (일반화물선, 산물선(벌크선), 시멘트운반선 등)
  vsslNm: string;         // 선명
  vsslGrtg: number;       // 총톤수 (GT)
  vsslNltyNm: string;     // 국적
  aprtfEtryptDt: string;  // 입항일시 (ISO)
  tkoffDt: string;        // 출항일시 (ISO)
  harborEntrpsNm: string; // 선사/대리점
  berth: string;          // 주 선석/부두
  cargoVolume: number;    // 물동량 (운임톤 R/T)
  teu?: number;           // 컨테이너 TEU (파일에 있을 경우 보조 표기)
  primaryCargoItem: string;
  counterPort: string;    // 상대항 (목포, 완도, 삼천포, 부산 등)
  stayHours: number | null;
  isCargoVessel: boolean;
  controlEvents: ControlEventRecord[];
  cargoRecords: CoastalCargoRecord[];
  source: 'portmis-api' | 'file-upload';
}

export interface HarborMonthlyStat {
  useYm: string; // YYYYMM
  prtAgNm: string;
  domesticCount: number;
  domesticGt: number;
  foreignCount: number;
  foreignGt: number;
  coastalCount: number;
  coastalGt: number;
  arrivalCount: number;
  departureCount: number;
  arrivalGt: number;
  departureGt: number;
}

export interface CargoMonthlyStat {
  useYm: string;
  prtAgCd: string;
  prtAgNm: string;
  frghtPrdlstCd: string;
  frghtPrdlstNm: string;
  total: number;   // 총 물동량 (R/T)
  etrypt: number;  // 입항/반입
  tkoff: number;   // 출항/반출
}

export interface MarineWeatherDaily {
  date: string;         // YYYY-MM-DD
  zoneId: string;       // '900' 제주북부, '901' 제주남부 등
  zoneName: string;
  waveHeightMax: number; // 유의파고 최대 (m)
  windSpeedMax: number;  // 최대풍속 (m/s)
  windGustsMax: number;  // 최대돌풍 (m/s)
}

export interface SnapshotMetadata {
  fetchedAt: string;
  voyagePeriod: { start: string; end: string };
  monthlyPeriod: { start: string; end: string };
  sources: string[];
  ports: Array<{ code: string; name: string; label: string }>;
  note: string;
}

export interface VesselProfile {
  clsgn: string;
  vsslNm: string;
  vsslKndNm: string;
  vsslGrtg: number;
  vsslNltyNm: string;
  harborEntrpsNm: string;
  isCargoVessel: boolean;
  callCount: number;
  ports: Array<{ name: string; count: number }>;
  primaryPort: string;
  berths: Array<{ name: string; count: number }>;
  primaryBerth: string;
  counterPorts: Array<{ name: string; count: number }>;
  avgStayHours: number | null;
  totalCargoVolume: number;
  avgCargoVolume: number;
  totalTeu: number;
  cargoItems: Array<{ name: string; volume: number }>;
  primaryCargoItem: string;
  monthlyCalls: Array<{ ym: string; count: number; cargoVolume: number }>;
  lastArrivalDt: string;
  voyages: VesselVoyageRecord[];
}

export interface CongestionMatrix {
  matrix: number[][]; // [7 days Mon..Sun][24 hours]
  cellTopVessels: string[][][]; // top vessel names per [day][hour]
  peakSlots: Array<{ dayIndex: number; dayLabel: string; hour: number; count: number }>;
  hourlyTotals: number[];
  dayTotals: number[];
  berthRanking: Array<{ berth: string; port: string; count: number; sharePct: number }>;
  totalEvents: number;
}

export interface WeatherRushEvent {
  id: string;
  startDate: string;
  endDate: string;
  durationDays: number;
  maxWaveHeight: number;
  maxWindSpeed: number;
  duringAvgCalls: number;
  rushStartDate: string;
  rushEndDate: string;
  rushAvgCalls: number;
  normalAvgCalls: number;
  rushRatioVsNormal: number;
  rushRatioVsDuring: number | null;
  rushCargoVolume: number;
}

export interface AnomalyItem {
  id: string;
  voyageId: string;
  type: 'duplicate' | 'missing-cargo' | 'stay-outlier' | 'volume-outlier';
  severity: 'high' | 'medium';
  vesselName: string;
  callSign: string;
  portName: string;
  timestamp: string;
  message: string;
}

export interface FilterState {
  port: string;          // 'ALL' | '제주' | '서귀포' | ...
  vesselScope: 'cargo' | 'all' | 'non-cargo';
  vesselType: string;    // 'ALL' | specific vsslKndNm
  startDate: string;     // YYYY-MM-DD
  endDate: string;       // YYYY-MM-DD
  search: string;
  waveThreshold: number; // default 2.0 m
  windThreshold: number; // default 14.0 m/s
}
