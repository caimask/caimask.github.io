---
layout: post
title: Iceberg 커밋 경합 리뷰
tags: [Iceberg, Kafka Connect]
author: caimask
---

CDC 이벤트를 Kafka에서 Iceberg로 적재하려고 제가 설계·개발한 Iceberg sink 커넥터가 왜 느렸는지 돌아본 회고입니다.

- **원천**: 원본 DB(처음 AWS DocumentDB, 이후 MongoDB Atlas)의 CDC 이벤트
- **다룬 것**: "Iceberg도 이제 row lock으로 처리된다"는 당시 가정이 맞았는지, 대용량 데이터를 빠르게 적재하려면 어떤 구조가 맞는지
- **결과**: 커넥터를 고치는 대신 buffer sink 커넥터 + Spark 배치 구조로 전환했습니다. 전환한 구조는 [buffer sink 커넥터 + Spark 배치 적재 리뷰](/2026/10/15/buffer-writer-batch-review.html)에서 다룹니다.
- **현재**: 적재 시스템은 조직 결정에 따라 운영을 종료했고, 이 글은 운영 종료 후에 쓴 회고입니다.

작성 2026-10-08 · 보강 2026-10-22 · 기간 2023-08 ~ 2024-12 · 역할: 커넥터 설계·개발, buffer + Spark 배치 구조로 전환, 적재 시스템 운영 종료 · Iceberg 1.2.1 → 1.4.3 · Glue Catalog
{: .meta}

작업 기록입니다. 무엇을 했는지는 한 페이지 요약인 사례에 있습니다: [CDC 이벤트를 Iceberg에 적재하는 파이프라인](/portfolio/cdc-iceberg-ingestion)
{: .meta}

<div class="summary" markdown="1">

## 요약 {#tldr}

1. **당시 "table lock" 현상의 정체** Iceberg는 쓰는 동안 테이블을 잠그지 않고 낙관적 동시성 제어(OCC)로 커밋합니다. 한 테이블의 커밋은 한 번에 하나씩만 반영되며, 경쟁에서 진 writer는 재시도합니다. 커넥터를 **몇 초마다, 테이블당 최대 8개 writer에서** 커밋하도록 만든 것이 원인이었고, 그 결과 재시도가 폭주했습니다. 커밋 단계만 보면 table lock과 같은 효과이고, 충돌이 잦을 때는 재작업과 backoff 때문에 lock보다 오히려 느릴 수 있습니다.
2. **row lock은 Iceberg 공통 스펙이 아닙니다** Databricks가 발표한 row-level concurrency는 Delta Lake 기능입니다. 이 기능도 커밋 직렬화를 없애지 않고, 충돌을 행 단위로 판정해 **실패를 줄여 줄 뿐**입니다. Iceberg v3에 새로 들어온 삭제·변경 추적 기능도 커밋 모델은 바꾸지 않습니다.
3. **커밋을 묶어도 변경 이력은 사라지지 않습니다** 중간 변경 이력을 잃지 않으려고 커밋을 자주 하도록 설계했지만, 커밋을 자주 해도 한 배치 안의 중간 변경은 mirror 테이블에서 사라졌습니다. 변경 이력은 스냅샷이 아니라 log 테이블의 **행**으로 보존해야 하며, log 테이블은 처음부터 그렇게 설계해 두었습니다.
4. **처리량과 커밋 빈도는 별개입니다** 대용량 적재에서 흔히 쓰는 구성은 **병렬 writer + 테이블당 단일 committer + 1~5분 커밋**입니다. 커밋 직렬화가 정하는 것은 데이터가 반영되기까지의 최소 지연이지 처리량이 아닙니다.
5. **최적화가 파일 증가를 따라가지 못한 이유** 파일 수는 커밋 횟수에 비례하므로 커밋을 묶으면 크게 줄어듭니다. 하지만 근본 원인은 **삭제 표시 파일(equality delete)이 파티션 없는 mirror 테이블 전체에 걸리는 것**이었으므로, bucket 파티션 추가나 MERGE 구조로의 전환에 더해 증분 컴팩션 운영이 함께 필요했습니다.
6. **삭제 방식은 테이블 성격에 맞춰 고릅니다** equality delete는 쓰기가 빠른 대신 읽기와 컴팩션 비용이 크고, position delete(v3에서는 deletion vector)와 copy-on-write는 쓰기 시점에 비용을 더 냅니다. 제 커넥터는 신규 insert에도 equality delete를 썼고, 이는 log 테이블에서 대부분 불필요한 비용이었습니다.
7. **직접 구현한 이유는 당시 공식 커넥터의 공백이었습니다** 직접 구현할 당시에는 MongoDB 이벤트와 사내 이벤트 모델을 처리할 수 있는 공식 커넥터가 없어, 공개된 오픈소스 커넥터(getindata)를 참고해 직접 만들었습니다. 그때 `put()`마다 커밋하는 구조를 함께 가져왔고, 공식 커넥터의 **테이블당 단일 committer**가 빠졌습니다. Apache 공식 커넥터는 지금도 upsert를 지원하지 않습니다.
8. **실제로 적용한 것은 구조 전환입니다** 커넥터를 고치는 대신 [buffer sink 커넥터 + Spark 배치 구조](/2026/10/15/buffer-writer-batch-review.html)로 바꿨습니다. 테이블당 커밋 주체는 최대 8개 task에서 배치 job 1개로 줄었습니다. 커밋은 몇 초마다에서 10분 윈도우마다 테이블당 1회(새 컬럼이 생기면 1회 추가)로 줄었고, equality delete는 0이 되었습니다. "append 먼저, merge는 나중에" 권장안은 이 전환으로 실현했습니다. bucket 파티션과 증분 컴팩션은 적용하지 않았고, mirror는 deletion vector 대신 copy-on-write `MERGE`로 적재합니다. 그 대가로 반영 지연은 수 초에서 최대 15~25분으로 늘었습니다.
{: .items}

</div>

<div class="toc" markdown="1">

### 목차

