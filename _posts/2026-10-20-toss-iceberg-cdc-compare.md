---
layout: post
title: 토스 Iceberg CDC 사례 비교
tags: [Iceberg, Kafka Connect, CDC]
author: caimask
---

토스증권이 공개한 「Iceberg 적용기 #1: CDC 환경은 왜 제대로 동작하지 않을까?」의 문제와 해결책을 제가 만든 두 구현과 비교한 회고입니다.

- **비교 대상**: 제가 만든 Iceberg sink 커넥터, 그 커넥터를 대신한 buffer sink 커넥터 + Spark 배치 구조
- **다룬 것**: 제 커넥터에 토스 방식을 적용했다면 어디를 바꿨을지
- **전제**: 적재 시스템 운영을 종료한 뒤 토스 글을 읽고 쓴 글입니다. 그래서 4~6장의 구현 경로는 "커넥터를 유지했다면"을 가정한 설계 검토이고, 적용하지 않았습니다.

작성 2026-10-20 · 역할: 커넥터 설계·개발, buffer + 배치 구조로 전환, 적재 시스템 운영 종료 · 원문 2025-09-10 · 토스증권 Realtime Data Team · 연관: Iceberg 커밋 경합 리뷰 · buffer sink 커넥터 + Spark 배치 적재 리뷰
{: .meta}

작업 기록입니다. 무엇을 했는지는 한 페이지 요약인 사례에 있습니다: [CDC 이벤트를 Iceberg에 적재하는 파이프라인](/portfolio/cdc-iceberg-ingestion)
{: .meta}

<div class="summary" markdown="1">

## 요약 {#tldr}

1. **토스와 저는 Iceberg CDC 적재에서 서로 다른 문제를 겪었습니다.** 토스는 처음부터 coordinator 하나가 커밋하는 커넥터(Databricks/Tabular Iceberg Sink)를 써서 커밋 경합은 없었습니다. 대신 **같은 커밋 안에서 삭제 표시 파일(equality delete)이 제대로 동작하지 않아 중복 행이 생기는 정합성 문제**를 세 가지 경로로 겪었습니다. 제가 만든 커넥터는 각 task가 `put()`마다 커밋하도록 설계해 이 중복 문제는 피했지만, 그 대가로 커밋 경합을 겪었습니다. 이 경합은 buffer + Spark 배치 구조로 바꿔 해소했습니다.
2. **토스의 세 가지 문제는 제 커넥터 구조에서는 생길 조건이 없었습니다.** 일부러 막은 것이 아니라, 커밋을 `put()`마다 한 구조의 부수 효과입니다. 하지만 [Iceberg 커밋 경합 리뷰](/2026/10/08/iceberg-commit-conflict-review.html)에서 개선안으로 정리한 "커밋 묶기"를 적용하면, 스키마가 바뀔 때 같은 커밋 안에서 중복 행이 생기는 문제가 그대로 생긴다는 점을 이 비교로 확인했습니다. 커밋을 한 곳(coordinator)으로 모으면 나머지 두 문제(Kafka 키와 테이블 id 불일치, 커밋 타임아웃)도 해당됩니다.
3. **토스 방식을 구현하는 가장 짧은 길**은 제 커넥터에 ① 커밋을 일정 간격으로 묶고 ② 같은 커밋에서 이미 쓴 행의 위치를 기억하는 맵(`insertedRowMap`)을 writer가 바뀌어도 사라지지 않게 writer 밖으로 옮기는 것이라고 판단했습니다. 토스가 쓴 커넥터와 제 커넥터 모두 writer 핵심부로 Iceberg 라이브러리의 `BaseEqualityDeltaWriter`를 써서, 고칠 지점도 거의 같습니다.
4. **토스 글은 Apache 공식 커넥터가 upsert를 지원하지 않는다고 밝혔습니다(토스 글 공개 시점 기준).** 앞 문서 8장에서 정리한 Apache 버전의 upsert 공백과 같은 내용입니다. 그래서 토스도 Databricks(Tabular) 버전을 썼습니다.
{: .items}

</div>

<div class="toc" markdown="1">

### 목차

