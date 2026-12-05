# 클사무관의 국회터미널 (AssemblyData)

22대 국회의 의원·법안·표결·회의·위원회를 국민이 찾는 순서대로 엮은 사이트입니다.
열린국회정보 Open API 276종 가운데 일반 이용자에게 필요한 것을 먼저 골라 화면으로 만들고,
나머지 원자료는 개발자용 화면(`#/data`)에 둡니다. 디자인은 「클사무관의 예산 프리즘」과 같은 언어(머리글·로고·그라데이션 메뉴·드릴다운 경로·트리맵)를 씁니다.

- 사이트: https://lloydknam.github.io/AssemblyData/
- 배포: GitHub Pages (`web/` + `catalog/` + `data/`)
- 실시간 조회: Cloudflare Worker `assembly-terminal` (`worker/`) — 키는 Worker secret에만 있음
- AI 답변: 예산 프리즘의 AI 중계 Worker를 함께 씀 (키는 그쪽 secret에만)

## 화면 구성 (드릴다운)

| 메뉴 | 주소 | 내용 | 주요 API |
|---|---|---|---|
| 오늘 | `#/` | 핵심 숫자, 반원 의석 분포, 다음 본회의, 최근 표결, 새 법안, 계류 많은 위원회 | BILLCNTMAIN, nekcaiymatialqlxr, ncocpgfiaoituanbr, TVBPMBILL11, BILLCNTCMIT |
| 의원 | `#/members` (`/region`, `/mix`) | 목록·정당 필터, 지역별 타일, 구성 분석(두 기준 교차) | 국회의원 인적사항(저장본) |
| 의원 상세 | `#/member/{MONA_CD}` | 프로필, 최근 표결 10건, 대표발의 법안, 같은 위원회 의원 | nzmimeepazxkubdpn, nojepdqqaweusdfbi |
| 법안 | `#/bills?q=&c=` | 이름 검색, 위원회별 필터 | TVBPMBILL11 |
| 법안 상세 | `#/bill/{BILL_ID}` | 진행 단계(발의→소관위→법사위→본회의→이송→공포), 의원별 표결 반원도·정당별 찬반, 제안자, 심사 이력, 관련 회의록 | BILLINFODETAIL, BILLINFOPPSR, BILLJUDGECONF, BILLLWJUDGECONF, VCONFBILLCONFLIST, nojepdqqaweusdfbi |
| 표결 | `#/votes` | 본회의 표결 목록(이견 표시) → 법안 상세 | ncocpgfiaoituanbr |
| 회의 | `#/meetings` (`/d/{날짜}`, `/k/{종류}`, `/v`) | 날짜별 회의록, 종류별(소위·공청회·인사청문·국감 등), 영상 | nzbyfwhwaoanttzje, ncwgseseafwbuheph, VCONF*LIST, WEBCASTVCONF |
| 회의 상세 | `#/conf/{CONF_ID}` | 일시·장소, 안건, 부록, 회의록 PDF | VCONFDETAIL, VCONFBLLLIST, VCONFATTAPPENDIXLIST |
| 위원회 | `#/cmits`, `#/cmit/{이름}` | 처리율, 위원 반원도, 계류 법안 | BILLCNTCMIT, ndiwuqmpambgvnfsj |
| 국회지도 | `#/prism/seat`, `#/prism/bill` | 트리맵 드릴다운: 정당 → 위원회 → 의원 / 위원회별 계류 | 저장본, BILLCNTCMIT |
| AI | `#/ai` | 국회 자료·법제처 법령을 먼저 찾고 그 안에서만 답함 | TVBPMBILL11, /law |
| 분석 | `#/analysis` | API 점검 품질 센터, 법안 처리 결과·처리 기간·위원회·월별 발의 분석 | `catalog/probe.txt`, `bills_lite.json.gz` |
| 심층분석 | `#/insights` | 의원별 본회의 표결 참여·대표발의 지표, 발의주체-위원회-처리결과 흐름, 관심 의제 로컬 추적, 인쇄/PDF 보고서 | `bills_lite.json.gz`, `votes.json.gz`, 의원 인적사항 저장본 |
| 비주얼랩 | `#/visual` | ECharts 기반 월별 발의 추이, 법안 Sankey, 정책 키워드, 정당·의원·위원회 관계망, 활동지표 산점도·레이더, 지역 트리맵, 처리기간 분포 | `bills_lite.json.gz`, `votes.json.gz`, 의원 인적사항 저장본 |
| 인텔리전스 | `#/advanced` | 데이터 피벗 분석, 의원·법안 관계 그래프, 브라우저 SQL(DuckDB-Wasm), 법안 발의·처리 타임라인, 월별 이상징후 탐색, AI 질의, 데이터 스토리, 관심 의제 로컬 모니터 | 공개 집계자료 및 기존 AI Worker |
| 원자료 | `#/data`, `#/api/{코드}` | 276종 목록, 점검 상태 배지, 기본 인자 자동 채움 | 전체 |

