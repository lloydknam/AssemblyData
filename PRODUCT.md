# Product

## Platform

web (GitHub Pages 정적 사이트, 모바일 우선)

## Stack

- 화면: 빌드 없는 바닐라 JS ES 모듈(`web/app.js`), CSS 한 장(`web/style.css`), 해시 라우터
- 실시간 자료: Cloudflare Worker `assembly-terminal`가 열린국회정보 Open API를 중계(허용 목록, 엣지·KV 캐시 6시간)
- 정적 집계: GitHub Actions가 매일 `data/bills_lite.json.gz`(22대 의안 전체), `data/votes.json.gz`(본회의 표결 행렬)를 만든다
- AI 답변: 예산 프리즘의 AI 중계 Worker를 함께 씀

## Users

국회 소식을 직접 확인하고 싶은 시민과, 정책·예산 일을 하는 공무원·연구자. 대부분 휴대폰으로 짧게 들어와 한두 가지를 확인한다: 우리 지역 의원이 누구고 어떻게 투표했는지, 관심 법안이 어디까지 왔는지, 이번 주 본회의에서 무엇이 통과됐는지.

## Product Purpose

국회가 공개하는 자료(API 276종)를 API 목록이 아니라 국민이 찾는 순서로 엮어, 몇 번 누르는 것으로 의원 → 위원회 → 법안 → 표결 → 회의까지 내려가게 한다.

## Positioning

「클사무관의 ○○」 시리즈 개인 프로젝트(Lloyd's Balcony Lab). 「클사무관의 예산 프리즘」과 같은 디자인 언어를 쓴다.

## Operating Context

출퇴근길 휴대폰(한 손, 밝은 실외·어두운 실내), 책상 넓은 화면. 연결이 느릴 수 있다.

## Capabilities and Constraints

- API 키는 Worker·Actions의 비밀값에만 있다. 화면 코드와 저장소에는 넣지 않는다.
- 열린국회정보는 상태별 필터가 없는 API가 많다. 전체 통계는 정적 집계로 계산한다.
- 회의록 본문은 PDF로만 제공되어 전문 검색은 하지 않는다.

## Brand Commitments

- 머리글: 클사무관 원형 사진 + 「클사무관의 **국회프리즘**」, 초록 테두리 검색창, 그라데이션 글자 메뉴(예산 프리즘과 같음).
- 바닥글: LLOYD'S BALCONY LAB* 로고(+ "*아직 실험 중"), with claude · GitHub(@lloydknam).

## Product Principles

1. 모든 숫자에는 출처와 갱신 시각.
2. 정치적으로 중립: 계산 방법을 밝히고, 해석·평가를 덧붙이지 않는다.
3. 그림(차트)과 같은 정보는 늘 글(목록·표)로도 있다.
4. 일반인이 막히는 말은 쉬운 말과 용어 풀이로.

## Accessibility & Inclusion

WCAG 2.2 AA를 목표로 한다. 대비 4.5:1, 키보드만으로 모든 기능, 화면 전환 시 포커스 이동과 창 제목 갱신, 동작 줄이기 설정 존중, 터치 대상 24px 이상(손가락 화면 40~44px).
