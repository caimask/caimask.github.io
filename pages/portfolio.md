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
| 분석 기반·데이터 활용 | 분석용 기준 데이터 | Python · Databricks(Jobs, Lakeview) · holidays · BIS 환율 | [글로벌 이벤트 영향도](/portfolio/global-event-impact) |

</div>

사례마다 한 일과 판단을 한 페이지로 정리했고, 진행 과정과 회고는 [작업 기록](#docs)에 따로 남겼습니다.

## 대표 사례 {#cases}

지금 운영 중인 것은 Databricks 정책·IaC(product 8개), 이벤트 발행과 지연 측정 커넥터, 휴일 달력입니다. 나머지는 이관·일몰·종료했고, 사례마다 상태를 표시했습니다. 카드 제목을 누르면 사례 요약이 팝업으로 열리고, 거기서 사례 페이지로 들어갈 수 있습니다.

<div class="steps" markdown="1">

<div class="step" markdown="1">

<span class="pill ok">운영 중</span> <span class="when">Databricks · Unity Catalog · Terraform · Terragrunt</span>

### [Databricks 데이터 공간·권한 정책과 IaC 운영](/portfolio/databricks-governance-iac)

- **한 일**: 데이터 공간·권한 정책을 제안해 서비스 개발팀 리더 전원 인터뷰와 조직 전체 발표로 동의를 얻고, product 단위 표준 Terraform 모듈로 구현했습니다.
- **결과**: product 8개(AWS·GCP 두 account)를 같은 모듈로 운영합니다. product 하나(리소스 약 60개)의 적용 작업이 30분 ~ 2시간에서 5 ~ 10분으로 줄었습니다(운영 경험 기준, 따로 측정하지 않음).

</div>

<div class="step" markdown="1">

<span class="pill ok">일부 운영 중</span> <span class="when">Kafka · Kafka Connect · Debezium · Kubernetes</span>

### [이벤트 기반 데이터 파이프라인 구축](/portfolio/event-driven-pipeline)

- **한 일**: 원본 DB 변경을 Debezium으로 Kafka에 발행하고, CDC 토픽 하나를 적재·트리거(내부 API 호출)·외부 발행·지연 측정 커넥터가 각자 소비하는 구조를 EKS 위 Kafka Connect로 운영했습니다. 설정으로 안 풀리는 문제는 오픈소스 코드를 직접 고쳤습니다.
- **결과**: 원본 DB 변경부터 Kafka 레코드가 만들어지기까지 평균 약 0.8초입니다(7일 운영 지표). API 연동용으로 만든 분배·트리거 커넥터는 연동이 필요 없어지면서 운영을 종료했습니다.

</div>

<div class="step" markdown="1">

<span class="pill warn">일몰</span> <span class="when">Kafka Connect · Iceberg · Spark</span>

### [CDC 이벤트를 Iceberg에 적재하는 파이프라인](/portfolio/cdc-iceberg-ingestion)

- **한 일**: CDC 이벤트를 Iceberg에 적재하는 Kafka Connect sink를 만들어 운영했습니다(컬렉션 16개, 10분 표본 기준 초당 약 720건). 적재가 느려지자 원인을 커밋 경합으로 짚고 buffer + Spark 배치 구조로 바꿨습니다.
- **결과**: 한 테이블에 동시에 커밋하던 writer를 최대 8개에서 1개로, 커밋을 몇 초마다에서 10분마다 1회로 줄였고, 변경마다 쌓이던 삭제용 파일을 없앴습니다. 분석 요구 사항이 정해지지 않아 조직 결정으로 일몰했습니다.

</div>

<div class="step" markdown="1">

<span class="pill warn">종료</span> <span class="when">GCP Workflows · Cloud Vision · Vertex AI · Gemini · BigQuery</span>

### [상품 이미지에서 검색 키워드 추출: OCR·생성형 AI 파이프라인](/portfolio/product-image-keywords)

- **한 일**: 상품 상세 이미지의 글자를 읽어 생성형 AI로 검색 키워드를 만드는 팀 파이프라인에서, OCR·생성형 AI 연동 영역을 설계·구현했습니다. 호출은 가격표 기준 비용이 절반인 배치 예측으로 처리했습니다.
- **결과**: 상품 약 5만 개를 처리해 키워드를 상품 검색에 시범 적용했습니다. 원본 이미지 오류로 시범 적용이 끝나 파이프라인 운영을 종료했습니다.

</div>

</div>

## 그 밖의 사례 {#more}

<div class="table-wrap" markdown="1">

| 사례 | 기술 | 한 일과 결과 | 상태 |
| --- | --- | --- | --- |
| [로그 정의서 기반 서비스 로그 입수: 검증부터 데이터 레이크까지](/portfolio/log-definition-ingestion) | AWS Kinesis · Lambda · Glue · JSON Schema | 로그 정의서를 등록하면 검증 기준(JSON Schema)과 데이터 레이크 테이블이 함께 생기는 구조를 팀과 설계하고, 로그 관리 애플리케이션과 수신 Lambda를 개발 | <span class="pill info">이관</span> |
| [MWAA 도입을 통한 데이터 입수 파이프라인 관리](/portfolio/mwaa-ingestion-pipeline) | Airflow(MWAA) · AWS Glue · Terraform | Glue 스케줄러를 MWAA로 옮겨 입수 단위 약 350~400개를 설정 기반 DAG으로 관리 | <span class="pill info">이관</span> |
| [글로벌 이벤트 영향도 분석: 휴일·환율 데이터부터](/portfolio/global-event-impact) | Python · Databricks · Lakeview | 13개국 휴일 달력과 휴일 지수 평가·적용 작업을 만듦. 휴일 달력은 해외 파트너사 서비스 운영 담당자가 운영에 참고, 휴일 지수는 분석가와 활용도 확인 중 | <span class="pill ok">운영 중</span> |

</div>

## 운영하며 고친 것 {#fixes}

회고에서 찾은 결함과 별개로, 운영 중에 드러난 문제를 원인까지 찾아 고친 것들입니다.

<div class="table-wrap" markdown="1">

| 문제 | 원인과 수정 | 사례 |
| --- | --- | --- |
| Terraform apply마다 무관한 권한 리소스가 대량으로 바뀜 | workspace ID 조회가 apply 시점으로 미뤄진 것이 원인. 설정 파일만 읽는 조회 모듈로 바꿔 plan 시점에 정해지게 함 | [Databricks 정책·IaC](/2026/11/27/databricks-catalog-governance-iac.html#fixes) |
| 그룹 설정을 바꾸면 서비스 주체(SP)의 권한도 함께 바뀜 | SP가 그룹 생성 경로에 얽힌 것이 원인. SP를 카탈로그 grant에 직접 등록해 그룹과 분리 | [Databricks 정책·IaC](/2026/11/27/databricks-catalog-governance-iac.html#fixes) |
| 접근 승인 화면에 그룹이 보이지 않음 | 승인자가 그 그룹의 멤버여야 보이는 동작. 담당자를 멤버이자 관리자로 등록해 직접 승인하게 함 | [Databricks 정책·IaC](/2026/11/27/databricks-catalog-governance-iac.html#fixes) |
| Schema Registry 일시 실패로 커넥터 task가 반복해서 멈춤 | Avro Converter가 일시 실패도 재시도하지 않는 예외로 던짐. 코드를 고쳐 런타임의 재시도 경로로 보냄 | [Kafka Connect 패치](/2026/10/23/kafka-connect-platform.html#avro-retry) |
| 큰 본문 필드 때문에 CDC 메시지가 커짐 | Debezium의 필드 제외 설정이 일부 필드명을 거부하고 변경 필드 목록까지 지움. 코드를 고쳐 값만 비우고 변경 여부는 남김 | [Kafka Connect 패치](/2026/10/23/kafka-connect-platform.html#debezium-filter) |
| API 호출에 실패한 레코드가 로그로만 남음 | API 서버 개발팀의 요청으로 실패 레코드를 DLQ 토픽에 남겨, 그 팀이 다시 처리하게 함 | [이벤트 커넥터](/2026/12/04/cdc-event-distribution-connectors.html#trigger) |

</div>

## 작업 기록과 회고 {#docs}

진행 과정, 판단 근거, 회고를 그대로 남긴 기록입니다. 글마다 핵심 판단 하나와 그 이유를 한 줄로 적었습니다. 무엇을 했는지는 위 사례 페이지만으로 파악할 수 있고, 이 기록은 세부 근거가 궁금할 때 보시면 됩니다.

- **이벤트 기반 파이프라인**
  - 후속 시스템 연동은 별도 서비스 대신 Kafka Connect 플러그인으로: offset 관리, 재시도, DLQ를 런타임에 맡기고 플러그인에는 변환과 호출만 남김 → [커넥터 설계와 회고](/2026/12/04/cdc-event-distribution-connectors.html)
  - 설정으로 안 풀리는 문제는 오픈소스 코드를 같은 버전 tag에서 최소로 수정: 대가는 버전을 올릴 때 패치를 다시 옮겨야 한다는 점 → [Kafka Connect 클러스터 구성과 오픈소스 패치](/2026/10/23/kafka-connect-platform.html)
- **CDC → Iceberg**
  - writer마다 몇 초마다 커밋 → 테이블당 한 곳에서 커밋: 느린 원인은 lock이 아니라 OCC 커밋 경합 → [Iceberg 커밋 경합 리뷰](/2026/10/08/iceberg-commit-conflict-review.html)
  - upsert 커넥터 → buffer sink 커넥터 + Spark 배치: equality delete를 없앤 대신 반영 지연이 최대 15~25분으로 늘어남 → [buffer sink 커넥터 + Spark 배치 적재 리뷰](/2026/10/15/buffer-writer-batch-review.html)
  - 회고: 커넥터를 둔 채 커밋만 묶었다면 스키마 변경 때 같은 커밋 안에서 중복 행이 생겼음 → [토스 Iceberg CDC 사례 비교](/2026/10/20/toss-iceberg-cdc-compare.html)
- **Databricks 정책·IaC**
  - 조직 단위 그룹·스키마 → product 단위 카탈로그: 조직 개편 때 소유권을 새 담당 조직으로 옮기기 어려웠음 → [정책 설계와 Terraform 구현](/2026/11/27/databricks-catalog-governance-iac.html)
- **로그 정의서 기반 입수**
  - 추출 요청 대신 서비스가 정의서대로 로그를 남기고 데이터 쪽이 수집·검증·적재: 정의서를 등록하면 검증 기준과 테이블이 함께 생김 → [로그 정의서 기반 검증·적재 구조 설계와 구현](/2026/12/03/log-definition-validation-ingestion.html)
- **상품 이미지 키워드 추출**
  - 상품별 Gemini 호출 → Vertex AI 배치 예측: 당시 가격표 기준 비용이 절반이고, 요청과 응답이 테이블로 남음 → [OCR·생성형 AI 파이프라인 설계와 회고](/2026/12/03/product-image-keyword-extraction.html)
- **글로벌 이벤트 영향도**
  - 엔진보다 이벤트·영향의 정의를 먼저, 이벤트는 휴일부터: 정의 없는 엔진의 숫자는 검증된 숫자와 구분되지 않음 → [개념 설계와 휴일·환율 데이터 구축](/2026/12/01/global-event-impact-holiday-fx.html)
- **MWAA 입수 파이프라인**
  - Glue 스케줄러 → MWAA, 실행 계층만 교체: 설정 테이블·입수 라이브러리·Spark job을 그대로 둬 대상 등록 절차가 바뀌지 않음 → [Glue 스케줄러를 MWAA로 옮긴 전환](/2026/10/23/glue-scheduler-to-mwaa.html)
  - DAG 파일 나누기보다 파싱 경로의 외부 호출 제거가 먼저(미적용 계획): 파일마다 드는 고정 비용이 크면 나눌수록 N배 나빠짐 → [Airflow 동적 DAG 파싱 과부하 리뷰](/2026/10/22/airflow-dynamic-dag-parsing-review.html)

## 기초 기술 노트 {#notes}

예전에 정리한 기술 노트를 보강했습니다. 각 글 끝에 이후 작업에서 다시 만난 부분을 더해 위 사례와 연결했습니다. 이 노트들의 바탕이 된 이전 직장의 게임 데이터 플랫폼 작업은 [데이터 엔지니어링의 출발점: Kafka·Flink 게임 데이터 플랫폼 회고](/2026/12/08/game-stream-platform-retro.html)에 따로 정리했습니다.

<div class="table-wrap" markdown="1">

| 글 | 다룬 내용 | 사례와의 연결 |
| --- | --- | --- |
| [Logstash로 MySQL 데이터를 Kafka로 보내기](/2020/08/06/post-logstash.html) | 쿼리 기반 수집의 한계, 로그 기반 CDC와 비교 | 수집을 CDC로 바꾸면 어려움이 다운스트림의 upsert 반영으로 옮겨 감 |
| [Apache Kafka](/2020/08/20/post-kafka.html) | 파티션·키·순서, offset 커밋과 전달 보장, KRaft | 키 설계와 offset 커밋 시점이 적재 정합성을 정함 |
| [Apache Flink](/2020/09/02/post-flink.html) | 상태와 체크포인트, event time과 watermark, 2단계 커밋 | 단일 committer 구조를 설계할 때 참고 |
| [Apache ZooKeeper](/2020/09/19/post-zookeeper.html) | 과반수, leader 선출과 분산 lock | lock 기반 조율과 Iceberg OCC 커밋의 차이 |
| [Column-oriented Database](/2020/08/27/post-column-db.html) | 컬럼 저장의 장점과 대가, Parquet 구조 | 작은 파일, 삭제 파일, 컴팩션 문제의 뿌리 |
| [AWS VPC](/2020/08/05/post-aws-vpc.html) | Multi-AZ 재설계, endpoint, 저장소 이중화 | S3 데이터 레이크의 네트워크 비용 |
| [GitHub.io 구축하기](/2020/07/30/post-github-io.html) | 이 블로그의 구성과 문서 형식 | — |

</div>

<script src="/assets/js/case-preview.js" defer></script>
