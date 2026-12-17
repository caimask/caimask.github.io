---
layout: page
title: Portfolio
permalink: /portfolio/
feature-img: "assets/img/portfolio-header-servers.jpg"
icon: "fa-folder-open"
---

**데이터 엔지니어 · 개발 경력 21년(데이터 분야는 2017년부터)**

- **파이프라인**: CDC·이벤트 스트리밍과 데이터 레이크 입수 파이프라인을 직접 설계·개발하고 운영했습니다.
- **플랫폼**: Databricks의 데이터 공간·권한 정책을 설계해 IaC로 운영하고 있습니다.
- **분석 기반**: 외부 이벤트가 지표에 준 영향을 재는 분석 기반을 제안해 만들고 있습니다. 첫 결과인 휴일 달력은 해외 파트너사의 서비스 운영 담당자가 운영에 참고합니다.

경력은 [About](/about/)에 있습니다.

## 핵심 역량 {#skills}

<div class="table-wrap" markdown="1">

| 파트 | 분야 | 기술 | 사례 |
| --- | --- | --- | --- |
| 데이터 엔지니어링 | 데이터 플랫폼·거버넌스 | Databricks(Unity Catalog) · Terraform · Terragrunt | [Databricks 정책·IaC](/portfolio/databricks-governance-iac) |
| 데이터 엔지니어링 | 이벤트 스트리밍 | Kafka · Kafka Connect · Debezium · Kubernetes(EKS) · Helm | [이벤트 기반 파이프라인](/portfolio/event-driven-pipeline) |
| 데이터 엔지니어링 | 데이터 레이크 | Apache Iceberg · Spark · AWS Glue · S3 | [CDC → Iceberg 적재](/portfolio/cdc-iceberg-ingestion) |
| 데이터 엔지니어링 | 로그 수집·검증 | AWS Kinesis · Lambda · API Gateway · Glue · Athena · JSON Schema | [로그 정의서 기반 입수](/portfolio/log-definition-ingestion) |
| 데이터 엔지니어링 | 워크플로 | Airflow(AWS MWAA) | [MWAA 입수 파이프라인](/portfolio/mwaa-ingestion-pipeline) |
| 데이터 엔지니어링 | AI 연동 파이프라인 | GCP Workflows · Cloud Run · Cloud Vision · Vertex AI(Gemini) · BigQuery | [상품 이미지 키워드 추출](/portfolio/product-image-keywords) |
| 분석 기반·데이터 활용 | 분석용 기준 데이터 | Python · Databricks(Jobs, Lakeview) · holidays(Python 휴일 라이브러리) · BIS(국제결제은행) 환율 | [글로벌 이벤트 영향도](/portfolio/global-event-impact) |
| 분석 기반·데이터 활용 | 분석 환경 | JupyterHub · Kubernetes(EKS) · EFS · ArgoCD | [EKS에 올린 JupyterHub](/portfolio/jupyterhub-on-eks) |

</div>