1. [제가 만든 커넥터 돌아보기](#code)
2. [table lock과 row lock의 실체](#lock)
3. [커밋을 묶으면 변경 이력이 사라지는가](#history)
4. [Databricks row-level concurrency와 Iceberg의 차이](#databricks)
5. [대용량 실시간 적재 권장 방식](#scale)
6. [Iceberg 삭제 방식 비교](#deletes)
7. [테이블 운영 최적화](#ops)
8. [공식 커넥터와의 차이](#official)
9. [이 프로젝트 적용안](#plan)
10. [성과와 기대 효과](#outcome)
11. [참고 자료](#refs)

</div>

## 1. 제가 만든 커넥터 돌아보기 {#code}

제가 만든 커넥터는 `put()`이 호출될 때마다(poll 1회, 최대 3000건) 레코드를 테이블별로 묶어 writer로 쓰고, 그 자리에서 `rowDelta.commit()`을 호출했습니다. upsert 모드에서는 `BaseEqualityDeltaWriter`로 equality delete를 함께 썼습니다.

### 운영 설정

커넥터 4개를 운영했습니다. 표의 major는 초기 적재용 snapshot 커넥터와 CDC 커넥터가 함께 쓰던 주요 엔티티의 mirror 테이블 4종을 가리킵니다(아래 표본에서 변경 대부분을 차지한 재고 컬렉션 4개와는 다른 테이블입니다). `_oid`는 원본 문서마다 붙는 내부 고유 ID로, 문서 하나를 가리키는 키로 썼습니다.

<div class="table-wrap" markdown="1">

| 커넥터 | tasks | 대상 테이블 | 모드 |
| --- | --- | --- | --- |
| `cdc-upsert` | 3 | `cdc_mirror_*` (major 4종 제외) | upsert, 키 `_oid` |
| `cdc-upsert-major` | 3 | `cdc_mirror_major_*` | upsert, 키 `_oid` |
| `snapshot-upsert` | 5 | `cdc_mirror_major_*` | upsert, 키 `_oid` |
| `cdc-append-major` | 3 | `cdc_log_*` (major 4종) | 키 `_oid, __source_ts_ms_ord`, 일 파티션 |

</div>

> **major mirror 테이블 4종은 writer가 최대 8개**
>
> upsert-major(3)와 snapshot(5) 커넥터가 같은 `cdc_mirror_major_*` 테이블에 각자 몇 초 간격으로 커밋했습니다. 커밋 경합이 가장 심했던 지점입니다.
{: .callout .warn}

적재 대상은 컬렉션 16개, 컬렉션마다 log·mirror 테이블 하나씩(32개)이었습니다. 운영 중 버퍼에 남아 있던 10분 윈도우 하나(자정 시간대)를 표본으로 보면, 들어오는 양은 10분에 약 43만 건, 평균 초당 약 720건이었고, 99.6%가 재고 컬렉션 4개의 생성·수정 이벤트였습니다(수정만 98.3%). 표본 하나라 시간대에 따라 달라질 수 있습니다.

### 성능 문제

<div class="table-wrap" markdown="1">

| 위치 | 내용 |
| --- | --- |
| 적재 유틸의 커밋 호출 | `put()`마다 테이블별로 즉시 커밋하도록 만들었습니다. 커밋이 몇 초 간격으로 일어났습니다. |
| `tasks.max=3` + `topics.regex` | 한 토픽의 파티션이 여러 task에 나뉘어, 같은 테이블에 task 3개가 동시에 커밋했습니다. |
| 적재 유틸의 스키마 처리 | 스키마 비교를 레코드마다 했고, 스키마 확장도 별도 커밋이라 경합을 키웠습니다. |
| sink task의 `put()` | 매 `put()`마다 `loadTable`을 호출해 Glue GetTable과 metadata.json 읽기를 반복했습니다. |
| merge-on-read(MoR, 6장) + equality delete | 커밋마다 작은 data/delete/manifest 파일이 생겼습니다. 컴팩션이 따라가지 못하면 커밋과 읽기가 함께 느려졌습니다. |

</div>

상태: 커넥터 코드에서 이 항목들을 하나씩 고치지 않고, 적재 구조를 buffer + Spark 배치로 전환해 커밋 경합과 equality delete 누적을 함께 없앴습니다. 전환 후 테이블당 커밋 주체는 배치 job 1개, 커밋은 10분 윈도우마다 테이블당 1회입니다(9장).

### 그 밖에 돌아본 점

- <span class="pill ok">양호</span> 같은 배치 안의 중복 키를 position delete로 올바르게 처리했습니다.
- <span class="pill ok">양호</span> 실패 시 예외로 offset 커밋을 막아 at-least-once를 보장했고, upsert라 재처리해도 결과가 같았습니다.
- <span class="pill warn">개선</span> 실패 시 writer를 `abort()`하지 않도록 만들어 orphan 파일이 남았습니다.
- <span class="pill warn">개선</span> 한 `put()`에서 여러 테이블 커밋이 원자적이지 않았습니다. 네 커넥터 모두 upsert 키(log는 `_oid, __source_ts_ms_ord`)를 두었으므로 재처리하면 결과가 같아지지만, 실패 직후에는 일부 테이블만 반영된 상태가 보일 수 있었습니다.
- <span class="pill warn">개선</span> `RuntimeException`을 던지면 task가 FAILED로 멈췄습니다. `errors.retry.timeout`은 converter와 SMT에만 적용되고 `put()`에는 적용되지 않습니다.
- <span class="pill warn">개선</span> `iceberg-spark-runtime`을 통째로 포함해 jar가 무거웠습니다. Iceberg 1.4.3도 오래된 버전입니다.

상태: 이 항목들은 커넥터에서 고치지 않았습니다. 적재를 buffer + Spark 배치 구조로 옮겼고, 이후 적재 시스템 전체의 운영을 종료했습니다. 그중 orphan 파일 문제는 전환 후 buffer sink 커넥터가 업로드 실패 시 multipart upload를 abort하는 방식으로 다뤘습니다.

## 2. table lock과 row lock의 실체 {#lock}

**당시 가정** 적재가 느린 원인을 table lock으로 봤습니다. 그리고 "Iceberg도 이제 row lock으로 동시 커밋을 처리한다"는 이야기가 있었으므로, lock 문제를 버전 업그레이드로 풀 수 있다고 봤습니다.
{: .q}

**확인한 사실** Iceberg의 커밋은 쓰는 동안 테이블을 잠그는 lock 방식이 아니라 낙관적 동시성 제어입니다. 데이터 파일과 메타데이터를 먼저 쓰고, 마지막에 카탈로그(Glue)의 metadata 포인터를 "내가 읽은 버전일 때만" 원자적으로 교체합니다. 카탈로그 구현에 따라 이 교체 순간을 lock으로 보호하기도 하지만(예: Hive Metastore), 그 lock도 포인터를 바꾸는 순간에만 잡습니다.

```
writer A: [데이터 파일 쓰기]──┐ commit(base=v10 → v11)  성공
writer B: [데이터 파일 쓰기]──┴ commit(base=v10 → v11)  실패: 이미 v11 있음
                                 └ v11 다시 읽기 → 변경 재적용 → commit(v11 → v12)  성공
```

- 데이터 파일 쓰기는 완전히 병렬로 일어납니다.
- 커밋 순간만 직렬화됩니다. 경쟁에서 진 쪽은 바로 실패하지 않고 자동으로 재시도합니다(`commit.retry.num-retries`, 기본 4회, 지수 backoff). 다만 재시도는 무한하지 않아서, 횟수를 다 쓰면 `CommitFailedException`으로 커밋이 실패하고 task도 실패할 수 있습니다. 당시 이 경로로 task가 실패했는지는 남은 기록으로 확인하지 못했습니다.
- 제 커넥터의 `RowDelta`는 충돌 검증을 하지 않았으므로 데이터 충돌로 실패한 적은 없습니다. 다만 검증이 없다는 것은 두 커넥터가 같은 키를 쓸 때 이벤트 순서가 아니라 커밋 순서대로 마지막 값이 남는다는 뜻이기도 합니다. snapshot·CDC 두 커넥터가 같은 mirror에 쓰던 구성의 정합성 위험은 [토스 Iceberg CDC 사례 비교 3장](/2026/10/20/toss-iceberg-cdc-compare.html#issues)에 정리했습니다. 성능 문제의 원인은 순수하게 **커밋 순번을 잡기 위한 재시도 폭주**였습니다. 재시도할 때마다 최신 메타데이터를 다시 읽고, 그 위에 manifest list와 metadata 파일을 새로 쓰고(이미 쓴 manifest는 재사용), backoff로 기다리는 일이 반복되어 task가 멈춘 것처럼 보였습니다.

### 낙관적 동시성 제어(OCC)란

여러 트랜잭션이 같은 데이터를 동시에 수정할 때, 충돌이 드물다고 가정하고 미리 lock을 걸지 않는 방식입니다. 반대 개념은 수정 전에 lock을 잡는 비관적 lock입니다.

1. **읽기**: 데이터를 읽을 때 현재 버전(숫자, 타임스탬프, 해시 등)을 함께 읽습니다.
2. **작업**: 읽은 데이터를 바탕으로 변경 내용을 만듭니다. 이 동안 아무것도 잠그지 않습니다.
3. **검증과 커밋**: 저장 직전에 "내가 읽은 버전 = 현재 버전"인지 확인합니다. 같으면 저장하고 버전을 올립니다. 다르면 다른 트랜잭션이 먼저 바꾼 것이므로 실패 처리하고 재시도합니다.

<div class="table-wrap" markdown="1">

|   | OCC (낙관적) | 비관적 lock |
| --- | --- | --- |
| 충돌이 드물 때 | <span class="pill ok">빠름</span> 대기 없음 | <span class="pill warn">보통</span> lock 획득과 해제 비용 |
| 충돌이 잦을 때 | <span class="pill bad">느림</span> 실패와 재작업 반복 | <span class="pill warn">보통</span> 순서대로 대기 후 진행 |
| 데드락 | 없음 | 발생 가능 |
| 적합한 환경 | 읽기가 많고 같은 대상에 대한 동시 수정이 드문 경우 | 짧은 시간에 많은 트랜잭션이 같은 대상을 다투는 경우 (재고 차감, 선착순 예약 등) |

</div>

### Iceberg에 대입하면

<div class="table-wrap" markdown="1">

| OCC 개념 | Iceberg에서의 대상 |
| --- | --- |
| 보호하는 데이터 | 행이 아니라 **테이블의 현재 metadata 포인터** 하나 |
| 버전 | 현재 metadata.json 위치 (Glue에서는 테이블 버전으로 조건부 업데이트) |
| 작업 단계 | data/delete 파일, manifest, 새 metadata.json 쓰기 (병렬, 잠금 없음) |
| 검증과 커밋 | "base 버전이 여전히 현재인가"를 조건으로 포인터 교체 |
| 재시도 | Iceberg 라이브러리가 자동 수행 (`commit.retry.num-retries`, 지수 backoff). 횟수를 다 쓰면 `CommitFailedException`으로 실패. 데이터 충돌 검증에 실패하면(`ValidationException`) 재시도 없이 실패 |

</div>

일반적인 OCC 설명에서는 "충돌 시 애플리케이션이 재시도를 직접 구현해야 한다"고 하지만, Iceberg는 커밋 재시도를 라이브러리가 대신 해 줍니다. 대신 보호 대상이 테이블 포인터 하나뿐이라, **같은 테이블에 커밋하는 모든 writer가 같은 대상을 두고 다툽니다.** OCC가 맞지 않는 환경으로 흔히 꼽히는 "많은 트랜잭션이 같은 대상을 짧은 간격으로 다투는 경우"가 바로 제가 만든 커넥터의 상황이었습니다.

### 그렇다면 결국 table lock 효과가 아닌가

**당시 가정** table lock이 아니라 테이블 단위 커밋 경합이라 해도 결국 table lock과 같은 효과이므로, 이름만 다를 뿐 대응도 같다고 봤습니다.
{: .q}

**확인한 사실** 커밋 단계만 놓고 보면 결과는 테이블 단위 lock과 같습니다. 한 테이블에 동시에 반영될 수 있는 커밋은 하나뿐이고, 나머지는 기다렸다가 다시 해야 합니다. 체감 현상을 "table lock 때문에 느리다"고 표현해도 틀리지 않습니다. 다만 동작 방식이 달라서 대응 방법도 달라집니다.

<div class="table-wrap" markdown="1">

|   | 테이블 lock (비관적) | Iceberg OCC (낙관적) |
| --- | --- | --- |
| 막히는 구간 | lock을 잡은 순간부터 트랜잭션 끝까지 | 마지막 포인터 교체 순간만 |
| 데이터 파일 쓰기 | lock을 기다리느라 직렬로 진행되기 쉬움 | 완전히 병렬 |
| 진 쪽의 행동 | 줄 서서 대기하다가 차례가 오면 바로 커밋 | 최신 메타데이터를 다시 읽고 manifest list·metadata를 새로 써서 재시도 (data 파일과 이미 쓴 manifest는 재사용) |
| 대기 방식 | 앞 작업이 끝나는 즉시 진행 | 지수 backoff로 정해진 시간만큼 대기 (앞 작업이 끝났어도) |
| 읽기 | 구현에 따라 막힐 수 있음 | 막히지 않음 |
| writer가 죽으면 | lock이 남아 정리가 필요할 수 있음 | 남는 것 없음 (orphan 파일만) |

</div>

> **경합이 심하면 lock보다 느릴 수 있습니다**
>
> lock이었다면 writer 8개가 줄을 서서 하나씩 커밋하고 끝났을 것입니다. OCC에서는 진 writer 7개가 각자 메타데이터를 다시 읽고 manifest를 다시 쓴 뒤 다시 경쟁하고, 그 사이 또 누군가 커밋하면 다시 집니다. **커밋 순서 대기 + 버려지는 재작업 + backoff 대기 시간**이 모두 쌓여, 단순히 lock을 기다리는 것보다 낭비가 큽니다.
{: .callout .warn}

그래서 대응 방향이 다릅니다. lock 문제라면 "lock을 짧게, 더 세밀하게"가 해법이고, row lock에 대한 기대가 여기서 나옵니다. OCC 문제는 **"충돌이 드물다"는 전제를 되살리는 것**이 해법입니다. 커밋 횟수를 줄이고 테이블당 커밋 주체를 하나로 만들면 재시도가 사라지고, 쓰기는 병렬로 하고 읽기는 막지 않는다는 OCC의 장점만 남습니다.

> **결론**
>
> Iceberg 공식 스펙에서는 v3를 포함해 지금도 **한 테이블의 커밋은 한 번에 하나씩** 반영됩니다. 다만 동시에 커밋을 시도할 수는 있고, 충돌이 없으면 재시도로 결국 성공합니다. 테이블이 다르면 커밋은 완전히 병렬입니다.
{: .callout .info}

### Iceberg v3에서 바뀐 점

- **Deletion Vectors**: position delete를 데이터 파일당 bitmap(Puffin) 하나로 관리합니다. 삭제를 쓰고 읽는 효율이 좋아집니다.
- **Row Lineage**: `_row_id`, `_last_updated_sequence_number`로 행 단위 변경을 추적합니다.
- 커밋은 여전히 테이블 단위 OCC이고, 충돌 검사는 파일과 스냅샷 단위입니다. 제 커넥터의 upsert는 equality delete를 썼으므로 v3로 올렸어도 deletion vector의 이점은 제한적이었을 것입니다.

## 3. 커밋을 묶으면 변경 이력이 사라지는가 {#history}

**당시 가정** 커밋을 묶으면 변경 이력이 커밋 단위로만 남아 중간 변경이 사라진다고 봤습니다. 그래서 중간 변경 이력을 잃지 않으려고 커밋을 자주 하도록 설계했습니다.
{: .q}

**확인한 사실** Iceberg 스냅샷 이력이 커밋 단위로만 남는 것은 맞습니다. 하지만 제가 만든 구조에서는 커밋을 자주 해도 중간 변경 이력이 보존되지 않았습니다.

### 커밋을 자주 해도 배치 안의 중간 변경은 사라졌습니다

delta writer는 upsert일 때 `delete(record)` 후 `write(record)`를 호출했습니다. `BaseEqualityDeltaWriter`는 같은 writer 안에서 이미 insert한 키가 다시 오면 이전 행을 position delete로 지웁니다.

```
같은 put() 안: _oid=A  v1 → v2 → v3
mirror 테이블:  v3만 남음 (v1, v2는 같은 커밋 안에서 삭제)
스냅샷 이력:    v1, v2는 어느 스냅샷에도 보이지 않음
```

- mirror 테이블의 스냅샷 이력은 변경 이력이 아니라 **poll 배치 단위로 샘플링한 상태**입니다. 커밋 주기를 늘리면 샘플링 간격이 넓어질 뿐입니다.
- snapshot 커넥터는 `history.expire.max-snapshot-age-ms=86400000`(1일)으로 스냅샷을 지우도록 설정해 두었으므로, 스냅샷은 애초에 이력 저장소로 쓰이지 않았습니다.

### 변경 이력은 log 테이블이 행으로 보존합니다

`cdc_log_*`는 키에 변경 순서 값(`__source_ts_ms_ord`)을 넣어 변경 하나하나가 서로 다른 행이 되도록 설계했습니다. 커밋을 1분 단위로 묶든 10분 단위로 묶든 사라지는 변경이 없고, 스냅샷 만료나 컴팩션과도 무관합니다.

<div class="table-wrap" markdown="1">

| 테이블 | 목적 | 커밋을 묶으면 |
| --- | --- | --- |
| `cdc_mirror_*` | 최신 상태 | 스냅샷 간격이 넓어질 뿐 |
| `cdc_log_*` | 변경 이력 | <span class="pill ok">손실 없음</span> |

</div>

### 커밋을 묶을 때 주의할 점

- **메모리** writer를 오래 열어 두면 `insertedRowMap`이 커밋 전까지 모든 키를 메모리에 들고 있습니다. 시간 조건과 건수 조건을 함께 걸어야 합니다.
- **가시성 지연** 커밋 주기만큼 쿼리에 늦게 보입니다. 주기는 하위 소비자의 SLA에 맞춰 정해야 합니다.
- **offset 정합성** `preCommit()`에서 Iceberg 커밋에 성공한 offset만 반환해야 합니다.
- **키 유일성** `__source_ts_ms_ord`가 같은 `_oid` 안에서 유일해야 이력이 보장됩니다. 그런데 제가 만든 `ts_ms + ord` 계산은 같은 초 안에서 ord가 1000을 넘으면 값이 겹칩니다(버퍼 표본에서 실제로 발생, 같은 문서 안 충돌은 0건). 전환 후 배치에도 같은 계산이 남아 있어, [buffer sink 커넥터 + Spark 배치 적재 리뷰](/2026/10/15/buffer-writer-batch-review.html)에 순서 값을 다시 인코딩하는 수정안을 정리했습니다(미적용).
{: .items}

## 4. Databricks row-level concurrency와 Iceberg의 차이 {#databricks}

**당시 가정** Databricks가 발표한 row 단위 동시성 처리를 Iceberg 공통 스펙으로 보고, Iceberg 공식 스펙에서도 테이블 단위 커밋 제약이 풀렸을 것이라고 봤습니다.
{: .q}

**확인한 사실** Databricks의 row-level concurrency는 **Delta Lake 테이블 기능**입니다(DBR 14.3+, deletion vectors 활성화, 파티션 없는 테이블). 문서에 managed Iceberg 테이블에 적용된다는 내용은 없습니다. 그리고 Delta도 커밋은 테이블당 한 번에 하나입니다. `_delta_log`에 다음 버전 파일을 먼저 만든 쪽이 이깁니다.

<div class="table-wrap" markdown="1">

| 방식 | 경쟁에서 진 writer가 하는 일 |
| --- | --- |
| 기존 Delta (파일 단위) | 같은 **파일**을 건드렸으면 `ConcurrentAppendException` 같은 동시 수정 예외(`ConcurrentModificationException` 계열)로 실패. 충돌 여부는 격리 수준과 연산 종류에 따라 다름 |
| Delta + row-level concurrency | 같은 **행**이 아니면 deletion vector를 합쳐 재시도 성공 |
| Iceberg (OCC) | 검증 조건(파일, 파티션 단위)에 걸리지 않으면 재시도 성공 |

</div>

> **정리**
>
> row-level concurrency는 MERGE/UPDATE끼리 같은 파일을 건드려 생기는 **실패**를 줄이는 기능이지, 커밋 직렬화를 없애는 기능이 아닙니다. 제 커넥터는 데이터 충돌이 아니라 커밋 순번 경쟁이 문제였으므로, Delta로 옮겼어도 같은 증상이 났을 것입니다. 해법은 포맷과 상관없이 **커밋 횟수와 테이블당 커밋 주체 수를 줄이는 것**입니다.
{: .callout .info}

## 5. 대용량 실시간 적재 권장 방식 {#scale}

**당시 가정** 테이블 단위 커밋 직렬화가 있는 이상 Iceberg는 대량 데이터를 빠르게 적재하는 데 맞지 않는다고 봤습니다.
{: .q}

**확인한 사실** 커밋은 데이터를 쓰는 단계가 아니라, 이미 써 둔 파일 목록을 메타데이터에 등록하는 단계입니다. 그래서 커밋을 한 곳에서 하면 커밋 직렬화는 처리량이 아니라 **데이터가 반영되기까지의 최소 지연**을 정합니다. 여러 writer가 각자 자주 커밋하면 충돌 재시도와 메타데이터 재작성이 처리량을 직접 깎습니다.

```
[Kafka 파티션 1..N] → [writer 1..N: Parquet 병렬 쓰기]    ← 처리량 결정 (수평 확장)
                                   ↓ 파일 목록만 전달
                       [committer 1개: 1~5분마다 테이블당 1회 커밋]  ← 메타데이터만
```

- 커밋 한 번에 등록하는 파일 수와 행 수에는 커밋 주기에 따른 한도가 없습니다. 주기를 늘리면 한 번에 등록하는 양이 늘 뿐이고, writer를 늘리면 처리량이 늘고 커밋 횟수는 그대로입니다.
- 커밋 경합은 테이블 단위로만 일어나므로, 컬렉션별 테이블끼리는 커밋이 서로 기다리지 않습니다.
- 제가 만든 커넥터는 writer마다 각자 몇 초 간격으로 커밋하도록 되어 있어, 처리량이 커밋 경합에 묶였습니다.

### 병렬 writer + 단일 committer 구현체

<div class="table-wrap" markdown="1">

| 도구 | writer | committer | 커밋 주기 |
| --- | --- | --- | --- |
| Flink Iceberg Sink | 병렬 task | `IcebergFilesCommitter` (parallelism 1) | 체크포인트마다 |
| Iceberg Kafka Connect Sink (공식, 1.7+) | 각 task | coordinator 1개 (control topic) | `iceberg.control.commit.interval-ms`, 기본 5분 |
| Spark Structured Streaming | executor | driver | micro-batch마다 |

</div>

일반적인 운영값은 커밋 주기 1~5분입니다. 몇 초 단위로 줄이면 스냅샷과 작은 파일이 급증해 유지보수 비용이 커집니다.

> **공식 Kafka Connect Sink 도입 전 확인**
>
> 원본인 Tabular 버전은 upsert 모드를 명시적으로 지원했지만, Apache 버전은 기증 과정에서 upsert가 빠졌고 이 글을 쓸 때의 최신 문서에도 설정 키가 없습니다. 그래서 Apache 버전은 append 테이블에만 쓸 수 있습니다. 자세한 차이는 8장에 있습니다.
{: .callout .warn}

### 공식 Kafka Connect Sink 관련 링크

<div class="table-wrap" markdown="1">

| 구분 | 링크 | 설명 |
| --- | --- | --- |
| 공식 문서 (안정판) | [iceberg.apache.org/docs/latest/kafka-connect](https://iceberg.apache.org/docs/latest/kafka-connect/) | 최신 릴리스 기준 문서. 운영 도입 시 기준 |
| 공식 문서 (nightly) | [iceberg.apache.org/docs/nightly/kafka-connect](https://iceberg.apache.org/docs/nightly/kafka-connect/) | main 브랜치 기준 문서. 아직 릴리스되지 않은 변경이 포함될 수 있음 |
| **공식 소스 코드** | [apache/iceberg › kafka-connect](https://github.com/apache/iceberg/tree/main/kafka-connect) | 현재 관리되는 코드. `kafka-connect`, `kafka-connect-events`, `kafka-connect-transforms`, `kafka-connect-runtime`(배포용 패키지) 모듈로 구성 |
| 이전 저장소 (유지보수 중단) | [databricks/iceberg-kafka-connect](https://github.com/databricks/iceberg-kafka-connect) | Tabular가 만든 원본 커넥터(`io.tabular.iceberg.connect.*`). README에 "코드를 Apache Iceberg에 기증해 더 이상 유지보수하지 않는다"고 명시. 이전 주소는 `tabular-io/iceberg-kafka-connect` |

</div>

두 버전은 커넥터 클래스 이름(`org.apache.iceberg.connect.IcebergSinkConnector`와 `io.tabular.iceberg.connect.IcebergSinkConnector`)과 설정 키가 일부 다릅니다. 인터넷의 예제는 어느 버전 기준인지부터 가려서 봐야 합니다. 새로 도입한다면 Apache 버전을 기준으로 하는 것이 맞다고 판단했습니다.

### CDC(upsert) 권장 패턴

1. **Append 먼저, Merge는 나중에 (가장 일반적)** Kafka에서 변경 로그 테이블로 append하고 1~5분마다 커밋합니다. mirror 테이블은 Spark나 Databricks의 `MERGE INTO` 단일 job으로 5~15분마다 반영합니다.
2. **Flink upsert sink + 주기적 컴팩션** 분 단위 반영이 필요할 때 씁니다. equality delete가 쌓이므로 컴팩션이 필수입니다.
3. **테이블 유지보수 자동화** `rewrite_data_files`, `rewrite_position_delete_files`, `expire_snapshots`, `rewrite_manifests`. Glue와 S3 Tables의 자동 컴팩션이나 Databricks Predictive Optimization을 활용할 수 있습니다. 컴팩션도 커밋이므로 `partial-progress.enabled`를 켜고 실행 간격을 조율해야 합니다.
{: .items}

### 초 단위 반영이 필요하다면

Iceberg는 분 단위 준실시간 분석 저장소입니다. 초 단위 upsert 반영이 필요하면 다른 계층을 함께 검토해야 합니다. 제품마다 성숙도 차이가 커서 PoC로 검증하는 편이 낫습니다.

- **Apache Paimon**: LSM 트리 기반으로, Flink에서 primary key upsert를 고빈도로 처리하도록 설계됐습니다.
- **Apache Hudi 1.x**: MOR 테이블에서 여러 writer가 동시에 쓰는 non-blocking concurrency control을 지원합니다.
- **조회 계층 분리**: 최신 몇 분은 Kafka나 원본 DB에서, 그 이전은 Iceberg에서 읽습니다.

## 6. Iceberg 삭제 방식 비교 {#deletes}

upsert는 "기존 행 삭제 + 새 행 추가"이므로, 삭제를 어떤 방식으로 기록하느냐가 쓰기 속도, 읽기 속도, 운영 부담을 함께 결정합니다. Iceberg v2부터 지원하는 행 단위 삭제는 크게 Copy-on-Write와 Merge-on-Read로 나뉘고, Merge-on-Read는 다시 position delete와 equality delete로 나뉩니다.

```
Iceberg 행 단위 삭제
 ├── Copy-on-Write (CoW)  삭제 대상이 든 data 파일을 통째로 새로 씀
 └── Merge-on-Read (MoR)  원본은 두고 delete 파일만 기록, 조회 시 병합
      ├── Position delete  (파일 경로, 행 번호)로 기록   → v3: deletion vector
      └── Equality delete  (컬럼 값)으로 기록, 예: _oid = 'abc'
```

### Equality delete

- **동작**: 삭제할 행의 키 값만 equality delete 파일에 기록합니다. 대상 행이 어느 파일에 있는지 찾지 않습니다.
- **장점**: 사전 스캔이 없어 쓰기와 커밋 지연이 짧습니다. 스트리밍 CDC에 맞는 방식입니다.
- **단점**: 조회할 때 data 파일마다 해당 equality delete의 키 집합과 대조해야 해서 읽기 부하가 큽니다. 컴팩션으로 data 파일에 반영하기 전까지 비용이 계속 쌓입니다.
- **주요 사용처**: Flink upsert sink, Kafka Connect upsert 같은 실시간 CDC 적재. 제 커넥터가 쓴 방식입니다.

### Position delete

- **동작** 삭제할 행의 정확한 위치 `(file_path, row_position)`를 기록합니다.
- **장점** 조회 시 해당 파일의 특정 행만 건너뛰면 되므로 equality delete보다 읽기 성능 저하가 훨씬 적습니다.
- **단점** 기록 전에 대상 행이 어느 파일의 몇 번째 행인지 찾는 스캔이 필요합니다.
- **주요 사용처** Spark, Trino의 `MERGE`/`UPDATE`/`DELETE` (MoR 모드). 같은 writer가 방금 쓴 행을 다시 지울 때도 쓰입니다(제 커넥터의 배치 내 중복 처리).
{: .items}

### Copy-on-Write

- **동작**: 삭제 대상이 포함된 data 파일을 읽어, 대상 행을 뺀 새 파일로 다시 씁니다.
- **장점**: delete 파일이 없어 조회가 가장 빠릅니다.
- **단점**: 한 건만 바뀌어도 그 행이 든 파일 전체(수백 MB)를 다시 써서 쓰기 증폭이 큽니다. 업데이트가 여러 파일에 흩어지면 비용이 급격히 커집니다.
- **주요 사용처**: 읽기가 쓰기보다 압도적으로 많은 테이블, 물리적 즉시 삭제가 필요한 경우(GDPR 등).

### 비교

<div class="table-wrap" markdown="1">

| 항목 | Copy-on-Write | Position delete (MoR) | Equality delete (MoR) |
| --- | --- | --- | --- |
| 기록 대상 | 재작성한 data 파일 | `(파일 경로, 행 위치)` | 키 컬럼 값 |
| 쓰기 비용 | <span class="pill bad">높음</span> 파일 전체 재작성 | <span class="pill warn">보통</span> 사전 스캔 | <span class="pill ok">낮음</span> 값만 기록 |
| 읽기 비용 | <span class="pill ok">낮음</span> 병합 없음 | <span class="pill warn">보통</span> 위치 기반 필터 | <span class="pill bad">높음</span> 키 대조 |
| 사전 스캔 | 필요 | 필요 | 불필요 |
| 삭제 영향 범위 | 해당 파일 | 해당 파일의 특정 행 | 같은 파티션의 이전 data 파일 전체 |
| 컴팩션 부담 | 거의 없음 (delete 파일이 없음. 작은 파일 병합은 따로 필요) | 보통 (delete 파일 병합) | 큼 (영향 범위 전체 재작성) |
| v3에서의 변화 | 없음 | deletion vector로 대체, data 파일당 1개 | 그대로 유지 |
| 주요 워크로드 | 대규모 배치, 물리 삭제 | Spark/Trino 배치, 마이크로 배치 MERGE | Flink/Kafka Connect 실시간 CDC |

</div>

### 보충과 정정

- **equality delete의 범위는 "전체 파일"이 아니라 "같은 파티션의 이전 파일"입니다.** equality delete는 같은 파티션에서 자기보다 data sequence number가 낮은 data 파일에만 적용됩니다. 그래서 파티션이 없는 mirror 테이블에서는 사실상 테이블 전체가 대상이 되고, `bucket(_oid)` 같은 파티션을 두면 범위가 줄어듭니다. 7장의 bucket 파티션 제안이 이 원리를 이용합니다.
- **컴팩션은 delete를 position delete로 "변환"하지 않습니다.** `rewrite_data_files`는 data 파일에 delete를 반영해 delete가 없는 새 data 파일을 씁니다. 더 이상 가리킬 data 파일이 없는 delete 파일은 이후 `rewrite_position_delete_files`와 `expire_snapshots`로 정리됩니다.
- **v3의 deletion vector는 position delete만 대체합니다.** equality delete는 v3에서도 그대로이고, 커뮤니티는 v4에서 equality delete를 줄이는 방향을 논의하고 있습니다. 스트리밍 upsert를 계속 equality delete로 하면 v3로 올려도 이 부분의 비용은 같습니다.
- **"쓰기 비용이 낮다"는 커밋 1회 기준입니다.** 읽기와 컴팩션에서 나중에 치르는 비용까지 합치면, 업데이트가 많은 테이블에서는 equality delete가 가장 비싼 방식이 될 수 있습니다.
{: .items}

### 제 커넥터에 대입하면

delta writer의 `write()`가 upsert 모드에서 operation 종류와 상관없이 항상 `delete(record)`를 먼저 호출하도록 만들었습니다(8장 '운영 중 바꾼 것'의 create 이벤트 처리 변경). 그래서 신규 insert에도 equality delete 행이 하나씩 생겼습니다.

<div class="table-wrap" markdown="1">

| 테이블 | 당시 삭제 방식 | 돌아보면 |
| --- | --- | --- |
| `cdc_mirror_*` | equality delete + 배치 내 중복은 position delete | 최신 상태 유지에 필요했지만, 파티션이 없어 영향 범위가 테이블 전체였습니다 |
| `cdc_log_*` | equality delete (키에 `__source_ts_ms_ord` 포함) | 키가 매 변경마다 달라서 지울 대상이 거의 없었습니다. 재처리 시 중복 방지 역할만 하는, **대부분 불필요한 비용**이었습니다. |

</div>

> **log 테이블 개선 선택지**
>
> exactly-once 적재(공식 Iceberg Kafka Connect Sink 등)로 바꾸면 재처리 중복이 생기지 않으므로 log 테이블을 순수 append(`upsert=false`)로 둘 수 있습니다. at-least-once를 유지해야 한다면 append로 쓰고 조회나 MERGE 단계에서 `(_oid, __source_ts_ms_ord)`로 중복을 제거하는 방식이 equality delete보다 저렴합니다.
>
> 상태: 전환 후 log 테이블은 append(파티션 단위 덮어쓰기)로 적재하며 equality delete는 0입니다. 재처리 중복은 같은 입력이면 같은 이름으로 만들어지는 버퍼 파일과 `overwritePartitions`로 막았습니다.
{: .callout .info}

### 테이블 성격별 권장

<div class="table-wrap" markdown="1">

| 테이블 성격 | 권장 방식 |
| --- | --- |
| 변경 로그 (log) | append only. 삭제 기록 없음 |
| 최신 상태 (mirror), 분 단위 반영 필요 | 스트리밍 equality delete + `bucket` 파티션 + 1~2시간 증분 컴팩션 |
| 최신 상태 (mirror), 5~15분 지연 허용 | log 테이블에서 Spark `MERGE` (MoR position delete, v3라면 deletion vector) |
| 읽기가 압도적으로 많고 업데이트가 적은 차원 테이블 | Copy-on-Write `MERGE` |

</div>

## 7. 테이블 운영 최적화 {#ops}

**당시 가정** upsert로 삭제와 추가를 반복하며 매번 커밋해 파일이 늘어도, 주기적으로 최적화를 돌리면 감당할 수 있다고 봤습니다. 실제로는 최적화가 파일 증가를 따라가지 못했습니다.
{: .q}

**확인한 사실** 커밋을 줄이면 상당 부분 해결되지만 전부는 아닙니다. 파일 개수는 커밋 횟수에 비례해 줄어듭니다. 하지만 최적화 범위가 넓어지는 근본 원인은 equality delete가 파티션 없는 mirror 테이블 전체에 걸린다는 점이라, 구조도 함께 바꿔야 합니다.

### 파일이 폭증하고 최적화가 따라가지 못하는 이유

```
커밋 1회 × task × 파티션 마다:
  data 파일 ≥1 + equality delete 파일 ≥1 (+ position delete)
  + manifest + manifest list + metadata.json
```

- **equality delete의 적용 범위가 넓습니다.** 같은 파티션 안에서 자기보다 먼저 들어온 모든 data 파일에 적용됩니다. mirror 테이블은 파티션이 없으므로 테이블 전체가 대상입니다.
- **컴팩션이 매번 테이블 전체를 다시 씁니다.** equality delete는 적용 대상이 테이블 전체 파일이라, `rewrite_data_files`로 반영해 없애려면 전체 파일을 다시 써야 합니다. 그동안에도 커넥터는 몇 초마다 새 delete를 쌓았습니다.
- **컴팩션도 커밋이라 커넥터와 경합합니다.** 큰 컴팩션일수록 커밋 직전에 실패할 확률이 높습니다.
{: .items}

### 커밋을 줄이면 해결되는 것과 안 되는 것

<div class="table-wrap" markdown="1">

| 항목 | 커밋 묶기 효과 |
| --- | --- |
| data/delete/manifest/metadata 파일 개수 | <span class="pill ok">감소</span> 커밋 주기에 비례 (몇 초 → 5분이면 수십~수백 분의 1) |
| delete 행 수 | <span class="pill ok">감소</span> 같은 `_oid`의 연속 변경이 하나로 합쳐짐 |
| 컴팩션과 커넥터의 커밋 충돌 | <span class="pill ok">감소</span> 커넥터 커밋이 드물어짐 |
| equality delete가 테이블 전체에 걸리는 문제 | <span class="pill warn">해결 안 됨</span> |
| 업데이트가 테이블 전반에 흩어지는 문제 | <span class="pill warn">해결 안 됨</span> 데이터 특성 |

</div>

### 최적화 범위를 줄이는 구조 변경

**A. mirror 테이블에 bucket 파티션 추가** (커넥터를 유지하는 경우)

```sql
ALTER TABLE glue.lake_db.cdc_mirror_xxx
ADD PARTITION FIELD bucket(16, _oid);
```

- equality delete가 자기 bucket 안에서만 적용되어 영향 범위가 1/16로 줄어듭니다.
- 컴팩션을 bucket 단위로 나눠 병렬로, 부분적으로 실행할 수 있습니다.
- 기존 data 파일은 이전 스펙(파티션 없음)으로 남습니다. 파티션이 있는 equality delete는 같은 스펙·같은 파티션의 data 파일에만 적용되므로, 스펙을 바꾼 뒤 쓴 delete는 옛 파일의 행을 지우지 못하고 upsert 결과에 중복이 남습니다. 그래서 쓰기를 멈춘 상태에서 스펙을 바꾸고, 전체 `rewrite_data_files`로 기존 파일을 새 스펙으로 옮긴 뒤 쓰기를 다시 시작해야 합니다. 이 순서는 성능이 아니라 정합성 조건입니다.
- bucket 하나가 수백 MB~수 GB가 되도록 bucket 수를 정합니다.

**B. mirror 테이블에서 equality delete 없애기** (권장)

- log 테이블에 append하고 Spark `MERGE INTO`로 mirror에 반영하면, MERGE는 바꿀 행이 있는 파일과 위치를 조인으로 찾습니다. 그래서 merge-on-read 모드라면 equality delete 대신 **position delete**를 씁니다(copy-on-write 모드라면 그 파일을 다시 씁니다). 영향 범위가 특정 파일의 특정 행으로 좁혀집니다.
- **Iceberg v3의 deletion vector가 여기서 효과를 냅니다.** data 파일당 delete 정보가 하나(DV)로 유지되어 delete 파일이 끝없이 쌓이는 구조가 사라집니다.
- 읽기가 많고 업데이트가 적은 테이블은 copy-on-write(`write.merge.mode=copy-on-write`)도 선택지입니다. delete 파일이 생기지 않지만, 바뀐 행이 든 data 파일을 통째로 다시 쓰므로 업데이트가 많은 테이블에는 맞지 않습니다.

### 필요한 운영 작업과 실행 순서

<div class="table-wrap" markdown="1">

| 순서 | 작업 | 목적 |
| --- | --- | --- |
| 1 | `rewrite_data_files` | 작은 파일 병합, equality/position delete를 data 파일에 반영 |
| 2 | `rewrite_position_delete_files` | position delete 파일 병합, 무효가 된(dangling) delete 제거 |
| 3 | `rewrite_manifests` | manifest 병합으로 커밋과 쿼리 계획 속도 개선 |
| 4 | `expire_snapshots` | 오래된 스냅샷과 컴팩션으로 대체된 파일의 실제 삭제 |
| 5 | `remove_orphan_files` | 실패한 writer가 남긴 orphan 파일 정리 (당시 커넥터는 `abort()`가 없어 필요) |

</div>

> **컴팩션과 스냅샷 만료는 세트입니다**
>
> `expire_snapshots`를 하지 않으면 컴팩션을 해도 이전 파일이 S3에 그대로 남습니다.
{: .callout .warn}

테이블 속성도 함께 정리해야 했습니다. 당시 아래 속성은 snapshot 커넥터에만 설정되어 있었습니다.

```
write.metadata.delete-after-commit.enabled = true
write.metadata.previous-versions-max       = 50
write.target-file-size-bytes               = 268435456   # 256MB 전후
```

### 최적화 작업을 실행하는 권장 방식

핵심은 **"하루 한 번 크게"가 아니라 "자주, 작게, 바뀐 곳만"** 실행하는 것입니다.

```sql
-- 1) 바뀐 범위만, delete가 붙은 파일 위주로, 부분 커밋하면서
CALL glue.system.rewrite_data_files(
  table    => 'lake_db.cdc_mirror_xxx',
  strategy => 'binpack',
  -- where => '...',   -- bucket/일 파티션이 있으면 최근 변경 범위만 지정
  options  => map(
    'delete-file-threshold',              '2',
    'min-input-files',                    '5',
    'partial-progress.enabled',           'true',
    'partial-progress.max-commits',       '10',
    'max-concurrent-file-group-rewrites', '8',
    'max-file-group-size-bytes',          '10737418240'
  )
);

CALL glue.system.rewrite_position_delete_files(
  table   => 'lake_db.cdc_mirror_xxx',
  options => map('partial-progress.enabled', 'true')
);

CALL glue.system.rewrite_manifests('lake_db.cdc_mirror_xxx');

CALL glue.system.expire_snapshots(
  table       => 'lake_db.cdc_mirror_xxx',
  older_than  => current_timestamp() - INTERVAL 1 DAY,
  retain_last => 20
);

-- 주 1회 정도, 진행 중인 쓰기 보호를 위해 3일 이상 여유
CALL glue.system.remove_orphan_files(
  table      => 'lake_db.cdc_mirror_xxx',
  older_than => current_timestamp() - INTERVAL 3 DAYS
);
```

- **`partial-progress.enabled`는 필수입니다.** 큰 컴팩션을 여러 개의 작은 커밋으로 나누므로, 도중에 충돌이 나도 이미 끝난 그룹은 유지됩니다. 최적화가 파일 증가를 따라가지 못하던 상황을 완화하는 가장 직접적인 옵션입니다.
- **스트리밍 writer와의 충돌** 기본값 `use-starting-sequence-number=true` 덕분에 컴팩션 도중 들어온 equality delete는 새 파일에도 계속 적용되어 충돌하지 않습니다. 충돌은 컴팩션 대상 파일에 position delete가 새로 붙을 때 납니다. 제 커넥터의 position delete는 같은 배치에서 새로 쓴 파일만 가리켰으므로 충돌이 적은 편이었습니다.
- **주기** 커밋을 5분 단위로 묶었다면, 테이블별로 1~2시간마다 증분 컴팩션, 하루 1회 스냅샷 만료가 무난합니다. 테이블 크기가 아니라 **delete 파일 비율**을 보고 조정하는 편이 낫습니다.
- **실행 환경** 커넥터와 분리된 Spark job(EMR, Glue ETL, Databricks)으로 테이블별 병렬 실행합니다. AWS Glue Data Catalog의 자동 테이블 최적화를 쓰면 스케줄 관리 부담이 줄지만, MOR 테이블의 equality delete 처리 지원 범위는 이 글에서 검증하지 못했습니다. 도입한다면 먼저 검증할 항목입니다.
{: .items}

### 상태를 측정하는 쿼리

```sql
-- content: 0=data, 1=position delete, 2=equality delete
SELECT content, count(*) AS files,
       round(sum(file_size_in_bytes)/1024/1024) AS mb,
       round(avg(file_size_in_bytes)/1024/1024, 1) AS avg_mb
FROM glue.lake_db.cdc_mirror_xxx.files
GROUP BY content;

-- 시간대별 커밋 빈도
SELECT date_trunc('hour', committed_at) AS h, count(*) AS commits
FROM glue.lake_db.cdc_mirror_xxx.snapshots
GROUP BY 1 ORDER BY 1 DESC LIMIT 24;
```

equality delete 파일(content=2) 수가 data 파일 수에 가깝거나 더 많고 평균 파일 크기가 수 MB 이하라면, 당시 겪은 상황에 해당합니다.

### 단계별 조치

<div class="table-wrap" markdown="1">

| 단계 | 조치 | 효과 |
| --- | --- | --- |
| 1 | 커밋 묶기 (5분) | 파일 수 수십~수백 분의 1, 컴팩션 충돌 감소 |
| 2 | 증분 컴팩션 + `partial-progress` + 스냅샷 만료 세트 운영 | 감당 가능한 작업 단위로 분할 |
| 3 | mirror 테이블에 `bucket(_oid)` 파티션 추가 | equality delete 범위와 컴팩션 범위 축소 |
| 4 | mirror를 log 기반 `MERGE`로 전환하고 v3 적용 | equality delete 제거, delete 파일 누적 구조 해소 |

</div>

커넥터를 유지했다면 1~2단계부터 하고, 3~4단계는 테이블 규모와 업데이트 비율을 측정한 뒤 정하는 것이 맞다고 판단했습니다. 실제로는 4단계에 해당하는 구조 전환(log append + mirror `MERGE`)으로 바로 갔고, mirror는 copy-on-write `MERGE`로 적재해 equality delete를 없앴습니다. 1~3단계와 v3 적용은 하지 않았습니다(9장).

## 8. 공식 커넥터와의 차이 {#official}

**당시 가정** 개발을 시작할 당시 MongoDB 이벤트와 사내 이벤트 모델을 처리할 수 있는 공식 커넥터가 없다고 판단해, 직접 구현하기로 했습니다. 출발점으로는 getindata 커넥터를 골랐습니다.
{: .q}

**확인한 사실** 당시 판단은 맞았지만, 출발점의 커밋 모델까지 함께 가져온 것이 이후 커밋 경합의 원인이 되었습니다. 저는 [getindata/kafka-connect-iceberg-sink](https://github.com/getindata/kafka-connect-iceberg-sink)를 참고해 커넥터를 만들었습니다. 설정 키(`upsert`, `upsert.keep-deletes`, `upsert.op-column`, `allow-field-addition`, `table.*`, `iceberg.partition.*`)와 "`put()`마다 테이블별로 커밋하는 구조"가 여기서 왔습니다. 공식 커넥터는 이와 다른 계보로, Tabular가 만든 커넥터가 Databricks 저장소를 거쳐 Apache Iceberg에 기증된 것입니다.

### 구현 당시의 선택지

<div class="table-wrap" markdown="1">

| 시점 | 일 |
| --- | --- |
| 2022-03 | getindata 커넥터 공개. Debezium 이벤트를 받아 `put()`마다 커밋하는 구조 |
| 2023-05 | Tabular 커넥터 0.1.0 공개. upsert 모드는 처음부터 있음 |
| **2023-08-31** | **자체 커넥터 개발 시작** (Iceberg 1.2.1, getindata 참고) |
| 2023-09-19 | Tabular에 CDC/upsert용 ID 컬럼 설정 추가 (0.4.x → 0.5) |
| 2023-11 ~ 12 | 자체 커넥터 운영 대응: create에도 delete 선행, 테이블별 병렬 처리 시도 후 원복 |
| 2024-01 | 자체 커넥터의 Iceberg 라이브러리를 1.2.1에서 1.4.3으로 올림(Spark runtime 3.3 → 3.5) |
| 2024-04-23 | Tabular에 MongoDB Debezium SMT가 처음 추가됨 |
| 2024-04 ~ 06 | 자체 buffer sink 커넥터 + Spark 배치로 전환. 이때 공식 커넥터는 조사하지 않음 |
| 2024-11 | Apache Iceberg 1.7.0에 Kafka Connect Sink 포함. **upsert는 빠짐** |
| 2024-12-26 | 조직 결정에 따라 적재 시스템 전체 운영 종료. 분석 요구 사항이 준비되지 않아 적재가 아직 필요 없다는 판단 |
| 2026-08 | 기증 전에 있던 upsert 기능을 Apache 버전에 되살리자는 이슈([#17542](https://github.com/apache/iceberg/issues/17542))가 올라옴. 이 글을 고친 시점에 아직 열려 있음 |

</div>

개발을 시작할 때 Tabular 커넥터는 나온 지 3개월 된 0.4.x였고, MongoDB 이벤트를 해석하는 기능이 없었습니다. Apache 버전은 아직 없었습니다.

### 세 커넥터 비교

<div class="table-wrap" markdown="1">

| 항목 | 자체 커넥터 | Tabular (`io.tabular.*`) | Apache (`org.apache.iceberg.connect.*`) |
| --- | --- | --- | --- |
| 커밋 주체 | <span class="pill bad">task마다</span> `put()`마다 테이블별 `rowDelta.commit()` | <span class="pill ok">테이블당 1</span> coordinator가 control topic으로 모아 커밋 | Tabular와 같음. `commit.interval-ms` 기본 5분 |
| 전달 보장 | at-least-once. upsert라 재처리해도 결과가 같음 | exactly-once (KIP-447) | 같음 |
| upsert | 항상 delete 후 write | `upsert-mode-enabled`, `cdc-field` | <span class="pill bad">없음</span> 설정 키가 없음 |
| 삭제 이벤트 | `upsert.keep-deletes=true`면 행을 지우지 않고 `__op=d`로 남김 | 행을 삭제 | 해당 없음 |
| MongoDB 이벤트 | Extended JSON 문자열인 `after`를 직접 파싱. `updateDescription` 유무로 UPDATE와 REPLACE 구분 | 2024-04 이전에는 없음 | `MongoDebeziumTransform` (Experimental) |
| 변경 메타데이터 | `__updated_fields`, `__removed_fields`, `__source_ts_ms_ord`, `__event_ts_ms`, `__kafka_ts_ms` | `_cdc.op`, `_cdc.ts`, `_cdc.source` 등 | 같음 |
| 작업 코드 | 자체 이벤트 모델의 작업 코드에 맞춤 | Debezium의 c/u/d | 같음 |
| 테이블 결정 | 테이블 이름 규칙 설정(`{database}_{table}`), 컬렉션 include/exclude 목록 | `route-regex` 또는 `route-field` | 같음 |
| 필드명 | snake_case로 변환 | 원래 이름 그대로 | 같음 |
| 스키마 진화 | 레코드마다 비교. 한 배치 안의 문서 스키마가 제각각이라 스키마별로 묶지 않음 | `evolve-schema-enabled` | 같음 |
| 변환 실패 | 설정으로 건너뛸 수 있음 | 확인 못 함 | 확인 못 함 |
| 운영 요소 | 커넥터만 있으면 됨 | control topic, 별도 consumer group | 같음 |

</div>

### 직접 구현한 이유

1. **MongoDB 이벤트를 처리할 수 있는 공식 커넥터가 없었습니다.** 원본 이벤트의 `after`는 MongoDB Extended JSON 문자열이고, Kafka 키인 `_id`도 JSON 문자열입니다. getindata와 Tabular 모두 Debezium의 관계형 DB 이벤트 형식을 기준으로 만들어져, 이 형식을 해석하지 못했습니다. Tabular에 Mongo용 SMT가 생긴 것은 자체 커넥터를 이미 운영하던 때입니다(아래 연표).
2. **변환 규칙을 사내 데이터 모델에 맞췄습니다.** REPLACE 구분, 자체 이벤트 모델의 작업 코드, `__updated_fields`/`__removed_fields`, soft delete, snake_case 변환이 그렇습니다. 지금 공식 SMT로도 대부분 만들 수 없습니다. 실제로 이벤트 변환기가 전체 코드의 약 4분의 1로, 모듈 가운데 가장 큽니다.
3. **upsert가 필요했는데, 공식 커넥터는 아직 초기였습니다.** 당시 Tabular 커넥터는 0.x였습니다. Apache 버전은 지금도 upsert를 지원하지 않습니다.
4. **참고한 구현이 getindata였습니다.** 그래서 coordinator 없이 `put()`마다 커밋하는 구조도 함께 가져왔습니다. 이 글에서 다룬 커밋 경합은 공식 커넥터를 쓰지 않아서 생긴 것이라기보다, 제가 **출발점으로 삼은 코드의 커밋 모델**을 그대로 둔 데서 생겼습니다.
{: .items}

### 운영 중 바꾼 것

<div class="findings" markdown="1">

<div class="finding" markdown="1">

### <span class="id">R1</span> create 이벤트에도 delete 선행

delta writer
{: .where}

- **배경** 처음에는 create 이벤트면 기존 데이터가 없다고 보고 delete 없이 write만 했습니다. 그런데 Kafka offset을 되돌려 이벤트를 다시 처리하면, 이미 적재한 create 이벤트가 다시 들어옵니다. 그래서 upsert가 필요한 경우 create에도 같은 키로 delete를 먼저 하도록 바꿨습니다.
- **돌아보면** at-least-once 구조에서 재처리 결과를 같게 만들려는 판단은 맞았습니다. 다만 그 대가로 모든 신규 행에 equality delete가 하나씩 붙게 되었고, 6장에서 다룬 log 테이블의 불필요한 비용이 여기서 생겼습니다.
- **공식 커넥터라면** exactly-once라 재처리 중복이 생기지 않으므로 append 테이블에는 이 delete가 필요 없습니다. at-least-once를 유지한다면 log 테이블은 `upsert=false`로 두고 조회나 MERGE 단계에서 `(_oid, __source_ts_ms_ord)`로 중복을 제거하는 편이 저렴합니다.
{: .items}

</div>

<div class="finding" markdown="1">

### <span class="id">R2</span> 테이블별 병렬 처리 시도 후 원복

sink task · 테이블별 write worker (원복으로 삭제됨)
{: .where}

- **배경** 한 배치에 여러 테이블의 이벤트가 오면 테이블을 하나씩 차례로 처리했습니다. 처리 시간을 줄이려고 테이블마다 스레드로 병렬 처리하는 로직을 넣었지만, 병렬 처리 때문에 오히려 에러가 늘어 원래대로 되돌렸습니다.
- **돌아보면** 테이블이 다르면 커밋이 완전히 병렬이므로(2장), 방향 자체는 맞았습니다. 하지만 느렸던 핵심 원인은 **같은 테이블**에 여러 task와 커넥터가 몇 초마다 커밋을 다투는 것이었습니다. 한 task 안에서 테이블을 나눠 병렬로 처리해도 이 경합은 줄어들지 않았습니다.
- **공식 커넥터라면** 같은 아이디어를 coordinator 한 곳에서 구현합니다. 테이블당 커밋은 coordinator 하나만 하고, 여러 테이블의 커밋을 `iceberg.control.commit.threads`(기본 코어 수 × 2)로 병렬 처리합니다. 테이블 간 병렬은 살리고 테이블 내 경합은 없애는 구조입니다.
{: .items}

</div>

</div>

### 지금 공식 커넥터로 옮긴다면

<div class="table-wrap" markdown="1">

| 테이블 | 공식 커넥터 적용 | 남는 작업 |
| --- | --- | --- |
| `cdc_log_*` | <span class="pill ok">가능</span> Apache 버전으로 append. exactly-once라 equality delete가 필요 없음 | `MongoDebeziumTransform`은 Experimental. 사내 메타데이터 필드, REPLACE 구분, snake_case 변환은 직접 만든 SMT로 옮겨야 함 |
| `cdc_mirror_*` | <span class="pill bad">어려움</span> Apache 버전에 upsert가 없음 | log 테이블에서 주기적으로 `MERGE`하는 job으로 전환 (9장). Tabular 포크는 유지보수가 끊겼고, 같은 커밋 안에서 equality delete가 이전 행을 지우지 못해 중복 행이 생기는 문제([토스 Iceberg CDC 사례 비교](/2026/10/20/toss-iceberg-cdc-compare.html))를 직접 막아야 함 |

</div>

> **정리**
>
> 제가 직접 구현하기로 한 것은 공식 커넥터가 있는데도 고르지 않아서가 아니라, 개발을 시작할 당시 MongoDB와 사내 이벤트 모델을 처리할 수 있는 공식 커넥터가 없었기 때문입니다. 다만 getindata의 커밋 모델을 함께 가져오면서, 공식 커넥터의 핵심인 **테이블당 단일 committer**는 빠졌습니다. 지금 옮긴다면 변환 로직은 SMT로 살리고 커밋은 공식 커넥터에 맡기는 방식이 됩니다.
>
> 실제로는 공식 커넥터로 옮기지 않았습니다. 테이블당 단일 committer라는 핵심만 가져와, buffer sink 커넥터 + Spark 배치 구조(배치 job 1개가 테이블당 커밋)로 전환했습니다(9장). 이때 공식 커넥터를 따로 조사하지는 않았습니다. 당시 Tabular 커넥터에는 이미 coordinator와 upsert가 있었으므로, 먼저 조사했다면 자체 개발 범위를 줄일 수 있었습니다.
{: .callout .info}

## 9. 이 프로젝트 적용안 {#plan}

아래 다섯 단계는 커넥터를 유지한다는 전제에서 정리한 적용안입니다. 실제로는 커넥터를 단계별로 고치는 대신 중장기안인 적재 구조 전환을 먼저 택해, buffer sink 커넥터 + Spark 배치 구조로 옮겼습니다. 전환한 구조와 그 검토는 [buffer sink 커넥터 + Spark 배치 적재 리뷰](/2026/10/15/buffer-writer-batch-review.html)에 있습니다. 각 단계 끝에 실제 상태를 적었습니다.

<div class="steps" markdown="1">

<div class="step" markdown="1">

<span class="when">단기</span>

### 커밋 묶기

`put()`은 쓰기만 하고 `preCommit()`에서 1~5분 또는 N건마다 테이블당 1회 커밋하는 안이었습니다. 테이블 캐시와 `refresh()`를 쓰고 스키마 비교는 배치 단위로 합니다.

상태: 구조 전환으로 대체했습니다. 커넥터는 S3 버퍼 파일만 쓰고, Iceberg 커밋은 배치 job이 10분 윈도우마다 테이블당 1회 합니다. 새 컬럼이 생긴 윈도우는 `ALTER TABLE`로 1회 더 합니다.

</div>

<div class="step" markdown="1">

<span class="when">단기</span>

### writer 분리

major mirror 테이블에 같이 쓰는 snapshot 커넥터와 upsert-major 커넥터를 시간 또는 대상 테이블로 분리하는 안이었습니다.

상태: 구조 전환으로 해소했습니다. 테이블당 커밋 주체가 최대 8개 task에서 배치 job 1개(이전 실행이 끝나기 전에는 다음 실행을 시작하지 않는 CronJob 설정)가 되었습니다.

</div>

<div class="step" markdown="1">

<span class="when">단기</span>

### 증분 유지보수

`partial-progress`를 켠 증분 컴팩션을 1~2시간마다, 스냅샷 만료를 하루 1회 실행하는 안이었습니다. 7장 참고.

상태: 적용하지 않았습니다. 전환으로 equality delete가 없어져 7장에서 다룬 컴팩션 부담의 주원인은 사라졌습니다. 다만 파티션 없는 copy-on-write mirror와 10분 단위 log 파티션은 배치 적재 리뷰에서 새 개선 항목으로 정리했고, 아직 적용 전입니다.

</div>

<div class="step" markdown="1">

<span class="when">중장기</span>

### 적재 구조 전환

log 테이블은 공식 Iceberg Kafka Connect Sink 또는 Flink로 append합니다. mirror 테이블은 log 테이블에서 주기적으로 `MERGE`하는 단일 job으로 바꾸고 v3를 적용하는 안이었습니다.

상태: 방향은 실현했고, 구현은 다르게 갔습니다. log는 append, mirror는 log에서 `MERGE`하는 단일 배치 job이라는 구조는 그대로입니다. 다만 공식 Sink나 Flink 대신 직접 만든 buffer sink 커넥터와 Spark 배치를 썼고, mirror는 deletion vector 대신 copy-on-write `MERGE`로 적재합니다.

</div>

<div class="step" markdown="1">

<span class="when">중기</span>

### bucket 파티션

커넥터 upsert를 유지하는 동안에는 mirror 테이블에 `bucket(_oid)` 파티션을 추가해 equality delete 범위를 줄이는 안이었습니다.

상태: 적용하지 않았습니다. 커넥터 upsert를 유지하지 않게 되어 전제가 사라졌고, mirror 테이블은 지금도 파티션이 없습니다.

</div>

</div>

전환의 대가로 반영 지연은 수 초에서 최대 15~25분(윈도우 10분 + 대기 5분 + 실행 시간)으로 늘었습니다. 이 상한은 모든 파티션에 이벤트가 꾸준히 들어온다는 전제의 값입니다. 하위 소비자에게 이보다 짧은 반영 지연이 필요해지면, Iceberg 단독으로 갈지 5장의 실시간 계층을 함께 둘지를 다시 정해야 합니다.

## 10. 성과와 기대 효과 {#outcome}

### 기존 구현의 성과

<div class="table-wrap" markdown="1">

| 구분 | 성과 |
| --- | --- |
| 파이프라인 구축 | MongoDB CDC 이벤트를 Kafka에서 Iceberg(Glue Catalog)로 적재하는 Kafka Connect sink를 직접 설계·개발해 운영. 커넥터 4종으로 컬렉션별 mirror 테이블과 log 테이블을 함께 유지 |
| 테이블 설계 | 최신 상태(`cdc_mirror_*`)와 변경 이력(`cdc_log_*`)을 나눔. log 테이블 키에 `__source_ts_ms_ord`를 넣어, 커밋 주기와 상관없이 변경 하나하나를 행으로 보존하는 구조 |
| 반영 지연 | 몇 초마다 커밋해 데이터 레이크에 반영하도록 설계. 경합으로 늘어난 실제 지연은 기록이 없음 |
| 정합성 | 같은 배치 안의 중복 키를 position delete로 정확히 처리. 실패 시 offset 커밋을 막아 at-least-once를 보장하고, upsert라 재처리해도 결과가 같음 |
| 운영 편의 | 새 필드가 들어오면 테이블 스키마를 자동으로 확장 |

</div>

### 구조 전환으로 실현한 것

커넥터를 고치는 대신 buffer sink 커넥터 + Spark 배치 구조로 전환한 결과입니다. 값은 [buffer sink 커넥터 + Spark 배치 적재 리뷰](/2026/10/15/buffer-writer-batch-review.html) 2장과 8장에 있습니다.

<div class="table-wrap" markdown="1">

| 무엇이 바뀌었나 | 이전 (본인이 만든 upsert 커넥터) | 전환 후 (buffer + Spark 배치) |
| --- | --- | --- |
| 테이블당 커밋 주체 | 최대 8개 task | 배치 job 1개 |
| 커밋 빈도 | 몇 초마다 | 10분 윈도우마다 테이블당 1회 (새 컬럼이 생기면 1회 추가) |
| equality delete | 레코드마다 | 0 (log는 append, mirror는 copy-on-write `MERGE`) |
| 재처리 | upsert 멱등성에 의존 | 같은 입력이면 같은 파일명 + 파티션 덮어쓰기로 멱등 |
| 원본 보존 | 없음 | S3 버퍼에 원본 이벤트를 Parquet로 보관 |
| 반영 지연 | 커밋 주기 몇 초 (실제 지연 기록 없음) | 최대 15~25분 |

</div>

### 개선안별 상태

'적용 후 (예상)'은 커넥터를 유지한다는 전제에서 운영 설정과 코드로 계산한 예상치이고, '상태'는 실제로 일어난 일입니다.

<div class="table-wrap" markdown="1">

| 개선 작업 | 무엇이 바뀌나 | 이전 | 적용 후 (예상) | 상태 | 근거 |
| --- | --- | --- | --- | --- | --- |
| **커밋을 1~5분 단위로 묶고, 테이블당 한 곳에서만 커밋** | major mirror 테이블당 커밋 | 몇 초마다, writer 최대 8개가 경합 | 1~5분에 1회, 1곳 | <span class="pill ok">전환으로 실현</span> 10분 윈도우마다 1회, 배치 job 1개 | 5장 |
| | 커밋 재시도와 backoff | 상시 발생 | 거의 없음 (경쟁 주체가 하나) | <span class="pill ok">전환으로 실현</span> 커밋 주체가 하나가 됨 | 2장 |
| | 처리량 | 커밋 경합에 묶임 | writer 수에 비례해 늘어남 | 실측값 없음 | 5장 |
| | data·delete·manifest·metadata 파일 수 | 커밋마다 생성 | 수십~수백 분의 1 | 커밋 횟수는 줄었고, 파일 수 실측값은 없음 | 7장 |
| **테이블을 캐시하고 커밋할 때만 `refresh()`** | Glue GetTable과 metadata.json 읽기 | `put()`마다 | 커밋 주기마다 | 해당 없음. 커넥터가 Iceberg에 직접 쓰지 않게 됨 | 1장 |
| **log 테이블을 upsert에서 append로 전환** | log 테이블 equality delete | 레코드마다 1행 | 0 | <span class="pill ok">전환으로 실현</span> 0 | 6장 |
| **mirror 테이블에 `bucket(16, _oid)` 파티션 추가** | equality delete와 컴팩션 범위 | 테이블 전체 | 1/16 | <span class="pill warn">미적용</span> mirror는 파티션 없음 | 7장 |
| **컴팩션을 증분으로 나눠 자주 실행** (`partial-progress`) | 최적화 작업 | 테이블 전체를 한 번에 다시 쓰다 커밋 직전에 실패 | 작은 커밋 여러 번. 실패해도 끝난 그룹은 유지 | <span class="pill warn">미적용</span> | 7장 |
| **mirror를 log 기반 `MERGE`로 바꾸고 v3 적용** | mirror delete 파일 | 계속 누적 | data 파일당 deletion vector 1개 | <span class="pill warn">부분 실현</span> `MERGE` 전환은 했고, deletion vector 대신 copy-on-write라 delete 파일이 생기지 않음 | 7장 |

</div>

> **대가로 내준 것**
>
> 반영 지연: 커넥터를 유지하며 커밋을 묶는 안에서는 수 초 → 1~5분으로 예상했습니다. 실제 전환 후에는 **최대 15~25분**(윈도우 10분 + 대기 5분 + 실행 시간)입니다. (5장, 배치 적재 리뷰 2장)
{: .callout .warn}

> **측정 방법**
>
> 7장의 `files`, `snapshots` 메타데이터 쿼리로 delete 파일 비율, 평균 파일 크기, 시간당 커밋 수를 비교할 수 있습니다. 적재 시스템 운영을 종료해 전환 전후 실측값은 지금 확인할 수 없습니다. 위 표에서 "실측값 없음"인 칸은 같은 구조를 다시 운영할 때 이 쿼리로 먼저 채울 항목입니다.
{: .callout .info}

* * *

## 11. 참고 자료 {#refs}

- [Apache Iceberg: Kafka Connect (latest)](https://iceberg.apache.org/docs/latest/kafka-connect/) · [nightly](https://iceberg.apache.org/docs/nightly/kafka-connect/)
- [apache/iceberg: kafka-connect 소스 (공식, 현재 관리)](https://github.com/apache/iceberg/tree/main/kafka-connect)
- [Wikipedia: Optimistic concurrency control](https://en.wikipedia.org/wiki/Optimistic_concurrency_control)
- [Apache Iceberg: Reliability (optimistic concurrency)](https://iceberg.apache.org/docs/1.7.1/reliability)
- [AWS: Manage concurrent write conflicts in Apache Iceberg on the Glue Data Catalog](https://aws.amazon.com/blogs/big-data/manage-concurrent-write-conflicts-in-apache-iceberg-on-the-aws-glue-data-catalog)
- [Databricks: Row-level concurrency](https://docs.databricks.com/aws/en/optimizations/isolation/row-level-concurrency)
- [Databricks: Deep dive on row-level concurrency](https://databricks.com/blog/deep-dive-how-row-level-concurrency-works-out-box)
- [Databricks: Apache Iceberg v3 public preview](https://www.databricks.com/blog/next-era-open-lakehouse-apache-icebergtm-v3-public-preview-databricks)
- [AWS: Working with Apache Iceberg V3](https://docs.aws.amazon.com/AmazonS3/latest/userguide/working-with-apache-iceberg-v3.html)
- [Apache Iceberg Spec: Row-level Deletes](https://iceberg.apache.org/spec/#row-level-deletes)
- [Apache Iceberg: Spark Procedures (유지보수 프로시저)](https://iceberg.apache.org/docs/latest/spark-procedures/)
- [Apache Iceberg: Maintenance](https://iceberg.apache.org/docs/latest/maintenance/)
- [databricks/iceberg-kafka-connect](https://github.com/databricks/iceberg-kafka-connect) (구 tabular-io, 유지보수 중단)
- [getindata/kafka-connect-iceberg-sink](https://github.com/getindata/kafka-connect-iceberg-sink) (자체 커넥터가 참고한 구현, archived)
- [apache/iceberg#17542: Kafka Connect upsert/delete 지원 복원](https://github.com/apache/iceberg/issues/17542) · [#15046: Apache 버전 upsert 중복 문의](https://github.com/apache/iceberg/issues/15046)
- [Why Iceberg V4 wants to retire equality deletes](https://datalakehousehub.com/blog/equality-deletes-iceberg-v4)
- [Surviving commit conflicts when dozens of writers hit the same Iceberg table](https://datalakehousehub.com/blog/iceberg-concurrent-commits-agents)
