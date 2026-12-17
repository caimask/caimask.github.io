---
layout: post
title: "상품 이미지에서 검색 키워드 추출: OCR·생성형 AI 파이프라인"
date: 2026-12-03
tags: [GCP, Vertex AI, Gemini, Cloud Vision, BigQuery]
author: caimask
---

레저 상품의 상세 이미지에서 글자를 읽고, 생성형 AI로 검색 키워드와 요약을 만드는 파이프라인을 팀과 함께 만들었습니다.

- **출발점**: 레저 상품의 정보는 대부분 상세 이미지에 들어 있어서, 검색에 쓸 메타데이터가 부족했습니다.
- **제 역할**: 팀 파이프라인 가운데 GCP의 이미지 처리(OCR)와 생성형 AI 연동 영역을 설계하고 구현했습니다.
- **결과**: 상품 약 5만 개, 하루 300~600개를 처리했고, 사람이 검수한 키워드를 상품 검색에 시범 적용했습니다.
- **현재**: 원본 이미지의 오류로 검색 결과가 어긋났고, 시범 적용에서 빠지면서 파이프라인 운영을 종료했습니다.

역할: OCR·생성형 AI 연동 영역 설계·구현, GCP–Databricks 인증과 BigQuery 쓰기 설정, Workflows 단계 구성 (팀 프로젝트)
{: .meta}

기간: 2025-04 ~ 2025-12 (개발 2025-04 ~ 2025-08, 운영 종료 2025-12)
{: .meta}

기술: GCP Workflows · Cloud Run jobs · Cloud Vision · Vertex AI 배치 예측 · Gemini · BigQuery · GCS · Databricks · Python
{: .meta}

<div class="summary" markdown="1">

## 한눈에 보기 {#tldr}

- **문제**: 이용 방법, 포함 사항, 지역 같은 상품 정보가 이미지 속 글자라서 검색이 이를 쓰지 못했습니다.
- **판단**: 상세 이미지 여러 장을 한 장으로 이어 붙여 글자를 읽는데(OCR), 이어 붙인 이미지가 한도를 넘으면 경계가 겹치게 나눠 읽었습니다. 생성형 AI 호출은 요청을 테이블로 쌓아 배치 예측으로 처리하고, 응답 형식은 프롬프트 지시 대신 API 설정으로 고정했습니다.
- **결과**: 상품 약 5만 개를 처리해 사람이 검수했고, 키워드를 검색에 시범 적용했습니다. 원본 이미지 오류로 시범 적용이 끝나 파이프라인 운영을 종료했습니다.

</div>

## 문제 {#problem}

레저 상품은 상품명과 몇 가지 속성 말고는 정보 대부분이 상세 이미지에 있습니다. 이미지의 글자를 읽어 상품을 나타내는 키워드와 요약을 만들고, 이를 검색에 쓰려고 했습니다.

## 구조 {#architecture}

<div class="flow">
<div class="flow-row"><span class="node">1 상품 정보 수집<small>Databricks job</small></span><span class="arr">→</span><span class="node part">2 대상 선정<small>본인: Workflows 단계로 연결</small></span><span class="arr">→</span><span class="node part">3 이미지 병합<small>본인: 나누기·겹치기</small></span><span class="arr">→</span><span class="node mine">4 OCR·요청 생성<small>Cloud Vision</small></span><span class="arr">→</span><span class="node mine">5 배치 예측<small>Vertex AI · Gemini</small></span><span class="arr">→</span><span class="node part">6 결과 반영<small>본인: 결과 반영 Cloud Run job 빌드</small></span></div>
</div>

<p class="flow-legend"><span class="key mine">본인</span> <span class="key part">일부 본인</span> <span class="key">팀원·기존 구성</span></p>

## 핵심 판단 {#decisions}

<div class="qa" markdown="1">

<details markdown="1">
<summary>이어 붙인 이미지가 OCR 한도를 넘으면?</summary>

- **판단**: 여러 장으로 나누고, 앞 장 아래 300px를 다음 장 위에 겹침
- **이유**: 한도를 넘으면 Cloud Vision이 이미지를 줄여 처리하고, 경계에 걸친 글자 줄은 잘림

</details>

<details markdown="1">
<summary>설정과 프롬프트를 어떻게 고를까?</summary>

