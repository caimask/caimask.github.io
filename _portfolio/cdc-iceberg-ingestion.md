---
layout: post
title: CDC 이벤트를 Iceberg에 적재하는 파이프라인
date: 2026-10-22
tags: [Iceberg, Kafka Connect, CDC, Spark]
author: caimask
---

CDC 이벤트를 Kafka에서 Apache Iceberg로 적재하는 Kafka Connect sink를 직접 만들어 운영했습니다.

- **원천**: 원본 DB(처음 AWS DocumentDB, 이후 MongoDB Atlas)의 변경 이벤트
- **문제와 해결**: 적재가 느려진 원인을 Iceberg의 커밋 경합으로 짚고, buffer sink 커넥터와 Spark 배치로 적재 구조를 바꿔 해소했습니다.
- **현재**: 적재 시스템은 조직 결정에 따라 운영을 종료했습니다. 이후 전체 구조를 다시 검토해 남은 결함과 개선 방향을 정리했습니다.

역할: Iceberg sink 커넥터 설계·개발, buffer sink 커넥터와 Spark 배치 설계·개발과 전환, 적재 시스템 운영 종료, 회고 문서 작성
{: .meta}

기간: 2023-08 ~ 2024-12, 회고 2026-10 (단계별 시기는 [진행 경과](#timeline))
{: .meta}

기술: Kafka Connect · Debezium(MongoDB 커넥터) · Apache Iceberg(Glue Catalog) · Spark · S3 · Kyuubi
{: .meta}

<div class="summary" markdown="1">

## 한눈에 보기 {#tldr}

- **문제**: 같은 Iceberg 테이블에 writer 최대 8개가 몇 초마다 커밋하면서 재시도가 폭주했고, 작은 파일과 삭제 표시 파일이 쌓여 최적화 작업이 따라가지 못했습니다.
- **판단**: lock 문제가 아니라 낙관적 동시성 제어(OCC)의 커밋 경합이었습니다. 해법은 lock을 세밀하게 만드는 것이 아니라 **테이블당 커밋 주체와 커밋 횟수를 줄이는 것**이었습니다.
- **결과**: 테이블당 커밋 주체 8 → 1, 커밋 몇 초마다 → 10분 윈도우마다 테이블당 1회, 삭제 표시 파일(equality delete) 0. 대가로 반영 지연이 수 초에서 최대 15~25분으로 늘었습니다.

</div>

## 문제 {#problem}

변경을 빨리 반영하려고 커넥터가 레코드 묶음을 받을 때마다(`put()`) 테이블별로 커밋하도록 만들었습니다. 적재 대상은 변경 이벤트를 모두 행으로 쌓는 log 테이블과 원본의 현재 상태를 그대로 맞춰 두는 mirror 테이블이었습니다. 주요 mirror 테이블에는 초기 적재용 snapshot 커넥터와 CDC 커넥터의 task가 함께 쓰고 있어서, 한 테이블에 최대 8개 writer가 몇 초 간격으로 커밋을 다퉜습니다. 커밋에서 진 writer는 메타데이터를 다시 읽고 다시 쓰고 기다리기를 반복했고, 커밋마다 작은 data 파일과, 지울 행의 키를 적어 두는 삭제 표시 파일(equality delete)이 생겼습니다. 삭제 표시 파일은 읽을 때마다 함께 대조해야 해서 쌓일수록 조회와 최적화가 무거워집니다.

규모는 운영 중 버퍼에 남아 있던 10분 윈도우 하나(자정 시간대)를 표본으로 계산했습니다. 적재 대상은 컬렉션 16개로, 컬렉션마다 log·mirror 테이블이 하나씩(32개) 있었습니다. CDC 토픽(파티션 10개)에는 10분에 약 43만 건, 평균 초당 약 720건의 변경이 들어왔고, 그중 99.6%가 재고 컬렉션 4개의 생성·수정 이벤트였습니다. 한 윈도우 표본이라 시간대에 따라 달라질 수 있습니다.

## 구조 {#architecture}

<div class="flow">
<div class="flow-row"><span class="label">전환 전</span><span class="node">CDC 토픽</span><span class="arr">→</span><span class="node mine">Iceberg sink 커넥터<small>task 최대 8개가 몇 초마다 커밋</small></span><span class="arr">→</span><span class="node">Iceberg log·mirror 테이블</span></div>
<div class="flow-row"><span class="label">전환 후</span><span class="node">CDC 토픽</span><span class="arr">→</span><span class="node mine">buffer sink 커넥터<small>10분 단위 Parquet</small></span><span class="arr">→</span><span class="node">S3 버퍼</span><span class="arr">→</span><span class="node mine">Spark 배치 job<small>10분 윈도우마다 테이블당 1회 커밋</small></span><span class="arr">→</span><div class="flow-col"><span class="node">log 테이블<small>append</small></span><span class="node">mirror 테이블<small>MERGE</small></span></div></div>
</div>

<p class="flow-legend"><span class="key mine">본인</span> <span class="key">기존 구성·데이터</span></p>

## 핵심 판단 {#decisions}

<div class="qa" markdown="1">

<details markdown="1">
<summary>느렸던 원인이 table lock이었나?</summary>

- **당시 가정**: table lock 때문에 느리고, "Iceberg도 row lock이 된다"면 업그레이드로 풀린다
- **확인한 사실**: Iceberg는 쓰는 동안 테이블을 잠그지 않고 OCC로 커밋하고(이 환경의 Glue Catalog 기준), 커밋은 테이블당 한 번에 하나씩 반영됩니다. row-level concurrency는 Delta Lake 기능이고, 커밋 직렬화를 없애지 않습니다
- **그래서 한 일**: 커밋 경합 자체를 없애는 방향으로 설계를 바꿈

</details>

<details markdown="1">
<summary>커밋을 묶으면 중간 변경 이력이 사라지나?</summary>

- **당시 가정**: 커밋을 묶으면 중간 변경 이력이 사라진다
- **확인한 사실**: 변경 이력은 스냅샷이 아니라 log 테이블의 **행**으로 보존됩니다. 커밋 주기와 상관이 없습니다. 단, 행마다 붙는 순서 값이 같은 문서 안에서 겹치지 않아야 합니다(이 순서 값 계산에도 결함이 있었습니다)
- **그래서 한 일**: 커밋 주기를 10분으로 늘림

</details>

<details markdown="1">
<summary>처리량을 높이려면 커밋을 자주 해야 하나?</summary>

- **당시 가정**: 처리량을 높이려면 커밋을 자주 해야 한다
- **확인한 사실**: 커밋은 이미 쓴 파일 목록을 등록하는 단계라, 커밋을 한 곳에서 하면 커밋 주기는 처리량이 아니라 **데이터가 반영되기까지의 최소 지연**을 정합니다. 여러 곳에서 자주 커밋하면 재시도가 처리량을 깎습니다
- **그래서 한 일**: 쓰기는 병렬로, 커밋은 한 곳에서

</details>

</div>

이 판단을 바탕으로 **"append 먼저, merge는 나중에"** 구조로 옮겼습니다. 이벤트를 10분 단위 Parquet 파일로 S3에 버퍼링하고, Spark 배치 job 하나(Kyuubi로 제출)가 log 테이블에는 append하고 mirror 테이블에는 `MERGE`로 반영합니다.

운영 종료 후 회고하면서, 공개된 외부 사례(토스증권의 Iceberg CDC 적재기)와 제 구현을 비교했습니다. 커넥터는 그대로 두고 커밋 주기만 늘리는 방법도 있었는데, 비교해 보니 이 방법은 스키마가 바뀔 때 같은 커밋 안에서 중복 행이 생길 수 있었습니다.

## 결과 {#result}

<div class="table-wrap" markdown="1">

| 항목 | 이전 (Iceberg sink 커넥터) | 전환 후 (buffer + Spark 배치) | 평가 |
| --- | --- | --- | --- |
| 테이블당 커밋 주체 | 최대 8개 task | 배치 job 1개 | <span class="pill ok">개선</span> |
| 커밋 빈도 | 몇 초마다 | 10분 윈도우마다 테이블당 1회 (새 컬럼이 생기면 1회 추가) | <span class="pill ok">개선</span> |
| 삭제 표시 파일 | 레코드마다 생김 | 생기지 않음. 대신 mirror를 반영할 때마다 파일을 통째로 다시 써서, 테이블이 커질수록 쓰는 양이 늘어남 | <span class="pill ok">개선</span> 쓰기 증폭과 맞바꿈 |
| 재처리 | 같은 키를 덮어쓰는 동작에 의존 | 다시 돌려도 결과가 같음(같은 입력이면 같은 파일을 만들고 파티션을 덮어씀). 단, mirror 반영은 버전을 비교하지 않아 늦게 온 과거 변경이 최신 상태를 덮을 수 있음 | <span class="pill warn">부분 개선</span> |
| 원본 보존 | 없음 | S3 버퍼에 Parquet로 보관 | <span class="pill ok">개선</span> |
| 반영 지연 | 커밋 주기는 몇 초. 경합으로 실제 지연이 얼마나 늘었는지는 기록이 없음 | 최대 15~25분 | <span class="pill warn">감수</span> 커밋 경합을 없앤 대가 |
| 데이터 완전성 | offset 커밋으로 보장 | 배치가 파일 도착을 확인하지 않고 현재 시각만 보고 윈도우가 끝났다고 판단해, 늦게 도착한 버퍼 파일이 누락될 수 있음 | <span class="pill warn">미해결</span> 회고에서 찾음 |

</div>

처음에는 이벤트 기반 실시간 반영을 목표로 했습니다. 하지만 모든 변경을 실시간으로 mirror 스냅샷에 반영하기는 어렵다고 판단해, 목표를 내부적으로 최대 15~25분 수준으로 다시 정했습니다. 이 상한은 모든 파티션에 이벤트가 꾸준히 들어온다는 전제의 값입니다. 운영 중에는 커넥터 지표와 배치 작업 상태를 Datadog 대시보드·알람으로 감시했지만, 작업이 성공한 채 데이터가 빠지는 경우를 잡는 버퍼 대비 적재 건수 비교는 두지 않았습니다. 표의 수치는 운영 설정과 코드에서 계산한 값입니다. 시스템 운영을 종료해 전환 전후의 실측 기록은 지금 확인할 수 없습니다.

## 다음 과제 {#next}

운영 종료 후 전체 구조를 다시 검토해 찾은 항목입니다. 시스템이 운영되지 않으므로 적용하지 않았고, 같은 구조를 다시 만든다면 먼저 고칠 항목으로 정리했습니다.

- **버퍼에서 배치로 넘어가는 지점의 누락 위험** 배치가 현재 시각만 보고 윈도우가 끝났다고 판단해, 늦게 도착한 버퍼 파일이 처리되지 않을 수 있습니다.<span class="fix">윈도우 단위가 아니라 파일 단위로 증분 처리합니다.</span>
- **정합성** mirror `MERGE`에 넣을 변경을 고르는 쿼리와 변경 순서 값의 인코딩에서 변경이 빠지거나 순서가 뒤바뀔 수 있습니다.<span class="fix">키별 최신 1건을 고르고 버전을 비교하며, 순서 값을 다시 인코딩합니다.</span>
- **시간이 갈수록 느려지는 구조** mirror에 반영할 때마다 log 테이블 전체를 읽고, mirror는 파티션이 없어 매번 통째로 다시 쓰며, log 파티션은 10분 단위로 잘게 쪼개져 있습니다.<span class="fix">윈도우 범위만 읽고, 일 단위 파티션과, 쓸 때가 아니라 읽을 때 합치는 방식(merge-on-read)을 검토합니다.</span>
{: .items}

> **배운 점**
>
> 느려지는 원인은 한 번의 무거운 작업이 아니라, 가벼워 보이는 커밋이 "writer 수 × 몇 초마다"만큼 반복되는 데 있었습니다. 코드를 볼 때는 무엇을 하느냐보다 **언제, 몇 번 실행되느냐**를 먼저 봅니다.
>
> 구조를 바꿀 때 공개된 다른 Iceberg sink 커넥터를 조사하지 않고 자체 설계로 개선했습니다. 당시 Tabular가 만든 커넥터(지금의 Iceberg 공식 커넥터)는 이미 테이블당 한 곳에서만 커밋하는 구조였습니다. 지금 다시 한다면 공개 구현을 먼저 조사해 자체 개발 범위를 줄이겠습니다.
>
> 적재 시스템은 분석 요구 사항이 정해지기 전에 먼저 만든 것이었고, 아직 적재가 필요하지 않다는 조직 판단에 따라 운영을 종료했습니다. 데이터 레이크는 쓸 사람과 요구 사항이 정해진 뒤에 적재 범위를 정하는 편이 맞았습니다.
{: .callout .info}

## 진행 경과 {#timeline}

<div class="table-wrap" markdown="1">

| 시기 | 단계 | 내용 |
| --- | --- | --- |
| 2023-08 ~ | 커넥터 구현 | Iceberg sink 커넥터 개발과 운영 |
| 2024-04 ~ 06 | 구조 전환 | buffer sink 커넥터 + Spark 배치로 전환 |
| 2024-12 | 운영 종료 | 조직 결정에 따라 적재 시스템 종료 |
| 2026-10 | 회고 | 전체 구조 재검토, 외부 사례(2025-09 공개)와 비교 |

</div>

## 상세 문서 {#docs}

- [Iceberg 커밋 경합 리뷰](/2026/10/08/iceberg-commit-conflict-review.html)<span class="why">커넥터가 느렸던 원인, OCC와 lock의 차이, 삭제 방식 비교, 테이블 운영 최적화, 직접 구현한 이유</span>
- [buffer sink 커넥터 + Spark 배치 적재 리뷰](/2026/10/15/buffer-writer-batch-review.html)<span class="why">전환한 구조의 성과와 사후 검토로 찾은 결함 16건, 개선안과 우선순위</span>
- [토스 Iceberg CDC 사례 비교](/2026/10/20/toss-iceberg-cdc-compare.html)<span class="why">외부 사례와 비교, 커밋을 묶을 때 생기는 정합성 문제와 구현 경로</span>
- [이벤트 기반 데이터 파이프라인 구축](/portfolio/event-driven-pipeline)<span class="why">이 적재가 속한 상위 구조. CDC 토픽 하나를 여러 서비스가 각자 소비하는 방식과 Kafka Connect 운영 기반</span>
{: .headlines}
