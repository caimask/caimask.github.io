---
layout: page
title: Portfolio
permalink: /portfolio/
icon: "fa-folder-open"
---

<!-- 자리표시자: [대괄호] 안을 실제 정보로 바꿔 주세요. -->
**[이름] · 데이터 엔지니어 · [N]년차** · CDC·이벤트 스트리밍과 데이터 레이크 입수 파이프라인을 직접 설계·개발하고 운영했고, Databricks의 데이터 공간·권한 정책을 설계해 IaC로 운영하고 있습니다. 경력과 연락처는 [About](/about/)에 있습니다.

데이터 파이프라인을 설계·개발하고 운영해 온 기록입니다. 직접 만든 시스템이 어디서 한계에 부딪혔는지 원인을 짚고, 구조를 바꾸거나 개선 순서를 세운 사례를 한 페이지씩 정리했습니다. 각 사례 끝에서 원인 분석과 코드 수준의 검토를 담은 상세 문서로 이어집니다.

기술: Databricks(Unity Catalog) · Kafka · Kafka Connect · Debezium · Apache Iceberg · Spark · Airflow · Kubernetes · Helm · Terraform · Terragrunt · AWS(S3, Glue, Glue Catalog, EKS, MWAA)
{: .meta}

## 사례 {#cases}

<div class="steps" markdown="1">

<div class="step" markdown="1">

<span class="when">Databricks · Unity Catalog · Terraform · Terragrunt</span>

### [Databricks 데이터 공간·권한 정책과 IaC 운영](/portfolio/databricks-governance-iac)

데이터 공간과 권한 정책을 직접 제안해 조직 전체의 동의를 얻고, 관리 단위를 조직에서 product로 바꿔 product 하나가 카탈로그·권한·SP 묶음 하나가 되는 표준 모듈로 구현했습니다.

**결과**: product 8개(AWS·GCP 두 account)를 같은 모듈로 운영, 운영 중 드러난 churn·SP 권한·승인 화면 문제를 구조로 해소, 설계 결정 기록 23건

</div>

<div class="step" markdown="1">

<span class="when">Kafka · Kafka Connect · Debezium · Kubernetes</span>

### [이벤트 기반 데이터 파이프라인 구축](/portfolio/event-driven-pipeline)

원본 DB 변경을 Debezium으로 Kafka에 발행하고, 하나의 CDC 토픽을 데이터 레이크 적재·내부 API 호출·외부 발행·지연 측정이 각자 소비하는 구조를 만들었습니다. 하류 연동은 모두 Kafka Connect 플러그인으로 개발해 EKS 위 클러스터에서 운영했습니다.

**판단**: 하류 연동을 플러그인으로 통일, 실제로 바뀐 변경만 설정 기반으로 분배, 외부 호출 실패는 DLQ로 격리, 설정으로 안 풀리는 문제는 오픈소스(Avro Converter·Debezium) 수정

</div>

<div class="step" markdown="1">

<span class="when">Kafka Connect · Iceberg · Spark</span>

### [CDC 이벤트를 Iceberg에 적재하는 파이프라인](/portfolio/cdc-iceberg-ingestion)

원본 DB(DocumentDB, 이후 MongoDB Atlas)의 CDC 이벤트를 Iceberg에 적재하는 Kafka Connect sink를 만들어 운영했습니다. 커밋 경쟁으로 느려지자 원인을 짚어 buffer + Spark 배치 구조로 바꿨습니다.

**결과**: 테이블당 커밋 주체 8 → 1, 커밋 몇 초마다 → 10분에 2~3회, equality delete 0

</div>

<div class="step" markdown="1">

<span class="when">MWAA · AWS Glue · Terraform</span>

### [MWAA 도입을 통한 데이터 입수 파이프라인 관리](/portfolio/mwaa-ingestion-pipeline)

Glue job 하나가 스케줄러로 동작하던 입수 파이프라인을 MWAA로 옮겼습니다. 환경은 Terraform으로 구성하고, MySQL 설정 row 하나가 DAG 하나가 되게 했습니다. 이후 대상 증가로 생긴 DAG 파싱 과부하를 분석해 개선 순서를 세웠습니다.

**결과**: 대상마다 DAG(로그 수집만 약 300개), 동시성 큐 → pool, 태스크 단위 재시도·감사 로그·대상 단위 재처리, 스케줄러 Glue job 2개 삭제