사례마다 한 일과 판단을 한 페이지로 정리했고, 진행 과정과 회고는 [작업 기록](#docs)에 따로 남겼습니다.

## 대표 사례 {#cases}

지금 운영 중인 것은 Databricks 데이터 공간·권한 정책, 원본 DB 변경을 Kafka로 발행하는 커넥터와 그 수집 지연을 재는 커넥터, 휴일 달력입니다. 나머지는 다른 담당자에게 넘긴 뒤 또는 조직 결정에 따라 운영을 종료했고, 사례마다 상태를 표시했습니다.

<div class="steps case-cards" markdown="1">

<div class="step" markdown="1">

<span class="pill ok">운영 중</span> <span class="when">Databricks · Unity Catalog · Terraform · Terragrunt</span>

### [Databricks 데이터 공간·권한 정책과 IaC 운영](/portfolio/databricks-governance-iac)

데이터가 속한 서비스·제품(product)마다 데이터 공간과 권한을 같은 Terraform 모듈로 만들어 8개 운영. product 하나를 추가하는 작업 30분 ~ 2시간 → 5 ~ 10분(운영 경험 기준)
{: .outcome}

</div>

<div class="step" markdown="1">

<span class="pill ok">일부 운영 중</span> <span class="when">Kafka · Kafka Connect · Debezium · Kubernetes</span>

### [이벤트 기반 데이터 파이프라인 구축](/portfolio/event-driven-pipeline)

원본 DB 변경부터 Kafka 레코드 생성까지 평균 약 0.8초(7일 운영 지표)
{: .outcome}

</div>

<div class="step" markdown="1">

<span class="pill warn">운영 종료</span> <span class="when">Kafka Connect · Iceberg · Spark</span>

### [CDC 이벤트를 Iceberg에 적재하는 파이프라인](/portfolio/cdc-iceberg-ingestion)

한 테이블에 몇 초마다 동시에 커밋하던 writer 최대 8개를 배치 job 1개로 모아 10분마다 1회 커밋. 적재가 느려지던 경합을 없앤 대신 반영은 최대 15~25분 늦어짐
{: .outcome}

</div>

<div class="step" markdown="1">

<span class="pill warn">운영 종료</span> <span class="when">GCP Workflows · Cloud Vision · Vertex AI · Gemini · BigQuery</span>

### [상품 이미지에서 검색 키워드 추출: OCR·생성형 AI 파이프라인](/portfolio/product-image-keywords)

상품 약 5만 개를 처리해 키워드를 상품 검색에 시범 적용
{: .outcome}

</div>

</div>

## 그 밖의 사례 {#more}

<div class="table-wrap" markdown="1">

| 사례 | 기술 | 한 일과 결과 | 상태 |
| --- | --- | --- | --- |
| [로그 정의서 기반 서비스 로그 입수: 검증부터 데이터 레이크까지](/portfolio/log-definition-ingestion) | AWS Kinesis · Lambda · Glue · JSON Schema | 로그 정의서를 등록하면 검증 기준(JSON Schema)과 데이터 레이크 테이블이 함께 생기는 구조를 팀과 설계하고, 로그 관리 애플리케이션과 수신 Lambda를 개발 | <span class="pill warn">운영 종료</span> |
| [Airflow(MWAA)로 옮긴 데이터 입수 파이프라인](/portfolio/mwaa-ingestion-pipeline) | Airflow(MWAA) · AWS Glue · Terraform | Glue job이 스케줄러 역할을 하던 구조를 MWAA(관리형 Airflow)로 옮겨, 입수 대상 약 350~400개를 대상마다 DAG 하나로 실행·재처리. 다른 담당자에게 넘긴 뒤 Databricks로 옮겨 가며 운영 종료 | <span class="pill warn">운영 종료</span> |
| [글로벌 이벤트 영향도 분석: 휴일·환율 데이터부터](/portfolio/global-event-impact) | Python · Databricks · Lakeview | 13개국 휴일 달력, 휴일 지수(그 주가 얼마나 쉬는 주인지 나타낸 숫자)를 사내 지표와 견줘 고르는 작업, 통화 9종 환율 적재를 만듦. 휴일 달력은 해외 파트너사 서비스 운영 담당자가 운영에 참고, 휴일 지수는 분석가와 활용도 확인 중 | <span class="pill ok">운영 중</span> |
| [EKS에 올린 JupyterHub 분석 환경 구성](/portfolio/jupyterhub-on-eks) | JupyterHub · Kubernetes(EKS) · EFS · ArgoCD | 단일 서버 JupyterHub를 EKS로 옮겨 사용자마다 노트북 pod를 실행하고, 노트북 노드는 0개부터 늘리는 구조로 운영. SQL 기반 분석이 주로 쓰여 운영 종료 | <span class="pill warn">운영 종료</span> |

</div>

## 운영하며 고친 것 {#fixes}

사례 회고에서 찾은 결함과 별개로, 운영 중에 드러난 문제를 원인까지 찾아 고친 것들입니다.

<div class="table-wrap" markdown="1">

| 문제 | 원인과 수정 | 사례 |
| --- | --- | --- |
| Terraform apply마다 무관한 권한 리소스가 대량으로 바뀜 | workspace ID 조회가 apply 시점으로 미뤄진 것이 원인. 설정 파일만 읽는 조회 모듈로 바꿔 plan 시점에 정해지게 함 | [Databricks 정책·IaC](/2026/11/27/databricks-catalog-governance-iac.html#fixes) |
| 그룹 설정을 바꾸면 프로그램용 계정인 서비스 주체(SP)의 권한도 함께 바뀜 | SP를 그룹 멤버로 넣어 둔 것이 원인. SP는 그룹에 넣지 않고 카탈로그 권한을 직접 부여 | [Databricks 정책·IaC](/2026/11/27/databricks-catalog-governance-iac.html#fixes) |
| 접근 승인 화면에 그룹이 보이지 않음 | 승인자가 그 그룹의 멤버여야 보이는 동작. 담당자를 멤버이자 관리자로 등록해 직접 승인하게 함 | [Databricks 정책·IaC](/2026/11/27/databricks-catalog-governance-iac.html#fixes) |
| Schema Registry 일시 실패로 커넥터 task가 반복해서 멈춤 | Avro Converter가 일시 실패도 재시도하지 않는 예외로 던짐. 코드를 고쳐 런타임의 재시도 경로로 보냄 | [Kafka Connect 패치](/2026/10/23/kafka-connect-platform.html#avro-retry) |
| 큰 본문 필드 때문에 CDC 메시지가 커짐 | Debezium의 필드 제외 설정이 일부 필드명을 거부하고 변경 필드 목록까지 지움. 코드를 고쳐 값만 비우고 변경 여부는 남김 | [Kafka Connect 패치](/2026/10/23/kafka-connect-platform.html#debezium-filter) |
| API 호출에 실패한 레코드가 로그로만 남음 | API 서버 개발팀의 요청으로 실패 레코드를 DLQ 토픽에 남겨, 그 팀이 다시 처리하게 함 | [이벤트 커넥터](/2026/12/04/cdc-event-distribution-connectors.html#trigger) |

</div>

## 작업 기록과 회고 {#docs}

진행 과정, 판단 근거, 회고를 남긴 기록입니다. 글마다 결론 하나를 제목으로 뽑았습니다.

- [느린 원인은 lock이 아니라 커밋 경합이었다](/2026/10/08/iceberg-commit-conflict-review.html)<span class="why">writer 최대 8개가 한 테이블에 몇 초마다 커밋하며 서로 다툼 → 테이블당 한 곳에서 10분마다 커밋 · CDC → Iceberg</span>
- [커밋만 묶었다면 중복 행이 생겼을 것이다](/2026/10/20/toss-iceberg-cdc-compare.html)<span class="why">외부 사례와 비교한 회고. 커넥터는 두고 커밋 주기만 늘렸다면, 스키마가 바뀔 때 같은 커밋 안에서 중복 행이 생길 수 있었음 · CDC → Iceberg</span>
- [권한은 조직이 아니라 product에 묶었다](/2026/11/27/databricks-catalog-governance-iac.html)<span class="why">조직 개편 때 소유권을 옮기기 어려웠음 → 데이터가 속한 서비스·제품(product)마다 카탈로그 하나 · Databricks 정책·IaC</span>
- [연동은 별도 서비스가 아니라 Kafka Connect 플러그인으로 만들었다](/2026/12/04/cdc-event-distribution-connectors.html)<span class="why">offset·재시도·DLQ는 런타임에 맡기고 플러그인에는 변환과 호출만 · 이벤트 기반 파이프라인</span>
- [DAG 파일을 나누기 전에 파싱 중 외부 호출부터 빼야 한다](/2026/10/22/airflow-dynamic-dag-parsing-review.html)<span class="why">DAG 파일을 읽을 때마다 설정 조회 같은 외부 호출이 반복되어, 호출을 빼기 전에 파일을 나누면 호출이 그만큼 늘어남(개선은 미적용) · MWAA 입수 파이프라인</span>
- [분석 엔진보다 이벤트 정의가 먼저다](/2026/12/01/global-event-impact-holiday-fx.html)<span class="why">이벤트 정의 없이 분석부터 만들면 틀린 이벤트로도 그럴듯한 숫자가 나옴 → 발생 여부가 확실한 휴일부터 · 글로벌 이벤트 영향도</span>
{: .headlines}

그 밖의 기록: [buffer sink + Spark 배치 리뷰](/2026/10/15/buffer-writer-batch-review.html) · [Kafka Connect 구성과 오픈소스 패치](/2026/10/23/kafka-connect-platform.html) · [Glue 스케줄러 → MWAA 전환](/2026/10/23/glue-scheduler-to-mwaa.html) · [로그 정의서 기반 검증·적재](/2026/12/03/log-definition-validation-ingestion.html) · [상품 이미지 OCR·생성형 AI 파이프라인](/2026/12/03/product-image-keyword-extraction.html) · [EKS에 올린 JupyterHub 분석 환경](/2026/12/11/jupyterhub-on-eks.html)
{: .more-docs}

## 기초 기술 노트 {#notes}

예전에 정리한 기술 노트를 보강했습니다. 각 글 끝에 이후 작업에서 다시 만난 부분을 더해 위 사례와 연결했습니다. 이 노트들의 바탕이 된 이전 직장의 게임 데이터 플랫폼 작업은 [데이터 엔지니어링의 출발점: Kafka·Flink 게임 데이터 플랫폼 회고](/2026/12/08/game-stream-platform-retro.html)에 따로 정리했습니다.

<div class="table-wrap" markdown="1">

| 글 | 다룬 내용 | 사례와의 연결 |
| --- | --- | --- |
| [Logstash로 MySQL 데이터를 Kafka로 보내기](/2020/08/06/post-logstash.html) | 쿼리 기반 수집의 한계, 로그 기반 CDC와 비교 | 수집을 CDC로 바꾸면 어려움이 받는 쪽의 upsert 반영으로 옮겨 감 |
| [Apache Kafka](/2020/08/20/post-kafka.html) | 파티션·키·순서, offset 커밋과 전달 보장, KRaft | 키 설계와 offset 커밋 시점이 적재 정합성을 정함 |
| [Apache Flink](/2020/09/02/post-flink.html) | 상태와 체크포인트, event time과 watermark, 2단계 커밋 | 테이블당 한 곳에서만 커밋하는 구조를 설계할 때 참고 |
| [Apache ZooKeeper](/2020/09/19/post-zookeeper.html) | 과반수, leader 선출과 분산 lock | lock 기반 조율과 Iceberg OCC 커밋의 차이 |
| [Column-oriented Database](/2020/08/27/post-column-db.html) | 컬럼 저장의 장점과 대가, Parquet 구조 | 작은 파일, 삭제 파일, 컴팩션 문제의 뿌리 |
| [AWS VPC](/2020/08/05/post-aws-vpc.html) | Multi-AZ 재설계, endpoint, 저장소 이중화 | S3 데이터 레이크의 네트워크 비용 |
| [GitHub.io 구축하기](/2020/07/30/post-github-io.html) | 이 블로그의 구성과 문서 형식 | — |

</div>
