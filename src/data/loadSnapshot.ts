import rawSnapshot from './realJejuSnapshot.json';
import type {
  CargoMonthlyStat,
  HarborMonthlyStat,
  MarineWeatherDaily,
  SnapshotMetadata,
  VesselVoyageRecord,
} from '../types/maritime';
import { classifyCargoVessel, normalizePortName } from './jejuPorts';
import { calcStayHours } from '../services/portMisApi';

interface RawVoyage {
  prtAgCd: string;
  prtAgNm: string;
  etryptYear: string;
  etryptCo: string;
  clsgn: string;
  vsslKndCd: string;
  vsslKndNm: string;
  vsslNm: string;
  vsslGrtg: number;
  vsslNltyNm: string;
  aprtfEtryptDt: string;
  tkoffDt: string;
  harborEntrpsNm: string;
  berth: string;
  cargoVolume: number;
  primaryCargoItem: string;
  counterPort: string;
  controlEvents: VesselVoyageRecord['controlEvents'];
  cargoRecords: VesselVoyageRecord['cargoRecords'];
}

export interface LoadedDataset {
  metadata: SnapshotMetadata;
  voyages: VesselVoyageRecord[];
  harborMonthly: HarborMonthlyStat[];
  cargoMonthly: CargoMonthlyStat[];
  weatherDaily: MarineWeatherDaily[];
}

export function loadRealJejuSnapshot(): LoadedDataset {
  const raw = rawSnapshot as unknown as {
    metadata: SnapshotMetadata;
    voyages: RawVoyage[];
    harborMonthly: HarborMonthlyStat[];
    cargoMonthly: CargoMonthlyStat[];
    weatherDaily: MarineWeatherDaily[];
  };

  const voyages: VesselVoyageRecord[] = raw.voyages.map((v, idx) => ({
    id: `${v.prtAgCd}-${v.etryptYear}-${v.etryptCo}-${v.clsgn}-${idx}`,
    prtAgCd: v.prtAgCd,
    prtAgNm: normalizePortName(v.prtAgNm),
    etryptYear: v.etryptYear,
    etryptCo: v.etryptCo,
    clsgn: v.clsgn,
    vsslKndCd: v.vsslKndCd,
    vsslKndNm: v.vsslKndNm || '미기재',
    vsslNm: v.vsslNm || v.clsgn || '미상선박',
    vsslGrtg: Number(v.vsslGrtg) || 0,
    vsslNltyNm: v.vsslNltyNm || '미기재',
    aprtfEtryptDt: v.aprtfEtryptDt,
    tkoffDt: v.tkoffDt,
    harborEntrpsNm: v.harborEntrpsNm || '미기재',
    berth: v.berth || '',
    cargoVolume: Number(v.cargoVolume) || 0,
    primaryCargoItem: v.primaryCargoItem || '',
    counterPort: v.counterPort || '',
    stayHours: calcStayHours(v.aprtfEtryptDt, v.tkoffDt),
    isCargoVessel: classifyCargoVessel(v.vsslKndNm) || (Number(v.cargoVolume) || 0) > 0,
    controlEvents: v.controlEvents || [],
    cargoRecords: v.cargoRecords || [],
    source: 'portmis-api',
  }));

  return {
    metadata: raw.metadata,
    voyages,
    harborMonthly: raw.harborMonthly || [],
    cargoMonthly: raw.cargoMonthly || [],
    weatherDaily: raw.weatherDaily || [],
  };
}