</div>

</div>

## 상세 문서 {#docs}

<div class="table-wrap" markdown="1">

| 문서 | 사례 | 내용 |
| --- | --- | --- |
| [Databricks 데이터 공간·권한 정책 설계와 Terraform 구현](/2026/11/27/databricks-catalog-governance-iac.html) | Databricks 정책·IaC | 카탈로그·관리자·외부 데이터 정책, 조직 → product 관리 단위 전환, product 단위 표준 모듈과 운영 중 고친 churn·권한 문제 |
| [CDC 이벤트 분배·트리거·지연 측정 커넥터 설계와 회고](/2026/11/26/cdc-event-distribution-connectors.html) | 이벤트 기반 파이프라인 | 실제 변경만 고르는 분배 기준, 설정 기반 다중 분배와 오류 격리, 트리거의 DLQ, 지연 측정, 회고 E1~E3 |
| [쿠버네티스 위 Kafka Connect 클러스터 구성과 오픈소스 패치](/2026/10/23/kafka-connect-platform.html) | 이벤트 기반 파이프라인 | EKS·Helm 클러스터 구성, 커넥터 배포 CI, Avro Converter·Debezium 패치의 원인과 대가 |
| [Iceberg 커밋 경합 리뷰](/2026/10/08/iceberg-commit-conflict-review.html) | CDC → Iceberg | 커넥터가 느렸던 원인, OCC와 lock, 삭제 방식, 테이블 운영 최적화 |
| [Buffer Writer 배치 적재 리뷰](/2026/10/15/buffer-writer-batch-review.html) | CDC → Iceberg | 전환한 구조의 성과와 자기 검토로 찾은 결함, 개선안 |
| [토스 Iceberg CDC 사례 비교](/2026/10/20/toss-iceberg-cdc-compare.html) | CDC → Iceberg | 외부 사례와 비교, 커밋을 묶을 때의 정합성 문제 |
| [Glue 스케줄러를 MWAA로 옮긴 데이터 입수 파이프라인 전환](/2026/10/23/glue-scheduler-to-mwaa.html) | MWAA 입수 파이프라인 | 전환 전 구조, MWAA 환경 구성, 스케줄러 기능을 Airflow로 대응시킨 방식 |
| [Airflow 동적 DAG 파싱 과부하 리뷰](/2026/10/22/airflow-dynamic-dag-parsing-review.html) | MWAA 입수 파이프라인 | 파싱 비용 분석, 발견한 결함, 개선안과 비용 모델 |

</div>

## 기초 기술 노트 {#notes}

2020년에 정리한 기술 노트를 2026년에 보강했습니다. 각 글 끝에 이후 작업에서 다시 만난 부분을 더해 위 사례와 연결했습니다.

<div class="table-wrap" markdown="1">

| 글 | 다룬 내용 | 사례와의 연결 |
| --- | --- | --- |
| [Logstash로 MySQL 데이터를 Kafka로 보내기](/2020/08/06/post-logstash.html) | 쿼리 기반 수집의 한계, 로그 기반 CDC와 비교 | 수집을 CDC로 바꾸면 어려움이 하류의 upsert 반영으로 옮겨 감 |
| [Apache Kafka](/2020/08/20/post-kafka.html) | 파티션·키·순서, offset 커밋과 전달 보장, KRaft | 키 설계와 offset 커밋 시점이 적재 정합성을 정함 |
| [Apache Flink](/2020/09/02/post-flink.html) | 상태와 체크포인트, event time과 watermark, 2단계 커밋 | 단일 committer 구조의 기준 |
| [Apache ZooKeeper](/2020/09/19/post-zookeeper.html) | 과반수, leader 선출과 분산 lock | lock 기반 조율과 Iceberg OCC 커밋의 차이 |
| [Column-oriented Database](/2020/08/27/post-column-db.html) | 컬럼 저장의 장점과 대가, Parquet 구조 | 작은 파일, 삭제 파일, 컴팩션 문제의 뿌리 |
| [AWS VPC](/2020/08/05/post-aws-vpc.html) | Multi-AZ 재설계, endpoint, 저장소 이중화 | S3 데이터 레이크의 네트워크 비용 |
| [GitHub.io 구축하기](/2020/07/30/post-github-io.html) | 이 블로그의 구성과 문서 형식 | — |

</div>
