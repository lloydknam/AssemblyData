# 클사무관의 국회터미널 (AssemblyData)

국회가 열린국회정보 Open API로 공개하는 데이터 전체를 21개 메뉴로 묶어 열람하는 입법부 데이터 사이트입니다.
모바일 화면을 기본으로 하며, PC에서는 '넓게 보기'로 바꿀 수 있습니다.

- 배포: GitHub Pages (`web/`)
- 수집: GitHub Actions가 `collector/`를 주기적으로 실행해 `data/`에 JSON을 커밋
- 실시간 조회·AI 검색: Cloudflare Worker (`worker/`), 키는 Worker secret에만 둠

## 키 관리
- API 키는 이 레포 코드·커밋된 JSON에 절대 넣지 않습니다.
- 필요한 Secrets: `ASSEMBLY_KEY`(국회 Open API), `LAW_OC`(법제처), `CLOUDFLARE_API_TOKEN`(배포)
- 커밋 전 키 노출 검사를 거칩니다.

## 데이터 출처
국회 열린국회정보(open.assembly.go.kr)와 법제처 국가법령정보 공동활용 API를 사용합니다.
화면의 모든 수치에는 원 API 코드를 함께 표시합니다. 정치적 평가 지표는 '평가 아님'으로 표시합니다.

## 상태
- [x] 레포 뼈대
- [x] 국회 키 점검 워크플로 (INFO-000 확인)
- [ ] 22대 데이터 1차 수집
- [x] 웹 화면 1차: 오늘·메뉴 21개·API 276종 상세·검색·전체 (AI 검색은 Worker 후)