- **판단**: 분류별 대표 상품 10개를 표본으로 정해 Cloud Vision 설정과 Gemini 프롬프트를 비교해 고르고, 이후 수정도 같은 표본으로 먼저 확인
- **이유**: 같은 입력에서 나온 결과를 나란히 놓고 고르고, 수정의 영향도 같은 기준으로 확인

</details>

<details markdown="1">
<summary>생성형 AI를 어떻게 부를까?</summary>

- **판단**: 상품별 호출 대신, 요청을 BigQuery에 쌓아 Vertex AI 배치 예측으로 제출
- **이유**: 전체 상품 약 5만 개를 한 번에 다시 돌리는 경우에 대비(건별 호출은 분당 요청 한도에 묶임). 당시 가격표 기준 비용이 절반(Gemini 2.0 Flash 입력 100만 토큰당 $0.15 → $0.075). 요청과 응답이 테이블로 남아 SQL로 다시 볼 수 있음
- **결과**: 실제 하루 물량(수백 개)에서는 배치 대기 때문에 건별 호출보다 오래 걸림(일 실행 시간 중앙값: 배치 약 7분, 건별 호출 약 1.2분). 5만 개 일괄 재처리는 실행하지 않음

</details>

<details markdown="1">
<summary>응답 형식을 어떻게 맞출까?</summary>

- **판단**: 프롬프트의 JSON 예시 대신 응답 형식(`response_schema`)으로 강제, 파싱은 실패해도 멈추지 않게 하고 실패를 따로 셈
- **이유**: 일부 응답만 깨져도 결과를 푸는 SQL 전체가 멈췄음

</details>

<details markdown="1">
<summary>장소 추출 기능도 쓸까?</summary>

- **판단**: 확인 뒤 제거
- **이유**: 당시 정식 출시 전(미리 보기) 기능이었고, 결과에 사실이 아닌 정보가 많이 섞임

</details>

</div>

## 결과 {#result}

<div class="table-wrap" markdown="1">

| 항목 | 내용 | 평가 |
| --- | --- | --- |
| 처리 상품 | 누적 약 5만 개(같은 상품을 다시 처리한 건 제외). 하루 처리량은 300~600개 | <span class="pill ok">처리 완료</span> |
| 품질 | 표본 10개로 설정·프롬프트를 고르고, 운영 결과는 사람이 검수. 키워드·요약 모두 쓸 만한 품질이었으나 수치로 남기지 못함 | <span class="pill ok">검수</span> |
| 쓰임 | 키워드는 상품 검색에 시범 적용, 요약은 직접 쓰지 않음 | <span class="pill warn">시범 적용</span> |
| 현재 | 시범 적용에서 빠지며 운영 종료 | <span class="pill warn">운영 종료</span> |

</div>

한 지역 행사 상품의 이미지에 다른 지역 이름이 모두 적혀 있어, 다른 지역을 검색해도 이 상품이 나왔습니다. 모델은 이미지에 적힌 대로 읽었고, 원인은 원본 이미지였습니다. 이를 고쳐 계속 쓰기보다 시범 적용을 끝내는 쪽으로 정해졌습니다.

> **배운 점**
>
> 원본이 틀리면 정확한 추출도 틀린 결과가 됩니다. 검수는 추출이 이미지 내용을 잘 담았는지를 봤고, 그 기준으로는 충분했습니다. 하지만 품질을 수치로 남기지 못했고, 전체 결과를 자동으로 검사하는 단계도 없었습니다.
>
> 다시 한다면 표본 10개를 정답 세트로 키워 정밀도·재현율로 재고, 프롬프트를 바꿀 때마다 같은 세트로 비교하겠습니다. 전체 결과에는 키워드가 원문에 있는지, 상품의 판매 지역·카테고리와 맞는지를 자동으로 검사해, 이번처럼 원본 이미지가 틀린 상품을 검색에 쓰기 전에 거르겠습니다([검증 방법](/2026/12/03/product-image-keyword-extraction.html#verify)).
{: .callout .info}

## 상세 문서 {#docs}

- [상품 이미지에서 검색 키워드를 뽑는 OCR·생성형 AI 파이프라인 설계와 회고](/2026/12/03/product-image-keyword-extraction.html)<span class="why">전체 구조와 역할 분담, 이미지 분할 병합, 배치 예측 전환, 출력 안정화, GCP–Databricks 인증, 장소 추출을 뺀 이유, 회고</span>
{: .headlines}