1. [토스 글 요약](#toss)
2. [세 가지 방식 비교](#compare)
3. [토스의 세 가지 이슈와 제 커넥터](#issues)
4. [토스 방식 구현 경로](#path)
5. [코드 변경 사항 (1단계: 커밋 묶기 + 레지스트리)](#changes)
6. [코드 변경 사항 (2단계: coordinator)](#coord)
7. [배치 방식과의 선택 기준](#choose)
8. [성과와 기대 효과](#outcome)
9. [참고](#refs)

</div>

## 1. 토스 글 요약 {#toss}

### 구성

```
Kafka (Debezium CDC)
  └─ Kafka Connect: Databricks(Tabular) Iceberg Sink Connector (upsert 모드)
       Worker task 여러 개: data 파일 + position/equality delete 파일 쓰기
       Coordinator 1개:     Control Topic으로 CommitStart → 각 Worker가 DataWritten 응답
                            → 테이블당 스냅샷 1개를 원자적으로 커밋
```

### 핵심 규칙

Iceberg는 커밋마다 번호(sequence number)를 매기고, 같은 커밋에서 쓴 파일은 같은 번호를 받습니다. 이 번호로 delete가 어느 data 파일에 적용되는지 정하는 규칙 때문에 생기는 제약입니다.

<div class="table-wrap" markdown="1">

| delete 종류 | 적용 대상 | 같은 커밋에서 쓴 행을 지울 수 있는가 |
| --- | --- | --- |
| position delete | sequence number가 **같거나 작은** data 파일 | <span class="pill ok">가능</span> |
| equality delete | sequence number가 **작은** data 파일만 | <span class="pill bad">불가</span> 같은 커밋의 이전 행이 남아 중복이 생김 |

</div>

그래서 한 커밋 안에서 같은 id가 다시 오면 반드시 position delete로 이전 행을 지워야 합니다. `BaseEqualityDeltaWriter`는 이번 커밋에서 쓴 행의 위치를 `insertedRowMap`(키 → 파일 경로, 행 위치)에 기록해 두고, 키가 맵에 있으면 position delete를, 없으면 equality delete를 씁니다. 이 방식은 **같은 키가 항상 같은 writer로 가고, 맵이 커밋 때까지 유지된다**는 전제가 있어야 동작합니다.

### 전제가 깨진 세 가지 경우와 토스의 해결

<div class="table-wrap" markdown="1">

| 이슈 | 원인 | 해결 |
| --- | --- | --- |
| 1. Kafka 키 ≠ 테이블 id | 같은 id가 다른 파티션, 다른 Worker로 가서 각자의 맵에 없음 → 같은 커밋에서 equality delete끼리 서로를 지우지 못함 | Kafka 메시지 키를 Iceberg 테이블의 id로 설정 |
| 2. 커밋 타임아웃 | 늦게 도착한 파일이 다음 커밋에 섞임. Worker는 `CommitStart`에서 writer를 새로 만들며 맵을 비움 → 섞인 커밋 안에서 equality delete가 이전 행을 못 지움 | Coordinator에 새 커밋을 시작하기 전에 남은 파일을 먼저 따로 커밋하는 단계를 추가(토스는 **preCommit**이라 부름. Kafka Connect의 `preCommit()`과는 다름) |
| 3. 스키마 변경 | 스키마가 바뀌면 파일을 닫고 writer를 새로 만듦 → 새 writer의 맵이 비어 있음 | `insertedRowMap`을 writer 밖 **Registry**로 옮기고, 커밋할 때만 비움 |

</div>

### 글에 없는 내용

- 설정값, 커밋 주기, 파티셔닝, 컴팩션 전략, 처리량 수치는 나오지 않습니다. 이런 내용은 2편에서 다룬다고 했습니다. 이 문서를 쓰는 시점에 `iceberg-cdc-2` 주소는 404였습니다.
- preCommit과 Registry의 구현 코드는 공개되지 않았습니다. 댓글로 구현 방법을 묻는 질문이 있었지만 답이 달리지 않았습니다.
- 토스는 이력(History) 테이블, 최신값(Upsert) 테이블, 삭제만 반영하는(Delete-only) 테이블을 함께 운영한다고 밝혔지만, 각각의 설정 방법은 쓰지 않았습니다.

## 2. 세 가지 방식 비교 {#compare}

<div class="table-wrap" markdown="1">

| 항목 | 토스 | 제가 만든 Iceberg 커넥터 | 제가 바꾼 buffer + Spark 배치 |
| --- | --- | --- | --- |
| 커밋 주체 | <span class="pill ok">테이블당 1</span> Coordinator | <span class="pill bad">task마다</span> 최대 8개 | <span class="pill ok">1</span> 배치 job |
| 커밋 주기 | 설정한 간격 (분 단위, 글에 수치 없음) | <span class="pill bad">몇 초</span> `put()`마다 | 10분 |
| writer 핵심부 | `BaseEqualityDeltaWriter` 계열 | `BaseEqualityDeltaWriter` (delta writer) | Spark `MERGE` (CoW) |
| 삭제 방식 | equality + position delete (merge-on-read) | equality + position delete (merge-on-read) | 파일 재작성 (CoW) |
| 같은 커밋 내 중복 위험 | <span class="pill warn">있었음</span> 세 가지 경우, 수정 완료 | <span class="pill ok">없음</span> 커밋이 `put()` 단위라 writer와 맵의 수명이 같음 | <span class="pill ok">없음</span> |
| 커밋 경합 | <span class="pill ok">없음</span> | <span class="pill bad">심함</span> | <span class="pill ok">없음</span> (배치가 겹쳐 실행되면 다시 생길 수 있음) |
| 반영 지연 | near-real-time | 커밋 주기 몇 초 (실제 지연 기록 없음) | 최대 15~25분 |
| 스키마 변경 | writer 교체 + Registry | 레코드마다 확인 후 별도 커밋 | `ALTER TABLE` + mergeSchema |
| Exactly-once | Coordinator + control topic | at-least-once + upsert 멱등성 | at-least-once + 파티션 덮어쓰기 |

</div>

> **정리**
>
> 토스 방식은 "제 커넥터의 writer 핵심부 + 단일 committer + 정합성 보완 3가지"로 볼 수 있습니다. writer 핵심부는 같은 라이브러리 클래스를 쓰므로, 제 커넥터에 빠져 있던 것은 커밋을 묶고 한 곳에서 하는 구조와, 그 구조로 바꿀 때 생기는 정합성 구멍을 막는 장치입니다.
{: .callout .info}

## 3. 토스의 세 가지 이슈와 제 커넥터 {#issues}

<div class="findings" markdown="1">

<div class="finding" markdown="1">

### <span class="pill ok">충족</span> <span class="id">이슈 1</span> Kafka 키 = 테이블 id

CDC source 커넥터 (Debezium) · 이벤트 변환기
{: .where}

- Debezium MongoDB 커넥터는 문서의 `_id`를 Kafka 메시지 키로 씁니다. `RegexRouter`는 토픽 이름만 바꾸고 키는 그대로 둡니다. 그래서 같은 문서는 항상 같은 파티션으로 갑니다.
- 커넥터는 테이블 id 컬럼을 Kafka 키에서 꺼내도록(`id.prefix` + 키 필드) 만들었으므로, 토스가 요구한 조건을 이미 만족했습니다.

> **주의: 같은 mirror 테이블을 두 토픽에서 씀**
>
> 주요 mirror 테이블(major 4종)은 CDC 커넥터(cdc 토픽)와 초기 적재용 snapshot 커넥터(snapshot 토픽)가 함께 씁니다. 기존 구성에서는 커넥터마다 따로 커밋해서 같은 커밋 안의 중복은 생기지 않았습니다. 하지만 두 커넥터 사이의 순서는 보장되지 않아, 늦게 반영된 snapshot 값이 더 최신의 CDC 변경을 덮을 수 있는 정합성 위험이 있었습니다. 게다가 coordinator 방식에서 두 토픽을 한 커넥터로 합치면, 같은 id가 다른 Worker를 거쳐 같은 커밋에 들어가 **이슈 1과 똑같은 중복**이 생깁니다. 토픽이 달라도 같은 테이블에 쓰면 이슈 1에 해당합니다.
{: .callout .warn}

</div>

<div class="finding" markdown="1">

### <span class="pill info">현재 무관</span> <span class="id">이슈 2</span> 커밋 타임아웃 시 파일 섞임

제 커넥터에는 coordinator를 두지 않고, 각 task가 `put()` 안에서 동기적으로 커밋하도록 만들었습니다. 커밋에 실패하면 예외로 task가 멈추고, 파일은 버려지고, 마지막으로 커밋한 offset부터 다시 처리합니다. 그래서 다른 커밋에 파일이 섞일 경로가 없었습니다. coordinator를 도입하는 2단계(6장)에서 해당됩니다.

</div>

<div class="finding" markdown="1">

### <span class="pill warn">커밋 묶기부터 해당</span> <span class="id">이슈 3</span> 스키마 변경 시 writer 교체

적재 유틸 · data writer · delta writer
{: .where}

- 기존 구조에서는 적재 유틸의 테이블 적재 함수가 먼저 스키마 변경을 모두 커밋한 다음, 새 writer를 하나 만들어 배치 전체를 쓰고 바로 커밋하도록 만들었습니다. writer와 맵이 커밋과 같은 수명이라 문제가 없었습니다.
- 커밋 묶기를 적용하면 writer가 여러 `put()`에 걸쳐 살아 있게 됩니다. 그러면 중간에 새 필드가 들어올 때 writer를 바꿔야 하고, 새 delta writer의 `insertedRowMap`은 비어 있습니다. 같은 커밋 안에서 이전 writer가 쓴 id가 다시 오면 equality delete가 되어, **토스와 똑같은 중복**이 생깁니다.
- `insertedRowMap`은 Iceberg의 `BaseTaskWriter.BaseEqualityDeltaWriter` 안에 private으로 있습니다. 그래서 상속만으로는 밖으로 꺼낼 수 없고, 이 클래스를 제 코드로 옮겨 와 고쳐야 합니다(5장).

</div>

</div>

## 4. 토스 방식 구현 경로 {#path}

<div class="table-wrap" markdown="1">

| 경로 | 내용 | 장점 | 부담 |
| --- | --- | --- | --- |
| **A. 자체 커넥터 1단계** (계획한 시작점) | task별로 커밋을 일정 간격으로 묶음 + `insertedRowMap` 레지스트리 | 코드 변경 범위가 작음. Mongo 변환 로직 그대로 사용. 커밋 빈도가 몇 초마다 1회에서 5분마다 1회로 줄어듦 | 커밋 주체는 여전히 task 수만큼 (3개면 5분에 3회, 경합은 미미) |
| B. 자체 커넥터 2단계 | A + control topic 기반 coordinator | 토스와 같은 구조. 테이블당 커밋 1회, exactly-once 가능 | coordinator 선출, 이벤트 프로토콜, 타임아웃 처리(이슈 2)를 직접 구현 |
| C. Databricks(Tabular) 커넥터 포크 | 토스와 같은 출발점. coordinator와 upsert가 이미 있음. 이슈 2, 3 수정 + Mongo 변환을 SMT로 이식 | coordinator가 이미 검증됨 | 저장소가 유지보수 중단 상태라 포크를 직접 관리해야 함. Mongo 변환 로직을 SMT로 다시 작성해야 함 |
| D. Apache 공식 커넥터 | coordinator는 있음 | 활발히 관리됨 | upsert(delta writer)가 없어 mirror 테이블에는 바로 쓸 수 없음. log 테이블(append)에는 적합 |

</div>

> **판단**
>
> **커넥터를 유지했다면 A부터 시작했을 것입니다.** 제 커넥터 구성은 모든 컬렉션이 한 토픽에 있고 task가 3개라, task별로 5분마다 커밋해도 테이블당 5분에 최대 3회입니다(major mirror에 함께 쓰는 snapshot 커넥터를 분리한다는 전제, 5장). 앞 문서에서 본 경합(몇 초마다 최대 8개)과 비교하면 사실상 사라지는 수준입니다. 테이블당 커밋을 하나로 줄이거나 exactly-once가 필요해지면 그때 B나 C로 갔을 것입니다. log 테이블은 D(공식 커넥터, append)로, mirror는 Spark `MERGE`로 나누는 조합도 후보로 두었습니다(7장).
{: .callout .ok}

## 5. 코드 변경 사항 (1단계: 커밋 묶기 + 레지스트리) {#changes}

1단계에서 바꿀 계획인 내용입니다. 아직 적용하지 않았습니다.

### 변경 파일 목록

<div class="table-wrap" markdown="1">

| 파일 | 변경 내용 |
| --- | --- |
| sink task | `put()`은 쓰기만 하고, 커밋은 `preCommit()`에서 간격이나 건수 조건이 차면 수행. 커밋에 성공한 경우에만 offset 반환. `close()`/`stop()`에서 열린 writer abort |
| 적재 유틸 | 레코드 적재 함수를 쓰기(`write`)와 커밋(`commit`)으로 분리. 스키마 비교는 배치 단위로 한 번. 스키마가 바뀌면 writer 교체(roll) |
| **신규** 테이블 상태 (`TableState`) | 테이블별 상태: 현재 writer, 교체된 writer들의 `WriteResult` 목록, 레지스트리, 파티션별 마지막 offset |
| **신규** 레지스트리 (`InsertedRowRegistry`) | 키 → (파일 경로, 행 위치) 맵. 테이블별로 하나, **커밋할 때만** 비움 |
| **신규** 레지스트리 기반 equality delta writer (`RegistryEqualityDeltaWriter`) | Iceberg `BaseEqualityDeltaWriter`를 옮겨 와서 내부 맵 대신 레지스트리를 쓰도록 수정 |
| delta writer | 내부 행 writer가 새 클래스를 상속하고 생성자로 레지스트리를 받음 |
| writer 생성 팩토리 | writer 생성 함수가 레지스트리를 받아 delta writer에 전달 |
| 커넥터 설정 클래스 | `iceberg.commit.interval-ms`(기본 300000), `iceberg.commit.max-records` 추가 |

</div>

### sink task: 쓰기와 커밋 분리

```java
private final Map<String, TableState> states = new HashMap<>();
private long lastCommitMs = System.currentTimeMillis();

@Override
public void put(Collection<SinkRecord> records) {
  // 변환과 테이블별 그룹핑은 기존과 같음
  for (var e : grouped.entrySet()) {
    TableState st = states.computeIfAbsent(e.getKey(), this::openState);
    loader.write(st, e.getValue());        // 커밋하지 않음
    st.trackOffsets(e.getValue());              // TopicPartition별 최대 offset
  }
}

@Override
public Map<TopicPartition, OffsetAndMetadata> preCommit(Map<TopicPartition, OffsetAndMetadata> current) {
  if (!commitDue()) return Map.of();            // offset 커밋 보류
  Map<TopicPartition, OffsetAndMetadata> safe = new HashMap<>();
  for (TableState st : states.values()) {
    loader.commit(st);                     // RowDelta 1회 + registry.clear()
    st.offsets().forEach((tp, off) -> safe.merge(tp, new OffsetAndMetadata(off + 1),
        (a, b) -> a.offset() >= b.offset() ? a : b));
  }
  states.clear();
  lastCommitMs = System.currentTimeMillis();
  return safe;
}
```

- Kafka Connect는 `offset.flush.interval.ms`(기본 60초)마다 `preCommit()`을 부릅니다. 그래서 커밋 간격은 이 값의 배수로 잡아야 합니다.
- 한 TopicPartition의 레코드가 여러 테이블로 나뉘므로, 모든 테이블 커밋이 끝난 뒤에 offset을 반환해야 합니다. 중간에 실패하면 예외를 던져 재처리합니다. upsert라 재처리해도 결과는 같습니다.
- 파티션에 들어온 레코드가 전부 필터링되거나 변환에서 빠지면 그 파티션은 어느 테이블 상태에도 기록되지 않습니다. 이런 파티션의 offset은 Connect가 넘겨준 `current` 값으로 함께 갱신해야 lag이 쌓이지 않습니다.
- 건수 조건(`max-records`)도 함께 두기로 했습니다. 레지스트리와 Parquet 버퍼의 메모리 사용량이 커밋 간격 동안 들어온 키 수에 비례하기 때문입니다.

### 적재 유틸: 스키마 변경 시 writer 교체

```java
public void write(TableState st, List<ChangeRecord> records) {
  if (config.allowFieldAddition()) {
    Schema union = unionSchemas(records);                // 배치에서 한 번만 계산
    if (addNewFields(st.table(), union)) {               // 스키마 커밋이 일어난 경우
      st.table().refresh();
      st.rollWriter(WriterFactory.create(st.table(), config, st.registry()));
      // rollWriter: 이전 writer.complete() 결과를 pending 목록에 보관하고 새 writer로 교체
    }
  }
  for (ChangeRecord r : records) {
    st.writer().write(r.toRecord(st.table().schema(), ...), r.operationCode());
  }
}

public void commit(TableState st) {
  WriteResult last = st.closeWriter();
  RowDelta delta = st.table().newRowDelta();
  for (WriteResult r : st.allResults(last)) {            // 교체된 writer들 + 마지막 writer
    Arrays.stream(r.dataFiles()).forEach(delta::addRows);
    Arrays.stream(r.deleteFiles()).forEach(delta::addDeletes);
  }
  delta.commit();
  st.registry().clear();                                 // 커밋 후에만 비움
}
```

### RegistryEqualityDeltaWriter: 맵을 밖으로

Iceberg의 `BaseTaskWriter.BaseEqualityDeltaWriter`를 복사해 와서 다음 부분만 고치는 방식입니다(Iceberg 1.4.x 기준 구조).

```java
// 변경 전 (Iceberg 내부)
private Map<StructLike, PathOffset> insertedRowMap = StructLikeMap.create(deleteSchema.asStruct());

// 변경 후
private final InsertedRowRegistry registry;              // 생성자로 주입, writer 간 공유

public void write(T row) {
  PathOffset pathOffset = PathOffset.of(dataWriter.currentPath(), dataWriter.currentRows());
  StructLike copiedKey = StructCopy.copy(structProjection.wrap(asStructLike(row)));
  PathOffset previous = registry.put(copiedKey, pathOffset);
  if (previous != null) {
    posDeleteWriter.delete(previous.path, previous.rowOffset, null);   // 같은 커밋 → position delete
  }
  dataWriter.write(row);
}

private boolean internalPosDelete(StructLike key) {
  PathOffset previous = registry.remove(key);
  if (previous != null) {
    posDeleteWriter.delete(previous.path, previous.rowOffset, null);
    return true;
  }
  return false;                                          // 없으면 호출자가 equality delete
}

// close(): 기존에는 여기서 insertedRowMap을 비웠지만, 이제 registry는 비우지 않음
```

- **레지스트리는 테이블별로 하나**이고, 키 타입은 테이블의 identifier 필드(`deleteSchema`)로 만듭니다. 스키마가 바뀌어도 identifier 필드가 그대로면 같은 맵을 계속 쓸 수 있습니다. identifier 필드가 바뀌는 변경이면 먼저 커밋한 뒤 교체해야 합니다.
- **파티션 테이블**(파티션별 delta writer)은 파티션마다 writer가 따로 있습니다. 하지만 레지스트리 키가 id라서 테이블 단위로 하나만 두면 됩니다. 같은 id가 커밋 안에서 다른 파티션으로 옮겨 가도(예: 파티션 시간 컬럼 값 변경) 이전 위치를 position delete로 지울 수 있습니다. 단, 파티션 테이블에서 position delete 파일은 같은 파티션의 data 파일에만 적용되므로, 이 delete는 새 파티션이 아니라 **이전 위치가 속한 파티션의 delete writer**로 써야 합니다. 기존 커넥터 코드는 파티션별로 맵이 따로 있어 이 경우를 놓쳤습니다. 그렇게 라우팅하면 기존 코드보다 더 정확해집니다.
- 이전 writer가 닫은 파일을 가리키는 position delete도 유효합니다. 같은 커밋에 들어가면 sequence number가 같아서 "같거나 작은" 규칙에 맞습니다.

### 함께 정리할 것

- **major mirror 테이블의 이중 writer** snapshot 커넥터와 cdc upsert 커넥터를 시간으로 분리하거나, snapshot은 별도 테이블로 적재한 뒤 Spark `MERGE`로 반영할 계획입니다.
- **순서 값(`__source_ts_ms_ord`) 인코딩** 같은 초 안의 순번이 1000을 넘으면 값이 겹치는 계산([buffer sink 커넥터 + Spark 배치 적재 리뷰](/2026/10/15/buffer-writer-batch-review.html)의 SP3)이 이 커넥터의 이벤트 변환기에도 있습니다.
- **실패 시 writer abort** 커밋 전에 예외가 나면 열린 writer와 교체된 writer의 파일을 모두 `abort()`해서 고아 파일을 남기지 않도록 합니다.
- **컴팩션** 커밋을 묶어도 equality delete는 계속 생깁니다. 「Iceberg 커밋 경합 리뷰」 7장의 증분 컴팩션을 함께 운영해야 합니다. 토스 글 댓글에서도 컴팩션 비용이 미해결 질문으로 남아 있습니다.
{: .items}

## 6. 코드 변경 사항 (2단계: coordinator) {#coord}

테이블당 커밋을 하나로 만들고 exactly-once가 필요해지면 진행하는 단계입니다. Tabular 커넥터의 구조를 따르면 다음 요소가 필요합니다.

<div class="table-wrap" markdown="1">

| 요소 | 내용 |
| --- | --- |
| control topic | coordinator와 worker가 주고받는 이벤트용 토픽: `StartCommit`(1장 토스 구성의 CommitStart), `DataWritten`(파일 목록), `DataComplete`(offset), `CommitComplete` |
| coordinator 선출 | 특정 파티션(예: 첫 토픽의 0번 파티션)을 할당받은 task가 coordinator 역할을 겸함. 리밸런싱 때 넘겨받음 |
| worker 변경 | 1단계의 `preCommit()` 커밋 대신, `StartCommit`을 받으면 writer를 닫고 `WriteResult`를 control topic으로 보냄. 레지스트리는 이 시점에 비움 |
| coordinator 커밋 | 모든 worker의 응답을 모아 테이블당 `RowDelta` 1회. 스냅샷 summary에 커밋한 offset을 기록해서, 재시작할 때 중복 커밋을 막음 |
| **토스 이슈 2 대응** | 타임아웃으로 다음 라운드에 늦게 온 파일은, 새 라운드 커밋 **전에 별도 `RowDelta`로 먼저 커밋**(토스의 preCommit). 두 라운드의 파일이 한 스냅샷에 섞이지 않게 해서 sequence number 순서를 지킴 |
| offset 커밋 | worker는 coordinator가 커밋을 완료한 offset만 Kafka에 커밋(트랜잭션 producer 또는 `preCommit` 반환값) |

</div>

이 부분은 직접 만들기보다 Databricks(Tabular) 커넥터 코드의 coordinator, worker, 커밋 상태 관리 클래스를 참고하거나 포크하는 편이 빠르다고 판단했습니다. 토스도 이 커넥터를 기반으로 수정했습니다. 저장소가 유지보수 중단 상태라는 점은 감안해야 합니다.

## 7. 배치 방식과의 선택 기준 {#choose}

<div class="table-wrap" markdown="1">

| 요구사항 | 적합한 방식 |
| --- | --- |
| mirror 반영 지연 5~10분 이내 | 커넥터 1단계 (토스 방식). equality delete가 생기므로 컴팩션 운영 필수 |
| 반영 지연 15~30분 허용, 읽기 성능과 단순한 테이블 상태가 중요 | buffer + Spark 배치. 「buffer sink 커넥터 + Spark 배치 적재 리뷰」에서 정리한 파일 인계·정합성 개선안(미적용)을 먼저 적용 |
| 이력 테이블(log)만 실시간, mirror는 주기적 | log는 Apache 공식 커넥터(append, exactly-once), mirror는 log에서 Spark `MERGE`. 버퍼 S3 계층과 윈도우 파일 인계 문제가 사라짐 |
| 테이블당 커밋 1회, exactly-once, 다수 토픽 통합 | 커넥터 2단계 또는 Tabular 포크 |

</div>

> **검증할 전제**
>
> source는 처음 AWS DocumentDB였고, 운영 중 MongoDB Atlas로 바뀌었습니다. 토스 글과 이 문서의 분석은 Debezium MongoDB 커넥터의 키와 순서 의미를 전제로 합니다. DocumentDB 기간의 change stream에서 `source.ord`와 키 형식이 MongoDB와 같은지는 확인하지 않았습니다. 같은 구조를 다시 만든다면 1단계 전에 실제 데이터로 검증할 항목입니다.
{: .callout .warn}

## 8. 성과와 기대 효과 {#outcome}

### 기존 구현의 성과

외부 사례와 나란히 놓고 보니, 제 구현에서 무엇이 구조상 해당되지 않았고 무엇이 같은지가 분명해졌습니다. 아래 표의 첫 두 행은 제가 만든 성과가 아니라 비교로 확인한 사실입니다.

<div class="table-wrap" markdown="1">

| 구분 | 확인한 것 |
| --- | --- |
| 정합성 (구조상 해당 없음) | 토스가 운영 중에 겪은 세 가지 중복 문제는 제 커넥터 구조에서 생길 조건이 없었음. 일부러 막은 것이 아니라 커밋을 `put()`마다 한 구조의 부수 효과이고, 같은 구조가 커밋 경합의 원인이었음. Kafka 키가 테이블 id와 같고(이슈 1), 커밋이 `put()` 단위라 writer와 맵의 수명이 커밋과 같음(이슈 2, 3) |
| writer 설계 (같은 라이브러리) | 두 커넥터 모두 writer 핵심부로 Iceberg 라이브러리의 `BaseEqualityDeltaWriter`를 씀. 같은 커밋 안의 중복은 position delete, 이전 커밋의 행은 equality delete로 지우는 규칙은 이 라이브러리 클래스가 정한 것 |
| 구조 전환 (적용함) | buffer + Spark 배치로 바꾸면서 커밋 경합과 equality delete를 함께 없앰. 테이블당 커밋 주체 최대 8개 task → 배치 job 1개, 커밋 몇 초마다 → 10분 윈도우마다 테이블당 1회, equality delete 0. |
| 분석 | 커밋 경합 리뷰에서 개선안으로 정리한 "커밋 묶기"가 이슈 3을 새로 만든다는 점을 이 비교로 찾고, 회귀를 막을 수정 지점(레지스트리)을 정리함 |

</div>

### 개선을 적용하면 얻는 것

제 커넥터에 토스 방식을 적용했을 경우를 예상한 것입니다. 적재 시스템 운영을 종료해 실제로 적용하지는 않았고, 수치는 운영 설정(task 3개, 토픽 1개, 커밋 간격 5분)으로 계산했습니다.

<div class="table-wrap" markdown="1">

| 개선 작업 | 무엇이 바뀌나 | 기존 커넥터 | 적용 후 (예상) | 근거 |
| --- | --- | --- | --- | --- |
| **1단계: 커밋을 5분 간격으로 묶기** | 테이블당 커밋 | 몇 초마다, 최대 8개 writer | 5분에 최대 3회(cdc 커넥터 task 3개 기준. major mirror의 snapshot 커넥터 writer를 분리한다는 전제, 5장). 경합은 사실상 사라짐 | 4장, 5장 |
| **1단계: `insertedRowMap`을 writer 밖 레지스트리로 옮기기** | 같은 커밋 안의 중복 행 | 0. 단, 레지스트리 없이 커밋만 묶으면 스키마 변경 때 발생 | 커밋을 묶어도 0 | 3장, 5장 |
| | 커밋 안에서 파티션을 옮긴 id | 이전 위치를 지우지 못함 | position delete로 정확히 삭제 | 5장 |
| **1단계: `put()`은 쓰기만, 커밋은 `preCommit()`에서** | 실패 시 고아 파일 | 남음 | abort로 정리 | 5장 |
| **2단계: coordinator가 테이블당 한 번만 커밋** | 테이블당 커밋 | 5분에 최대 3회 | 1회 | 6장 |
| | 전달 보장 | at-least-once + upsert 멱등성 | exactly-once (스냅샷에 offset 기록) | 6장 |

</div>

> **대가로 내주는 것**
>
> mirror 반영 지연: 커밋 주기 몇 초(실제 지연 기록 없음) → **5분 이내**. 그래도 배치 방식(최대 15~25분)보다는 빠릅니다. (7장)
{: .callout .warn}

> **측정 방법**
>
> 같은 커밋 안의 중복은 mirror 테이블에서 `GROUP BY id HAVING count(*) > 1`로 바로 확인할 수 있습니다. 1단계를 적용하면 스키마 변경이 있었던 날을 골라 이 쿼리가 0건인지 보는 방식으로 레지스트리가 제대로 동작하는지 검증합니다.
{: .callout .info}

* * *

## 9. 참고 {#refs}

- [토스증권 Iceberg 적용기 #1: CDC 환경은 왜 제대로 동작하지 않을까? (toss.tech, 2025-09-10)](https://toss.tech/article/iceberg-cdc-1)
- [Apache Iceberg Spec: Row-level Deletes (sequence number 적용 규칙)](https://iceberg.apache.org/spec/#row-level-deletes)
- [databricks/iceberg-kafka-connect](https://github.com/databricks/iceberg-kafka-connect) (토스가 사용한 커넥터, 구 tabular-io, 유지보수 중단)
- [apache/iceberg: kafka-connect](https://github.com/apache/iceberg/tree/main/kafka-connect) · [문서](https://iceberg.apache.org/docs/latest/kafka-connect/)
- 연관 문서: [Iceberg 커밋 경합 리뷰](/2026/10/08/iceberg-commit-conflict-review.html) · [buffer sink 커넥터 + Spark 배치 적재 리뷰](/2026/10/15/buffer-writer-batch-review.html)
