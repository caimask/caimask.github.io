---
layout: post
title: buffer sink 커넥터 + Spark 배치 적재 리뷰
tags: [Iceberg, Kafka Connect, Spark]
author: caimask
---

제가 만든 Iceberg sink 커넥터의 커밋 경합을 피하려고 새로 설계·개발해 전환한 적재 구조를 돌아본 회고입니다. [Iceberg 커밋 경합 리뷰](/2026/10/08/iceberg-commit-conflict-review.html)(이하 앞 문서)의 후속편입니다.

- **구조**: 이벤트를 10분 단위 Parquet 파일로 S3에 버퍼링하고, Spark 배치로 Iceberg log/mirror 테이블에 적재합니다.
- **다룬 것**: 전환으로 얻은 결과, 사후 검토에서 찾은 결함과 각각의 개선 방향
- **현재**: 분석 요구 사항이 준비되지 않은 상태에서 적재 시스템을 계속 운영할 필요는 없다는 조직 결정에 따라, 이 구조를 포함한 적재 시스템 전체의 운영을 종료했습니다. 그래서 아래 개선안은 운영 중인 시스템에 적용할 계획이 아니라, 같은 구조를 다시 만들 때 먼저 고칠 항목입니다.

작성 2026-10-15 · 기간 2024-04 ~ 2024-12, 회고 2026-10 · 역할: buffer sink 커넥터(`buffer_writer`)와 Spark 배치(`batch-writer`) 설계·개발, 커넥터 구조에서의 전환, 적재 시스템 운영 종료 · Parquet 1.13.1 · PySpark 3.5.0 · Kyuubi
{: .meta}

작업 기록입니다. 무엇을 했는지는 한 페이지 요약인 사례에 있습니다: [CDC 이벤트를 Iceberg에 적재하는 파이프라인](/portfolio/cdc-iceberg-ingestion)
{: .meta}

<div class="summary" markdown="1">

## 요약 {#tldr}

1. **전환은 목표를 달성했습니다.** 테이블당 커밋 주체가 최대 8개 task에서 배치 job 하나로 줄었고, 커밋은 10분 윈도우마다 테이블당 1회(새 컬럼이 생기면 1회 추가)로 줄었습니다. 삭제 표시 파일(equality delete)도 없어졌습니다. 앞 문서에서 정리한 "append 먼저, merge는 나중에" 패턴을 그대로 옮긴 구조입니다.
2. **사후 검토에서 찾은 가장 큰 위험은 buffer sink 커넥터가 쓴 파일을 배치가 가져가는 지점입니다.** 배치가 파일이 다 올라왔는지 확인하지 않고, 현재 시각이 윈도우 끝을 지나면 윈도우가 끝났다고 보고 처리한 뒤, 어느 윈도우까지 처리했는지 적어 두는 checkpoint를 갱신하도록 만들었습니다. 그런데 버퍼 파일은 "다음 윈도우의 레코드가 도착해야" 완성되고, 지연된 이벤트는 이미 처리된 과거 윈도우 경로에 나중에 쓰입니다. 이렇게 늦게 도착한 파일은 다시 처리되지 않아 Iceberg에서 누락될 수 있습니다.
3. **정합성 결함 세 가지를 찾았고, 각각의 수정안을 정리했습니다(미적용).**
   - mirror `MERGE`의 원본을 고르는 쿼리가 컬럼별 `max`를 따로 구해서, 일부 변경이 반영되지 않을 수 있습니다.
   - 변경 순서 값(`__source_ts_ms_ord`)을 '초 단위 시각(ms) + 같은 초 안의 순번(ord)'으로 계산해서, 순번이 1000을 넘으면 순서가 뒤바뀌거나 값이 겹칩니다. 전환 전 Iceberg sink 커넥터에도 같은 계산이 있습니다.
   - buffer sink 커넥터는 레코드 타임스탬프의 순서가 뒤바뀌면 아직 S3에 올리지 않은 레코드의 offset까지 커밋합니다.
4. **시간이 갈수록 느려지는 구조도 찾았습니다(미적용).**
   - mirror `MERGE`가 log 테이블 전체를 스캔합니다.
   - mirror를 파티션 없는 copy-on-write 테이블로 만들어서, 바뀐 행이 든 파일을 매번 다시 씁니다.
   - log 테이블 파티션을 10분 단위로 잡아서 1년이면 5만 개를 넘습니다.

</div>

<div class="toc" markdown="1">

### 목차

