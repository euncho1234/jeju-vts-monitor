# 제주광역VTS 해상교통·위험화물 관제지원 시스템

해양수산부 Port-MIS 공식 공공데이터(제주항 900 · 서귀포항 901), 기상청 기상특보, 한국해양교통안전공단(KOMSA) 연안여객선 운항상태, 국립해양조사원(KHOA) 조석·조류예보, Open-Meteo 제주 5개 해역 실시간 해양기상을 결합한 **교대 당직 10초 판단 도구**입니다.

- **무료 배포 구조**: GitHub + Vercel Hobby (Serverless Functions `api/`) + GitHub Actions 30분 스케줄(`data-live` 브랜치 자동 커밋)
- **공개 열람 원칙**: 별도 로그인·개인 메모 저장 없이 즉시 열람 가능 (체크리스트는 화면 점검 전용)

## 주요 기능
1. **오늘 당직 (10초 판단)**: 당직 핵심 판단 문장, 예외 경고 카드(선석 겹침·동시 진입·여객선 겹침·조류/조석 주의·야간 위험화물선·당일 이상치), 24시간 입출항 타임라인, 기상특보·해제 후 밀집 추정, 자동 동기화·하루 단위 관찰 로그
2. **위험화물 감시 (10초 사고 초기 대응)**: 오늘 위험화물선 목록, 선박·화물·선석·기상·특보·조석/조류 집약 화면, 화면 점검 전용 체크리스트, 보고용 개조식 초안 자동 생성·수정·복사
3. **통계 · 보고**: 혼잡 패턴, 선박 이력, 90일 기상·12개월 실적, 위험화물 누적, **월간·분기 보고 문장 자동 초안**(수정본/자동본 구분 저장·복사·엑셀), **임계값 조정 리포트(관리자 수동 승인)·예측 정확도 기록·1세대 백업(`backup_prev`) 복구**

## 환경 변수 설정 (이름만 기재 · 코드/저장소에 비밀 값 저장 금지)

### 1) Vercel 프로젝트 Environment Variables (비밀 값)
- `DATA_GO_KR_API_KEY`: 공공데이터포털 일반 인증키 (Port-MIS·기상특보·여객선·조석/조류 공용)
- `GITHUB_DATA_TOKEN` *(선택)*: `jeju-vts-monitor` 저장소 `Contents: Read and write` 전용 Fine-Grained PAT (익명 피드백·수정 보고서·관리자 임계값 승인·백업 복구 결과를 `data-live` 브랜치에 서버 공유 저장할 때 사용)
- `ADMIN_ACTION_SECRET` *(선택)*: 임계값 승인 및 `backup_prev` 복구 시 관리자 확인용 암호

### 2) GitHub Actions Secrets (`Settings → Secrets and variables → Actions`)
- `DATA_GO_KR_API_KEY`: 30분 주기 무인 자동 동기화 워크플로(`.github/workflows/sync-vts-data.yml`) 실행용

### 3) 로컬 개발 및 검증
```bash
npm install
npm run typecheck
npm test
npm run build
npm start
```