## 수집·점검
- `collect.yml` commit 모드: 기준 자료(의원 인적사항)를 `data/`에 저장 (매주 월요일)
- `collect.yml` probe 모드: 276종을 1페이지씩 불러 `catalog/probe.txt`에 OK/FAIL을 기록. 필수 인자는 `catalog/probe_params.json` (값이 `@코드.필드`면 다른 목록 API의 첫 행에서 가져옴)

- `photos.yml`: 의원 사진 — 열린국회정보 사진 주소(ALLNAMEMBER) → 240×300 webp 썸네일(`web/assets/members/`), 매주 화요일. 바뀐 사람만 다시 받음

## 키 관리
- API 키는 코드·커밋된 JSON에 넣지 않습니다. Secrets: `ASSEMBLY_KEY`, `LAW_OC`, `CLOUDFLARE_API_TOKEN`
- Worker는 허용된 API 코드만 중계하고, 캐시(엣지 → KV 6시간)를 먼저 본 뒤 원본 호출만 분당 횟수를 셉니다.

## 데이터 출처
국회사무처 열린국회정보(open.assembly.go.kr, 공공누리 제1유형), 법제처 국가법령정보 공동활용.


## 비주얼랩
- 기존 메뉴와 기능을 유지하고 별도 메뉴로 추가했습니다. ECharts는 화면 진입 시 CDN에서 지연 로딩합니다.
- 법안 흐름·키워드·관계망·의원 활동·지역 분포·처리기간 차트는 저장된 공개자료에서 계산합니다.
- 본회의 표결 300명 히트맵은 추가하지 않았습니다. 처리기간은 발의일과 처리일이 모두 있는 의안만 대상으로 하며, 위원회별 체류기간과 구분합니다.


## 국회 데이터 인텔리전스
- `#/advanced`는 기존 메뉴·기능과 분리된 추가 실험실입니다. 8개 기능은 공개자료를 브라우저에서 분석합니다.
- 피벗 분석은 발의 주체·소관위원회·처리결과·발의 시점 기준의 단순 집계입니다.
- 관계 그래프는 의원의 대표발의자 코드와 일치하는 법안 및 공개된 소속 위원회를 연결합니다. 모든 공동발의자 관계를 뜻하지 않습니다.
- DuckDB-Wasm SQL은 브라우저에서 실행되며 CDN에서 분석 엔진을 불러옵니다.
- 법안 타임라인은 발의일·처리일만 표시합니다. 원자료에 없는 중간 심사 단계 날짜는 생성하지 않습니다.
- 이상징후 레이더는 월별 발의 건수의 평균·표준편차를 이용한 탐색 신호이며 제도적 요인을 보정하지 않습니다.
- AI 연구 보조는 기존 AI Worker를 재사용합니다. 관심 모니터링은 브라우저 로컬 저장이며 서버 푸시·텔레그램 알림은 포함하지 않습니다.