1. [전환된 구조](#flow)
2. [전환 방향 평가](#eval)
3. [핵심 위험: 윈도우 완료 판단](#handoff)
4. [buffer sink 커넥터 검토](#buffer)
5. [Spark 배치 검토](#batch)
6. [개선안과 코드 예시](#fix)
7. [우선순위](#plan)
8. [성과와 기대 효과](#outcome)
9. [참고](#refs)

</div>

## 1. 전환된 구조 {#flow}

```
Kafka <cdc-topic>
  │  buffer sink 커넥터 (prod: tasks 5, rotate.mode=record, rotate.interval.ms=600000)
  │  Kafka 레코드 timestamp 기준 10분 윈도우 × Kafka 파티션마다 파일 1개
  ▼
S3 buffer/{topic}/{yyyyMMddHHmm}/{topic}+{partition}+{windowStartMs}.gz.parquet
  │  CronJob "5/10 * * * *" → Kyuubi spark-submit → 배치 모니터 폴링
  ▼
배치 진입점  checkpoint 읽기 → 다음 윈도우 경로 읽기 → Python RDD 변환 → 테이블별 병렬 처리
  ├─ log 테이블:    overwritePartitions(__p_id = 윈도우)          커밋 1
  └─ mirror 테이블: MERGE INTO … USING (log 중 윈도우의 키별 최신)  커밋 1
  → checkpoint 쓰기 (S3 json)
```

운영 설정 기준입니다. dev 기본값은 1시간 윈도우(`%Y%m%d%H`, `3600000`)이고, prod buffer sink 커넥터는 10분(`YYYYMMddHHmm`, `600000`)입니다. 배치의 prod 값은 별도 배포 저장소에서 관리합니다. 두 설정의 윈도우 단위와 포맷은 반드시 같아야 합니다.

### 한 윈도우의 규모 (표본)

운영 중 버퍼에 남은 10분 윈도우 하나(자정 시간대)를 표본으로 계산한 값입니다. 시간대에 따라 달라질 수 있습니다.

<div class="table-wrap" markdown="1">

| 항목 | 값 |
| --- | --- |
| 버퍼 파일 | Kafka 파티션 10개 × 파일 1개, gzip Parquet 합계 34.7MB |
| 이벤트 | 432,669건. 평균 초당 약 720건, 분당 2.5만 ~ 5.1만 건 |
| 종류 | 수정 98.6%, 생성 1.4%, 삭제 0 |
| 컬렉션 | 적재 대상 16개 중 13개에 이벤트. 재고 컬렉션 4개가 각 약 10.8만 건으로 전체의 99.6% |
| mirror에 반영할 키 | 278,739개. 같은 키가 윈도우 안에서 여러 번 바뀌어, 이벤트 43만 건이 키 약 28만 개로 줄어 `MERGE` 대상이 됨 |

</div>

## 2. 전환 방향 평가 {#eval}

<div class="table-wrap" markdown="1">

| 항목 | 이전: Iceberg sink 커넥터 | 전환 후: buffer + Spark 배치 |
| --- | --- | --- |
| 테이블당 커밋 주체 | 최대 8개 task | <span class="pill ok">1</span> 배치 job (이전 실행이 끝나기 전에는 다음 실행을 시작하지 않는 CronJob 설정) |
| 커밋 빈도 | 몇 초마다 | <span class="pill ok">10분마다</span> 윈도우마다 테이블당 1회(log는 `overwritePartitions`, mirror는 `MERGE`). 새 컬럼이 생긴 윈도우는 `ALTER TABLE`로 1회 추가. 밀린 윈도우를 따라잡을 때는 처리한 윈도우 수만큼 |
| 삭제 방식 | equality delete | <span class="pill ok">없음</span> log는 append, mirror는 CoW `MERGE` |
| 재처리 멱등성 | upsert에 의존 | <span class="pill ok">양호</span> 파일명 고정 + OVERWRITE, log는 파티션 단위 덮어쓰기 |
| 반영 지연 | 수 초 | <span class="pill warn">최대 15~25분</span> 윈도우 10분 + 대기 5분 + 실행 시간. 윈도우 처음에 들어온 이벤트 기준이고, 윈도우 끝에 들어온 이벤트는 대기 5분 + 실행 시간. 모든 파티션에 이벤트가 꾸준히 들어와 버퍼 파일이 제때 닫힌다는 전제입니다(유입이 끊긴 파티션은 파일이 닫히지 않아(4장 B1) 지연이 아니라 누락이 됩니다). 처음 목표는 이벤트 기반 실시간 반영이었지만, 모든 변경을 실시간으로 mirror 스냅샷에 반영하기는 어렵다고 판단해 내부적으로 다시 정한 수준 |
| 데이터 완전성 | offset 커밋으로 보장 | <span class="pill bad">취약</span> 윈도우 완료를 현재 시각만으로 판단 (3장) |
| 운영 구성요소 | 커넥터 1종 | <span class="pill warn">증가</span> 커넥터, S3 버퍼, CronJob, Kyuubi, checkpoint 파일 |

</div>

### 의도대로 동작한 설계

- **같은 입력이면 항상 같은 버퍼 파일명이 나오게 했습니다.** `topic+partition+windowStartMs`를 OVERWRITE 모드로 쓰므로, 재처리해도 같은 파일을 같은 내용으로 덮어씁니다.
- **offset은 파일이 S3에 올라간 뒤에만 커밋하도록 했습니다.** `preCommit()`에서 완료된 파일 기준 offset만 반환하므로 기본적으로 at-least-once입니다. 예외는 4장의 B2입니다.
- **업로드 중 실패하거나 종료되면 multipart upload를 abort하도록 해서** 반쪽짜리 파일이 남지 않습니다.
- **log 테이블을 `overwritePartitions`로 써서** 같은 윈도우를 다시 돌려도 중복이 생기지 않습니다.
- **checkpoint보다 뒤처졌으면 루프를 돌며 따라잡게 했고,** 백필 경로도 분리했습니다.
- **Debezium `capture.mode=change_streams_update_full`이라 update 이벤트의 `after`가 전체 문서입니다.** CDC source 커넥터(Debezium) 운영 설정이 이 값입니다. 그래서 mirror에서 모든 컬럼을 `UPDATE SET`하는 방식으로 설계했습니다. 다만 이 문서는 변경 시점이 아니라 change stream이 문서를 다시 조회한 시점의 상태입니다(`updateLookup`). 같은 문서가 짧은 간격으로 여러 번 바뀌면 앞 이벤트의 `after`에 뒤 변경이 이미 들어 있을 수 있습니다. 마지막 상태만 남기는 mirror에는 문제가 없지만, log 테이블의 이벤트별 `after`는 그 시점의 정확한 스냅샷이 아닐 수 있습니다.
{: .items}

## 3. 핵심 위험: 윈도우 완료 판단 {#handoff}

검토해 보니 두 컴포넌트가 "윈도우가 끝났다"를 서로 다른 기준으로 판단하도록 만들어져 있었습니다.

<div class="table-wrap" markdown="1">

| 컴포넌트 | 윈도우 W 파일을 완성하거나 처리하는 시점 |
| --- | --- |
| buffer sink 커넥터 (`record` 모드) | 그 Kafka 파티션에 **W 다음 윈도우의 레코드가 도착했을 때** 파일을 닫고 업로드 |
| Spark 배치 | **현재 시각이 W 종료 후 약 5분을 지났을 때** 경로를 읽고 checkpoint를 W로 갱신 |

</div>

```
10:10~10:20 윈도우(W)
  partition 0: 10:21 레코드 도착 → W 파일 업로드 (10:21)
  partition 3: 트래픽 없음 … 10:47 레코드 도착 → W 파일 업로드 (10:47)
배치: 10:25 실행 → W 경로 읽기 (partition 0 파일만 있음) → checkpoint = W
      10:35 실행 → W+1 처리 …  partition 3의 W 파일은 다시 읽히지 않음
```

같은 일이 다음 상황에서도 생깁니다.

- **buffer sink 커넥터의 지연이나 재시작**: 컨슈머 lag이 쌓이면, 과거 timestamp의 레코드가 이미 처리된 윈도우 경로에 나중에 써집니다.
- **buffer sink 커넥터 장애**: 해당 시간대 경로가 없으면 배치 job이 "Partition is not Exist"로 건너뛰는데도, checkpoint는 다음 윈도우로 넘어갑니다.
- **Kafka 파티션 간 진행 차이**: 한 파티션만 파일을 올려도 경로가 존재하므로, 배치는 윈도우를 완료로 간주합니다.

> **영향**
>
> 누락이 생겨도 오류가 나지 않습니다. 버퍼 S3에는 파일이 있지만 Iceberg log/mirror에는 없는 상태가 됩니다. mirror는 그 키의 다음 변경이 올 때까지 이전 상태로 남고, delete 이벤트가 누락되면 지워진 문서가 남습니다.
>
> **개선 방향** 윈도우 단위 처리 대신 파일 단위 증분 처리로 바꾸거나, 최소한 커넥터가 유입이 끊긴 파티션의 파일을 닫게 하고(4장 B1), 배치가 경로가 없을 때 checkpoint를 넘기지 않게(5장 SP1) 함께 고칩니다(6장). **상태** 미적용.
{: .callout .bad}

### 누락 여부 점검 방법

```sql
-- 1) 버퍼 원본 건수 (윈도우 하나)
SELECT count(*) FROM parquet.`s3a://<data-bucket>/buffer/<cdc-topic>/202610150910/`;

-- 2) 같은 윈도우의 log 테이블 건수 (모든 컬렉션 테이블 합계)
SELECT count(*) FROM <catalog_db>.<prefix>_log_<db>_<collection> WHERE __p_id = '202610150910';
```

S3에서 `LastModified`가 "해당 윈도우를 배치가 처리한 시각"보다 늦은 파일을 찾으면, 실제로 누락된 파일 목록을 바로 얻을 수 있습니다.

### 운영 중에 감시한 것과 비어 있던 것

<div class="table-wrap" markdown="1">

| 구간 | 운영 중 감시 |
| --- | --- |
| buffer sink 커넥터 | Kafka Connect의 JMX 지표를 EKS의 Datadog 플러그인으로 수집하고, Datadog 대시보드와 알람으로 감시 |
| Spark 배치 | 프로젝트에서 운영하는 EKS 작업 컨테이너(Spark 작업 포함)의 실행 상태를 대시보드와 알람으로 감시 |
| 입수 이벤트 → 버퍼 | 이벤트 수를 세어 맞는지 로그로 출력 |
| 버퍼 → Iceberg | 세지 않음 |

</div>

버퍼에서 Iceberg로 가는 구간의 수를 세지 않은 데는 이유가 있었습니다. mirror 테이블은 한 윈도우 안에 수정·삭제 이벤트가 섞이면 행 수가 이벤트 수와 달라지므로, 둘을 비교해도 의미가 없습니다. 모든 이벤트를 행으로 남기는 log 테이블은 비교할 수 있었지만, 그 비교는 넣지 않았던 것으로 기억합니다.

그래서 작업이 멈추거나 실패하는 경우는 알람으로 잡혔지만, 작업이 성공한 채 늦게 올라온 버퍼 파일을 건너뛰는 누락(4장 B1, 5장 SP1)은 어떤 지표에도 드러나지 않았습니다. 이 결함을 운영 중이 아니라 회고에서 찾은 이유입니다. 같은 구조를 다시 만든다면 위의 버퍼 대비 log 건수 비교를 첫날부터 윈도우마다 돌리겠습니다.

## 4. buffer sink 커넥터 검토 {#buffer}

아래 항목은 모두 사후 검토에서 찾은 것이고, 개선안은 정리만 했을 뿐 아직 적용하지 않았습니다.

<div class="findings" markdown="1">

<div class="finding" markdown="1">

### <span class="pill bad">높음</span> <span class="id">B1</span> record 모드는 레코드가 더 들어오지 않는 파티션의 파일을 닫지 않습니다

buffer sink 커넥터 파티션 writer (record 모드 쓰기 경로)
{: .where}

record 모드의 쓰기 함수가 다음 윈도우의 레코드가 와야만 파일을 닫고 커밋하도록 만들었습니다. 트래픽이 끊긴 파티션의 마지막 윈도우 파일은 계속 열려 있고, 그동안 offset도 커밋되지 않습니다. 3장 누락 문제의 직접 원인입니다. 이 커넥터의 다른 파일 닫기 모드인 `fusion` 모드에는 빈 `put()` 호출 때 오래된 윈도우를 닫는 로직을 넣었지만, 운영 설정은 `record`입니다.

**개선 방향** 커넥터의 다른 파일 회전 모드인 `fusion`(개발 환경에서 사용)은 레코드가 없는 호출에서도 처리 시각이 다음 구간으로 넘어가면 열린 파일을 닫고 커밋합니다. 이 빈 배치 처리를 운영에서 쓰는 `record` 모드에도 적용해 시간 기준으로 파일을 닫습니다. **상태** 미적용(6장).

</div>

<div class="finding" markdown="1">

### <span class="pill bad">높음</span> <span class="id">B2</span> 타임스탬프 순서가 뒤바뀌면 업로드 전 레코드까지 offset이 커밋됩니다

buffer sink 커넥터 파티션 writer (윈도우 계산, 파일 커밋)
{: .where}

버퍼 쓰기 함수는 레코드마다 현재 윈도우를 그 레코드의 timestamp로 다시 계산합니다. 그래서 timestamp가 이전 윈도우로 돌아간 레코드가 오면 윈도우별 writer가 동시에 여러 개 열립니다. 이 상태에서 파일을 커밋할 때 한 윈도우의 파일만 닫으면서도, 커밋할 offset은 "방금 받은 레코드의 offset + 1"로 설정하도록 만들었습니다. 이 값은 아직 열려 있는 다른 윈도우 writer에 들어 있는 레코드의 offset보다 클 수 있습니다. 그 뒤 재시작하거나 리밸런싱되면 열린 writer는 abort되고, offset은 이미 넘어갔으므로 그 레코드들은 유실됩니다.

Kafka 레코드 timestamp는 producer가 정하는 CreateTime이라, 같은 파티션 안에서도 역전이 생길 수 있습니다.

**개선 방향** 열린 writer 중 가장 작은 offset 직전까지만 커밋합니다. **상태** 미적용(6장 코드 예시).

</div>

<div class="finding" markdown="1">

### <span class="pill warn">중간</span> <span class="id">B3</span> `close()`가 아직 할당된 파티션의 writer까지 지웁니다

buffer task (`close()`)
{: .where}

회수된 파티션만 닫은 뒤 파티션 writer 목록 전체를 비우도록 작성했습니다. cooperative 리밸런싱처럼 일부 파티션만 회수되는 경우, 남은 파티션의 `put()`에서 `NullPointerException`이 납니다. eager 리밸런싱에서는 모든 파티션이 한꺼번에 회수되므로 드러나지 않습니다.

**개선 방향** 회수된 파티션만 목록에서 제거합니다. **상태** 미적용.

</div>

<div class="finding" markdown="1">

### <span class="pill warn">중간</span> <span class="id">B4</span> 운영 설정이 `auto.offset.reset=latest`입니다

운영 커넥터 설정 (`buffer-sink`)
{: .where}

커넥터를 지우거나 worker를 모두 내려 컨슈머 그룹을 빈 상태로 오래 두면 offset이 만료됩니다(그룹이 빈 뒤부터 기본 보존 7일. 일시 정지(pause) 중에는 그룹이 유지되어 만료되지 않음). 커넥터 이름을 바꿔 새 그룹이 되는 경우도 같습니다. 두 경우 모두 그 사이 데이터를 건너뜁니다.

**개선 방향** 버퍼는 원본 보존 계층이므로 `earliest`로 바꾸는 것이 맞다고 판단했습니다. **상태** 미적용.

</div>

<div class="finding" markdown="1">

### <span class="pill warn">중간</span> <span class="id">B5</span> 열린 writer마다 메모리를 크게 씁니다

Parquet writer, S3 업로드 스트림
{: .where}

writer 하나가 Parquet row group(기본 128MB까지)과 S3 part 버퍼(5MB 이상)를 메모리에 들고 있습니다. 메모리 사용량은 task 수 × 파티션 수 × 열린 윈도우 수만큼 늘어납니다. B1, B2로 열린 writer가 쌓이면 worker heap을 압박합니다.

**개선 방향** row group 크기를 실제 파일 크기에 맞게 줄입니다. **상태** 미적용.

</div>

<div class="finding" markdown="1">

### <span class="pill info">낮음</span> <span class="id">B6</span> 그 밖의 개선점

- GZIP 압축은 CPU 비용이 큽니다. `ZSTD`나 `SNAPPY`가 낫습니다. 지금은 파일 확장자를 GZIP으로 고정해 두어서 함께 바꿔야 합니다.
- `start()`에서 `open(context.assignment())`를 직접 호출하고, 프레임워크도 `open()`을 다시 호출합니다. 지금은 해가 없지만 중복입니다.
- README에는 SimpleDateFormat 패턴으로 안내했지만 코드는 Joda-Time을 씁니다. `Y`의 의미가 서로 다르므로(SimpleDateFormat에서는 week-year, Joda에서는 year-of-era) `yyyy`로 통일해야 합니다.
- 버퍼 레코드에 Kafka partition과 offset을 넣지 않았습니다. 이 둘을 넣으면 다운스트림에서 정확한 중복 제거 키로 쓸 수 있습니다(6장).

**상태** 모두 미적용.

</div>

</div>

## 5. Spark 배치 검토 {#batch}

buffer sink 커넥터와 마찬가지로, 아래 항목의 개선안은 정리만 했고 아직 적용하지 않았습니다.

<div class="findings" markdown="1">

<div class="finding" markdown="1">

### <span class="pill bad">높음</span> <span class="id">SP1</span> 없는 윈도우를 건너뛰고 checkpoint를 갱신합니다

배치 진입점 (윈도우 루프, checkpoint 갱신)
{: .where}

3장의 배치 쪽 원인입니다. 경로가 없으면 처리하지 않지만 checkpoint는 그 윈도우로 넘어가고, 늦게 생긴 파일은 다시 보지 않습니다. 경로가 있어도 모든 Kafka 파티션의 파일이 모였는지는 확인하지 않도록 만들었습니다.

**개선 방향** 경로가 없으면 checkpoint를 멈추고 알람을 냅니다. 근본적으로는 파일 단위 증분 처리로 바꿉니다. **상태** 미적용(6장).

</div>

<div class="finding" markdown="1">

### <span class="pill bad">높음</span> <span class="id">SP2</span> MERGE 원본 쿼리가 변경을 빠뜨리고, log 전체를 스캔합니다

Spark 적재 모듈 (mirror MERGE 원본 쿼리)
{: .where}

```sql
-- 문제가 되는 형태 (일반화한 예시): 정렬 기준 컬럼마다 max를 따로 구해 튜플로 비교
SELECT DISTINCT * FROM log                -- 바깥 쿼리에 윈도우 조건 없음
WHERE (key, seq, kafka_ts, event_ts) IN (
  SELECT key, max(seq), max(kafka_ts), max(event_ts)
  FROM log WHERE window_id = :w GROUP BY key)
```

- **변경 누락** 세 컬럼의 `max`를 따로 구하므로, 세 값이 한 행에서 나온다는 보장이 없습니다. 예를 들어 재전송된 이벤트처럼 순서 값(`seq`, 실제로는 `__source_ts_ms_ord`)이 가장 큰 행의 Kafka 시각(`kafka_ts`)이 가장 크지 않으면, 조건에 맞는 행이 없어 그 키의 변경이 mirror에 반영되지 않습니다.
- **전체 스캔** 바깥 `SELECT DISTINCT * FROM log`에 윈도우 파티션 컬럼(`__p_id`) 조건을 넣지 않아 log 테이블 전체를 읽습니다. log가 쌓일수록 실행 시간이 계속 늘어납니다.
- **중복 매칭** 다른 윈도우에 같은 튜플을 가진 행이 있고 다른 컬럼 값이 조금이라도 다르면, 원본 행 여러 개가 같은 대상에 매칭되어 MERGE가 실패합니다.
{: .items}

**개선 방향** 이번 윈도우만 읽고 `row_number`로 키별 최신 1건을 고릅니다. **상태** 미적용(6장 코드 예시).

</div>

<div class="finding" markdown="1">

### <span class="pill bad">높음</span> <span class="id">SP3</span> `__source_ts_ms_ord = ts_ms + ord`가 순서와 유일성을 깨뜨립니다

레코드 변환(배치) · 이벤트 변환기(전환 전 Iceberg sink 커넥터)
{: .where}

Debezium MongoDB 커넥터의 `source.ts_ms`는 oplog 타임스탬프의 초 값을 ms로 바꾼 것이라 항상 1000의 배수이고, `ord`는 같은 초 안의 oplog 순번입니다. 이 순번은 컬렉션별이 아니라 replica set 전체의 쓰기에 매겨지므로, 대상 컬렉션의 변경이 적어도 다른 컬렉션의 쓰기까지 합쳐져 값이 커집니다. 두 값을 더하도록 만든 탓에 ord가 1000 이상일 때 다음 초의 값과 겹치거나 순서가 뒤집힙니다.

```
초 S, ord 1500  → S*1000 + 1500 = (S+1)*1000 + 500
초 S+1, ord 3   → (S+1)*1000 + 3          ← 실제로는 더 나중인데 값이 더 작음
```

replica set 전체에서 초당 1000건이 넘는 쓰기가 있으면, 대상 컬렉션이 아닌 곳의 bulk 작업 때문이라도 이 문제가 실제로 발생합니다. 이 값은 log 테이블 키, mirror 최신 판정, 앞 문서에서 이력 보존의 근거로 삼은 키에 모두 쓰입니다. 버퍼 표본(1장의 한 윈도우, 이벤트 432,669건)으로 확인한 결과는 다음과 같습니다.

- ord 최대 1,255, 중앙값 373, p99 952. ord가 1000 이상인 이벤트가 2,497건이었습니다.
- 서로 다른 (초, ord) 쌍이 같은 값을 갖는 충돌이 실제로 있었습니다(값 430,218개 중 2,445개).
- 다만 같은 문서 안에서 값이 겹치거나, 이 값으로 고른 최신 이벤트가 실제 최신과 달라진 경우는 0건이었습니다(이벤트가 2개 이상인 문서 146,738개 기준).

결함은 실제로 발생하지만, 이 표본에서는 이력 키 중복이나 mirror 최신 판정 오류로 이어지지 않았습니다. 다른 윈도우나 대량 변경 시점에는 확인하지 않았습니다.

**개선 방향** 초와 ord를 자릿수로 분리해 인코딩하고, 새 컬럼으로 추가한 뒤 백필해 전환합니다. **상태** 미적용(6장).

</div>

<div class="finding" markdown="1">

### <span class="pill bad">높음</span> <span class="id">SP4</span> 늦게 들어온 과거 변경이 mirror의 최신 상태를 덮어씁니다

Spark 적재 모듈 (mirror MERGE, log 전용 컬럼 목록)
{: .where}

`WHEN MATCHED` 절에 버전 비교를 넣지 않았습니다. 백필이나 3장의 지연 데이터로 과거 윈도우를 나중에 처리하면, 오래된 상태가 최신 상태를 덮어씁니다. mirror 테이블에는 `__source_ts_ms_ord`를 저장하지 않도록(log 전용 컬럼) 설계해서 지금 구조로는 비교할 방법도 없습니다.

**개선 방향** mirror에 `__source_ts_ms_ord`를 남기고, MERGE에서 더 새로운 변경만 반영합니다. **상태** 미적용(6장 코드 예시).

</div>

<div class="finding" markdown="1">

### <span class="pill warn">중간</span> <span class="id">SP5</span> Python 타입으로 스키마를 추론해서 타입이 섞이면 실패합니다

Spark 적재 모듈 (스키마 추론, DataFrame 생성)
{: .where}

- 값이 `None`이면 `StringType`으로 잡힙니다. 그래서 같은 필드가 어떤 문서에서는 null, 어떤 문서에서는 int이면 `(f, String)`과 `(f, Long)`이 둘 다 set에 들어가 같은 이름의 컬럼이 두 개 생깁니다.
- 테이블이 이미 있으면 기존 스키마로 `createDataFrame`을 호출합니다. 이때 타입이 다른 값이 오면 "LongType can not accept object 'abc'" 같은 오류로 job 전체가 실패합니다.
- MongoDB는 스키마가 없어서 이런 타입 혼재가 흔합니다. 한 컬렉션의 문제로 같은 배치 실행에서 처리하는 모든 테이블이 멈춥니다.

**개선 방향** 혼재 타입을 문자열로 통일하고 실패를 테이블 단위로 격리합니다. **상태** 미적용(6장).

</div>

<div class="finding" markdown="1">

### <span class="pill warn">중간</span> <span class="id">SP6</span> mirror CoW MERGE의 비용이 테이블 크기에 비례해 커집니다

mirror 테이블 생성 (파티션 없음, 기본 write.merge.mode = copy-on-write)
{: .where}

10분마다 바뀐 키(`id_id`, Kafka 메시지 키인 원본 문서 `_id`를 문자열로 바꾼 값. mirror 테이블에서 문서를 찾는 키)가 들어 있는 data 파일을 통째로 다시 씁니다. 1장의 표본 윈도우에서는 재고 mirror 테이블마다 키 약 6.9만 개가 한 번에 바뀌었습니다. 키가 테이블 전체에 흩어져 있으면 거의 전체를 재작성하게 됩니다. 앞 문서 6장의 쓰기 증폭 문제입니다.

**개선 방향** merge-on-read(v2 position delete, v3 deletion vector)와 주기적 컴팩션, 또는 `bucket(id_id)` 파티션을 후보로 두었습니다. **상태** 미적용, 테이블 크기와 MERGE 실행 시간 추이를 보고 결정할 계획입니다.

</div>

<div class="finding" markdown="1">

### <span class="pill warn">중간</span> <span class="id">SP7</span> log 테이블 파티션이 10분 단위입니다

Spark 적재 모듈 (log 테이블 생성)
{: .where}

`partitionedBy(__p_id)`로 만들어서 연간 약 52,000개 파티션이 생기고, 파티션마다 작은 파일이 생깁니다. 쿼리 계획과 컴팩션 비용이 커집니다.

**개선 방향** `days(__p_time)`로 파티셔닝하고, 윈도우 단위 멱등성은 `overwrite(__p_id = …)` 조건 덮어쓰기로 유지합니다. **상태** 미적용.

</div>

<div class="finding" markdown="1">

### <span class="pill warn">중간</span> <span class="id">SP8</span> 배치가 겹쳐 실행될 수 있습니다

CronJob 설정, 배치 모니터
{: .where}

`concurrencyPolicy: Forbid`는 제출용 pod만 보호하고, Spark 앱 자체는 막지 못합니다.

- 배치 모니터는 Kyuubi API 호출이 한 번만 실패해도 예외로 종료됩니다.
- `restartPolicy: OnFailure`라서 pod가 재시작되면 제출 스크립트를 다시 실행해 Spark 앱을 또 제출합니다.
- 그러면 같은 checkpoint를 읽는 driver 두 개가 같은 테이블에 MERGE하게 됩니다. 앞 문서의 커밋 경합이 다시 생기고, CoW MERGE 검증 충돌로 실패할 수 있습니다.

**개선 방향** 제출 전 실행 중인 앱 확인, 모니터 재시도, checkpoint 조건부 쓰기. **상태** 미적용(6장).

</div>

<div class="finding" markdown="1">

### <span class="pill warn">중간</span> <span class="id">SP9</span> 토픽이 여러 개면 일부만 처리합니다

배치 진입점 (토픽 루프)
{: .where}

- 토픽 하나가 더 처리할 윈도우가 없으면(이미 최신이면) `return False`로 `main()` 전체를 끝내서, 뒤 순서의 토픽은 처리되지 않습니다.
- 갱신할 checkpoint를 반복마다 새 dict로 만들어서, 이번에 처리한 토픽만 기록하고 나머지 토픽의 checkpoint를 지웁니다.
- 지금은 토픽이 하나라 문제가 드러나지 않습니다.

**개선 방향** 최신인 토픽은 건너뛰고 다음 토픽으로 넘어가며, checkpoint는 기존 값에 병합해 갱신합니다. **상태** 미적용.

</div>

<div class="finding" markdown="1">

### <span class="pill info">낮음</span> <span class="id">SP10</span> 그 밖의 개선점

- 백필 실행 시 종료 파티션 값이 없으면 정의되지 않은 변수를 참조합니다. 제출 스크립트가 빈 문자열을 넘기므로 `int('')` 오류도 날 수 있습니다.
- 버퍼 DataFrame의 `count()`는 로그 출력만을 위해 버퍼 전체를 한 번 더 읽습니다.
- Python RDD `map`으로 레코드를 변환하게 만들어 JVM과 Python 사이 직렬화 비용이 큽니다. 처리량이 늘면 DataFrame 함수(`from_json` 등)나 Scala UDF로 옮기는 편이 낫습니다.
- "마지막 파티션"을 찾는다는 함수가 실제로는 가장 오래된 파티션을 돌려줍니다. 이름을 바꾸고, `list_objects` 페이지네이션(1000개 제한)도 처리해야 합니다.
- README에는 `write.*.mode=copy-on-write`를 설정한다고 적었지만 코드에는 넣지 않았습니다. 기본값이 CoW라 동작은 같지만, 명시하는 편이 낫습니다.

**상태** 모두 미적용.

</div>

</div>

## 6. 개선안과 코드 예시 {#fix}

이 장의 개선안은 사후 검토 후 정리한 설계안이며, 아직 적용하지 않았습니다.

### 윈도우 단위 처리에서 파일 단위 증분 처리로

3장 문제를 근본적으로 없애려면, 배치가 "어느 윈도우까지 처리했는가"가 아니라 **"어느 파일까지 처리했는가"**를 기록해야 한다고 판단했습니다.

1. **버퍼 레코드에 `kafka_partition`, `kafka_offset`을 추가합니다.** (topic, partition, offset)은 Kafka 레코드의 유일 키입니다.
2. **배치는 지난 실행 이후 새로 생기거나 바뀐 파일을 처리합니다.** S3 `LastModified`를 기준으로 하거나, S3 이벤트를 SQS로 받습니다. 윈도우 경로와 상관없이 늦게 온 파일도 처리됩니다.
3. **log 테이블 쓰기는 (topic, partition, offset) 기준 `MERGE … WHEN NOT MATCHED THEN INSERT`로 멱등하게 합니다.** 같은 파일을 다시 처리해도 중복이 생기지 않습니다.
4. **mirror `MERGE`는 버전 비교 조건(아래)으로 늦게 온 과거 변경을 무시합니다.** 처리 순서가 결과에 영향을 주지 않게 됩니다.
{: .items}

윈도우 방식을 유지한다면 최소한 다음이 필요합니다.

- buffer sink 커넥터가 레코드 유입이 끊긴 파티션의 파일을 시간 기준으로 닫도록 합니다(`fusion` 모드의 빈 배치 처리를 `record` 모드에도 적용).
- 배치가 윈도우 W를 처리하기 전에, 모든 파티션의 buffer sink 커넥터 커밋 offset이 W 종료 이후 레코드까지 진행됐는지 확인합니다.
- 경로가 없을 때는 checkpoint를 갱신하지 않고 알람을 냅니다.

### B2: offset은 열린 writer 중 가장 작은 offset 직전까지만

```java
// Parquet writer: 처음 쓴 레코드의 offset 보관
private long firstOffset = -1L;
public void write(BufferRecord record, String fileName, long offset) {
  if (firstOffset < 0) firstOffset = offset;
  ...
}

// 파티션 writer의 파일 커밋: 남은 writer가 있으면 그중 최소 offset까지만 커밋
openWriters.remove(window);
long safe = openWriters.values().stream()
    .mapToLong(BufferFileWriter::getFirstOffset).min()
    .orElse(currentOffset + 1);
committedOffset = safe;
```

### SP2, SP4: 키별 최신 1건과 버전 비교

```sql
MERGE INTO {mirror} t
USING (
  SELECT * FROM (
    SELECT *, row_number() OVER (
             PARTITION BY id_id
             ORDER BY __source_ts_ms_ord DESC, __kafka_ts_ms DESC) AS rn
    FROM {log}
    WHERE __p_id = '{partition}'          -- 이번 윈도우만 읽기
  ) WHERE rn = 1
) s
ON t.id_id = s.id_id
WHEN MATCHED AND s.__op = 'delete'
     AND s.__source_ts_ms_ord >= t.__source_ts_ms_ord THEN DELETE
WHEN MATCHED AND s.__op != 'delete'
     AND s.__source_ts_ms_ord >= t.__source_ts_ms_ord THEN UPDATE SET …
WHEN NOT MATCHED AND s.__op != 'delete' THEN INSERT …
```

- mirror 테이블에 `__source_ts_ms_ord`를 남겨야 합니다. log 전용 컬럼 목록에서 빼는 것이 전제입니다.
- 삭제된 행은 버전 정보도 함께 사라지므로, 삭제 뒤에 그보다 오래된 create가 늦게 오면 되살아날 수 있습니다. 이 경우까지 막으려면 행을 지우지 않고 삭제 표시만 남기는 soft delete(`__deleted` 플래그)로 바꿔야 합니다.

### SP3: 순서 값 인코딩

```python
# Python (레코드 변환)
row['__source_ts_ms_ord'] = int(source.ts_ms) * 1_000_000 + int(source.ord)
```

```java
// Java (이벤트 변환기)
sourceTsMsOrd = sourceTsMs * 1_000_000L + sourceOrd;   // 약 1.8e18, long 범위 이내
```

이 인코딩은 같은 초의 ord가 100만 미만이라고 전제합니다(표본 최대 1,255). ord는 32비트 정수라 이론상 넘을 수 있으므로, 전제를 없애려면 아래의 두 컬럼 방식을 씁니다.

인코딩을 바꾸면 기존 행과 비교할 수 없게 됩니다. 그래서 새 컬럼(예: `__source_seq`)으로 추가하고 기존 데이터를 백필한 뒤 전환할 계획입니다. `__source_ts_ms`, `__source_ord` 두 컬럼으로 나눠 정렬 키로 함께 쓰는 방법도 후보입니다.

### SP5: 타입 혼재 대응

- 필드별로 관측된 타입이 둘 이상이면 `StringType`으로 통일하고 값도 문자열로 변환합니다. `None`은 타입 추론에서 뺍니다.
- 원본 문서 전체를 JSON 문자열 컬럼(`__doc`)으로 함께 저장하면, 승격된 컬럼의 타입 문제가 생겨도 원본을 잃지 않습니다.
- Iceberg v3의 `VARIANT` 타입은 이런 반정형 문서를 위한 기능입니다. 읽는 엔진의 지원 여부를 따져 중장기 선택지로 두었습니다.
- 한 테이블이 실패해도 다른 테이블은 계속 처리하도록 실패를 테이블 단위로 격리하고, 실패한 테이블만 다시 처리할 수 있게 checkpoint를 테이블별로 둡니다.

### SP8: 중복 실행 방지

- 제출하기 전에 Kyuubi API로 같은 이름의 앱이 `RUNNING`인지 확인하고, 있으면 제출하지 않습니다.
- 배치 모니터의 API 호출에 재시도를 넣고, 모니터 실패와 Spark 앱 실패를 구분합니다.
- checkpoint를 쓸 때 S3 조건부 쓰기(`If-Match` ETag)를 사용하면, 동시에 두 실행이 진행되어도 하나만 checkpoint를 갱신합니다.

## 7. 우선순위 {#plan}

사후 검토 후 정한 적용 순서입니다. 시스템 운영을 종료해 적용하지 않았고, 같은 구조를 다시 만든다면 이 순서로 고칩니다.

<div class="steps" markdown="1">

<div class="step" markdown="1">

<span class="when">즉시 확인</span>

### 누락 점검

3장의 쿼리로 버퍼와 log 테이블 건수를 윈도우별로 비교합니다. SP3(순서 값 인코딩) 결함은 표본 하나로만 확인했으므로, 대량 변경 시점의 윈도우에서 같은 문서 안의 충돌 여부를 확인합니다.

</div>

<div class="step" markdown="1">

<span class="when">단기</span>

### 정합성 수정

SP2 MERGE 원본 쿼리, B2 offset 커밋, SP1 "경로 없으면 checkpoint 정지 + 알람", B4 `earliest`로 변경.

</div>

<div class="step" markdown="1">

<span class="when">단기</span>

### 운영 안정화

B1 유입이 끊긴 파티션의 파일 닫기, SP8 중복 실행 방지, SP5 타입 통일.

</div>

<div class="step" markdown="1">

<span class="when">중기</span>

### 구조 개선

파일 단위 증분 처리, SP3 순서 값 재인코딩과 백필, SP4 버전 비교, SP7 log 일 파티션.

</div>

<div class="step" markdown="1">

<span class="when">중장기</span>

### mirror 쓰기 비용

SP6 merge-on-read 전환 + 컴팩션(앞 문서 7장), 또는 `bucket(id_id)`. 테이블 크기와 MERGE 실행 시간 추이를 보고 결정합니다.

</div>

</div>

> **대안 검토**
>
> 이 구조로 직접 해결하려 했던 문제, 즉 단일 committer, 주기적 커밋, exactly-once는 공식 Iceberg Kafka Connect Sink가 기본으로 제공합니다. 버퍼와 배치 두 컴포넌트를 계속 유지보수하는 비용과 비교해 볼 대안입니다. log 테이블 적재를 공식 Sink로 바꾸고 mirror만 Spark `MERGE` 배치로 두면, 3장의 파일 인계 문제와 B 계열 이슈가 함께 사라집니다. 이 경우 Sink의 upsert 지원 여부와는 무관합니다. log 테이블은 append만 하기 때문입니다.
{: .callout .info}

## 8. 성과와 기대 효과 {#outcome}

### 전환으로 얻은 성과

커밋 경합을 없애려고 적재 구조를 바꾼 결과입니다. 이 문서에서 실제로 적용한 변경은 이 전환 하나입니다.

<div class="table-wrap" markdown="1">

| 무엇이 바뀌었나 | 이전 (Iceberg sink 커넥터) | 전환 후 (buffer + Spark 배치) |
| --- | --- | --- |
| 테이블당 커밋 주체 | 최대 8개 task | 배치 job 1개 |
| 커밋 빈도 | 몇 초마다 | 10분 윈도우마다 테이블당 1회 (새 컬럼이 생기면 1회 추가) |
| equality delete | 레코드마다 | 0 (log는 append, mirror는 CoW `MERGE`) |
| 재처리 | upsert 멱등성에 의존 | 같은 입력이면 같은 파일명 + 파티션 덮어쓰기. 같은 윈도우를 다시 돌려도 중복 없음 |
| 원본 보존 | 없음 | S3 버퍼. Iceberg와 별개로 원본 이벤트를 Parquet로 보관해 백필과 누락 점검의 기준으로 씀 |
| 장애 처리 | 반쪽 파일, 고아 파일이 남음 | multipart upload abort. checkpoint보다 뒤처지면 따라잡기, 백필 경로 분리 |

</div>

앞 문서에서 정리한 "append 먼저, merge는 나중에" 구조를 실제로 운영에 옮겼고, 커밋 경합과 equality delete 누적이라는 두 문제를 함께 없앴습니다.

### 개선을 적용하면 얻는 것

아래 개선은 시스템 운영 종료로 적용하지 않았습니다. 수치는 코드와 운영 설정에서 계산한 예상치이며, 운영을 종료한 시스템의 실측값은 지금 확인할 수 없습니다.

<div class="table-wrap" markdown="1">

| 개선 작업 | 무엇이 바뀌나 | 지금 | 적용 후 (예상) | 근거 |
| --- | --- | --- | --- | --- |
| **윈도우 단위 대신 버퍼 파일 단위로 증분 처리** (또는 B1 + SP1 수정) | 늦게 도착한 버퍼 파일의 누락 | 오류 없이 누락 가능 | 0 (버퍼와 log 건수 일치) | 3장 |
| **offset은 열린 writer 중 가장 작은 offset 직전까지만 커밋** (B2) | 타임스탬프 순서가 뒤바뀔 때 유실 | 재시작·리밸런싱 때 발생 가능 | 0 | 4장 |
| **MERGE 원본을 키별 최신 1건으로, 이번 윈도우만 읽기** (SP2) | mirror에 반영되지 않는 변경 | 세 컬럼 `max`가 엇갈리면 누락 | 0 (키별 `row_number` 1건) | 5장 |
| | MERGE가 읽는 log 범위 | 누적 전체, 시간이 갈수록 증가 | 10분 윈도우 하나. 실행 시간이 운영 기간과 무관해짐 | 5장 |
| **순서 값 `__source_ts_ms_ord`를 다시 인코딩** (SP3) | 같은 초에 ord ≥ 1000일 때 순서 역전·값 충돌 | 대량 변경 시 발생 | 0 | 5장 |
| **MERGE에서 버전을 비교해 더 새로운 변경만 반영** (SP4) | 늦게 온 과거 변경이 최신 상태를 덮어씀 | 백필·지연 시 발생 | 0. 처리 순서와 무관한 결과 | 5장 |
| **컬럼 타입을 통일하고 실패를 테이블 단위로 격리** (SP5) | 한 컬렉션의 타입 혼재로 멈추는 범위 | 같은 배치 실행의 모든 테이블 | 그 테이블 하나 | 5장 |
| **log 테이블 파티션을 일 단위로 바꾸기** (SP7) | log 테이블 파티션 수 | 연간 약 52,000개 | 연간 365개 | 5장 |
| **배치 중복 실행 막기** (SP8) | 같은 테이블에 MERGE하는 driver | pod 재시작 시 2개 가능 | 항상 1개 | 5장 |
| **log 적재를 공식 Iceberg Sink로 바꾸기** (대안) | 운영 구성요소 | 커넥터, S3 버퍼, CronJob, Kyuubi, checkpoint | Sink + mirror MERGE 배치. 파일 인계 문제 자체가 사라짐 | 7장 |

</div>

> **바뀌지 않는 것**
>
> mirror 반영 지연: 최대 15~25분 → **그대로**. 이번 개선의 목표가 아닙니다. (2장)
{: .callout .info}

> **측정 방법**
>
> 3장의 버퍼 대비 log 건수 비교를 윈도우마다 자동으로 돌리면, 누락이 0인지를 매일 확인하는 지표가 됩니다. 여기에 버퍼 데이터의 `max(source.ord)`, MERGE 실행 시간 추이, 실행별 실패 테이블 수를 함께 기록하면 됩니다.
{: .callout .info}

* * *

## 9. 참고 {#refs}

- 앞 문서: [Iceberg 커밋 경합 리뷰](/2026/10/08/iceberg-commit-conflict-review.html)
- [Apache Iceberg: Spark Writes (MERGE INTO, overwritePartitions)](https://iceberg.apache.org/docs/latest/spark-writes/)
- [Apache Iceberg: Kafka Connect (latest)](https://iceberg.apache.org/docs/latest/kafka-connect/) · [nightly](https://iceberg.apache.org/docs/nightly/kafka-connect/)
- [apache/iceberg: kafka-connect 소스 (공식, 현재 관리)](https://github.com/apache/iceberg/tree/main/kafka-connect)
- [databricks/iceberg-kafka-connect](https://github.com/databricks/iceberg-kafka-connect) (구 tabular-io, 유지보수 중단)
- [Debezium MongoDB connector (source.ts_ms, ord, capture.mode)](https://debezium.io/documentation/reference/stable/connectors/mongodb.html)
- [Kafka Connect: SinkTask preCommit / open / close](https://kafka.apache.org/documentation/#connect_developing)
