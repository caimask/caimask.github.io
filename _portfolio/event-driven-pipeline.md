---
layout: post
title: 이벤트 기반 데이터 파이프라인 구축
date: 2026-10-23
tags: [Kafka, Kafka Connect, Debezium, CDC, Kubernetes]
author: caimask
---

원본 DB 변경을 Kafka 이벤트로 발행하고, 그 이벤트 하나를 여러 서비스가 각자의 목적으로 소비하는 파이프라인을 구축해 운영했습니다.

- **원천**: 원본 DB(처음 AWS DocumentDB, 이후 MongoDB Atlas)의 변경을 Debezium으로 발행합니다(10분 표본 기준 초당 약 720건).
- **소비**: 데이터 레이크 적재, 내부 API 호출, 다른 사내 서비스가 구독하는 공개용 토픽 발행, 수집 지연 측정이 모두 같은 CDC 토픽에서 출발합니다. 후속 연동은 모두 Kafka Connect 플러그인으로 만들어 같은 클러스터에서 돌렸습니다.
- **현재**: 이벤트 발행과 지연 측정 커넥터는 운영 중입니다. 지연 측정 지표로 보면 원본 DB 변경부터 Kafka 레코드가 만들어지기까지 평균 약 0.8초, 최대 약 1.5초(일시적 최고치 약 2.1초)입니다(7일 운영 지표, [대시보드](/2026/12/04/cdc-event-distribution-connectors.html#latency-ops)). 바뀐 데이터를 골라 내부 API를 호출하던 분배·트리거 커넥터는, 그 API 연동이 더는 필요 없어지면서 함께 운영을 종료했습니다.

역할: Kafka Connect 클러스터(EKS·Helm)와 이미지 구성, CDC source 커넥터 구성과 오픈소스 패치, 커넥터 배포 CI, 이벤트 분배·트리거·적재·지연 측정 커넥터 설계·개발. 사내 공개용 토픽 발행 커넥터는 팀원이 개발했습니다.
{: .meta}

기간: 2023-08 ~ 운영 중 (구성 요소별 시기는 [구조](#architecture) 표)
{: .meta}

기술: Kafka · Kafka Connect · Debezium(MongoDB) · Schema Registry(Avro) · gRPC · Kubernetes(EKS) · Helm · Jenkins · CloudWatch · Grafana · Datadog
{: .meta}

<div class="summary" markdown="1">

## 한눈에 보기 {#tldr}

- **만든 것**: 원본 DB 변경 → CDC 토픽 하나 → 용도별 토픽과 커넥터로 갈라지는 구조입니다. 새 후속 시스템을 붙일 때 원본 쪽은 손대지 않습니다.
- **판단**: 후속 시스템 연동을 별도 서비스가 아니라 Kafka Connect 플러그인으로 만들었습니다. offset 관리, task 분산, 재시도, DLQ를 런타임에 맡기고 플러그인에는 변환과 호출 로직만 남겼습니다.
- **운영**: 설정으로 풀리지 않는 문제(스키마 저장소가 잠깐 응답하지 않으면 task가 재시도 없이 멈추는 문제, 큰 본문 필드를 빼는 설정이 일부 필드명을 거부하고 변경 필드 목록까지 지우는 문제)는 Avro Converter와 Debezium 코드를 직접 고쳐 이미지에 넣었습니다. 트리거의 API 호출 실패는 DLQ로 격리하고, 원본 변경부터 Kafka 레코드가 만들어지기까지의 지연을 10분 구간으로 측정했습니다.
- **회고**: 코드를 다시 읽어 보니 분배 커넥터는 발행이 실제로 끝났는지 확인하지 않아 전달되지 않은 메시지도 처리 완료로 기록될 수 있었고, 트리거는 API 실패만 DLQ로 보내 키 변환에 실패하면 task가 멈췄습니다. 개선은 적용하지 않고 방향만 적었습니다.

</div>

## 구조 {#architecture}

<div class="flow">
<div class="flow-row"><span class="node">MongoDB</span><span class="arr">→</span><span class="node mine">Debezium source<small>필드 제외 코드 패치</small></span><span class="arr">→</span><span class="node">CDC 토픽</span><span class="arr">→</span><div class="flow-col"><div class="flow-row"><span class="node mine">이벤트 분배<small>운영 종료</small></span><span class="arr">→</span><span class="node">보정용·보강용 토픽</span><span class="arr">→</span><span class="node mine">트리거 2종<small>정합성 보정·콘텐츠 보강 API 호출, 실패 → DLQ, 운영 종료</small></span></div><span class="node mine">데이터 레이크 적재<small>Iceberg sink → buffer + Spark 배치</small></span><span class="node">사내 공개용 발행<small>팀원 개발</small></span><span class="node mine">수집 지연 측정<small>10분 구간 집계 → CloudWatch Logs</small></span></div></div>
</div>

<p class="flow-legend"><span class="key mine">본인</span> <span class="key">팀원·원천</span> 커넥터는 모두 사내 공용 EKS에 본인이 구성한 Kafka Connect 클러스터에서 실행됐습니다.</p>

<div class="table-wrap" markdown="1">

| 구성 요소 | 하는 일 | 시기 |
| --- | --- | --- |
| Kafka Connect 클러스터 | 사내 공용 EKS에 Helm chart로 구성. 플러그인은 pod 시작 때 설치 | 2023-08 ~ |
| CDC source | Debezium MongoDB 커넥터로 변경을 발행. 큰 필드를 빼려고 커넥터 코드를 고침 | 2023-08 ~ |
| 커넥터 배포 CI | 커넥터별 설정 JSON을 REST API로 배포. 배포 때 스키마 선등록 | 2023-08 ~ |
| 데이터 레이크 적재 | Iceberg sink 커넥터 → buffer sink 커넥터 + Spark 배치로 전환 ([별도 사례](/portfolio/cdc-iceberg-ingestion)) | 2023-08 ~ 2024-12 |
| 이벤트 분배 | 실제로 바뀐 생성·수정만 골라 용도별 토픽에 발행 | 2024-01 ~ 2025-09 (운영 종료) |
| 트리거 2종 | 분배된 토픽을 소비해 내부 gRPC API 호출(엔티티 정합성 보정 API, 콘텐츠 보강 API). 실패는 DLQ로 | 2024-01 ~ 2025-09 (운영 종료) |
| 수집 지연 측정 | 원본 변경부터 Kafka 레코드 생성까지의 지연을 10분 구간으로 집계 | 2025-06 ~ |

</div>

## 핵심 판단 {#decisions}

<div class="qa" markdown="1">

<details markdown="1">
<summary>후속 시스템 연동을 무엇으로 만들까?</summary>

- **판단**: 후속 시스템 연동은 Kafka Connect 플러그인으로
- **한 일**: offset 커밋, task 분산, 재시도, DLQ는 런타임에 맡기고 플러그인에는 변환과 호출만 둠. 처리량은 `tasks.max`로 조절하고, 배포는 설정 JSON 하나로 반영

</details>

<details markdown="1">
<summary>후속 시스템에 무엇을 보낼까?</summary>

- **판단**: 후속 시스템에는 "실제로 바뀐 것"만
- **한 일**: 생성과, 수정 시각이 바뀐 수정만 분배. 메시지에는 문서 내용 없이 엔티티 종류, 키, 작업 코드(생성·실제 수정 구분), 작업 시각만 실음

</details>

<details markdown="1">
<summary>분배 규칙은 어디에 둘까?</summary>

- **판단**: 분배 규칙은 설정으로
- **한 일**: 분배 대상마다 토픽·테이블·작업 코드·키 필드를 설정으로 두고, 키 필드가 없는 문서는 그 분배만 건너뜀

</details>

<details markdown="1">
<summary>외부 호출이 실패하면?</summary>

- **판단**: 외부 호출 실패는 레코드 단위로 격리
- **한 일**: 처음에는 로그만 남겼고, 이후 실패한 레코드를 DLQ 토픽에 남겨 다시 처리할 수 있게 함

</details>

<details markdown="1">
<summary>메시지 크기는 어디서 줄일까?</summary>

- **판단**: 메시지 크기는 원본 단계에서 줄임
- **한 일**: Debezium 코드를 고쳐, 큰 본문 필드는 값을 빼고 바뀌었다는 사실만 남김

</details>

<details markdown="1">
<summary>지연은 어떻게 확인할까?</summary>

- **판단**: 지연이 생기는 구간을 나눠 측정해 확인
- **한 일**: 원본 변경 시각과 Debezium 처리 시각에서 Kafka 레코드 생성까지를 따로 계산해, 지연이 어느 구간에서 생기는지 구분

</details>

</div>

## 회고 {#retro}

상세 글을 쓰며 코드를 다시 읽고 결함 세 가지를 찾았습니다. 운영 중 Datadog 감시는 task 실패만 잡아, task가 정상인 채 발행이 빠지는 경우(아래 분배 커넥터 항목)는 드러내지 못했습니다. 세 항목 모두 개선은 적용하지 않았고, 분배 커넥터와 트리거는 이미 운영을 종료했습니다.

- **분배 커넥터**: 비동기 발행이 끝났는지 확인하지 않아, 브로커가 받지 못한 메시지의 offset도 커밋될 수 있습니다.
- **트리거**: DLQ 경로가 gRPC 실패에만 있어, 키 변환에 실패하면 task가 멈춥니다.
- **지연 측정**: 다음 이벤트가 와야 10분 구간을 마감해, 이벤트가 뜸하면 지표가 빕니다.

심각도와 개선 방향은 [상세 글의 회고](/2026/12/04/cdc-event-distribution-connectors.html#retro)에 있습니다.

> **배운 점**
>
> Kafka Connect 플러그인을 만들면 offset 관리를 런타임에 맡길 수 있다고 생각하기 쉽습니다. 하지만 런타임은 플러그인이 "여기까지 처리 끝"이라고 보고한 것을 그대로 믿을 뿐이고, 오류를 건너뛰는 설정도 플러그인 안에서 난 실패에는 적용되지 않습니다. 런타임에 맡긴 것과 플러그인이 지켜야 하는 것의 경계를 먼저 그었어야 했습니다.
{: .callout .info}

## 상세 문서 {#docs}

- [CDC 이벤트 분배·트리거·지연 측정 커넥터 설계와 회고](/2026/12/04/cdc-event-distribution-connectors.html)<span class="why">분배 커넥터의 이벤트 모델·필터·설정 구조, 트리거의 호출과 DLQ, 지연 측정 방식, 회고</span>
- [쿠버네티스 위 Kafka Connect 클러스터 구성과 오픈소스 패치](/2026/10/23/kafka-connect-platform.html)<span class="why">EKS·Helm 클러스터 구성, 커넥터 배포 CI, Avro Converter·Debezium 패치의 원인과 대가</span>
- [CDC 이벤트를 Iceberg에 적재하는 파이프라인](/portfolio/cdc-iceberg-ingestion)<span class="why">같은 CDC 토픽을 데이터 레이크에 적재한 사례. 커밋 경합과 구조 전환</span>
{: .headlines}
