---
layout: page
title: Portfolio
permalink: /portfolio/
icon: "fa-folder-open"
---

**데이터 엔지니어 · 개발 경력 21년(데이터 분야는 2017년부터)**

- **파이프라인**: CDC·이벤트 스트리밍과 데이터 레이크 입수 파이프라인을 직접 설계·개발하고 운영했습니다.
- **플랫폼**: Databricks의 데이터 공간·권한 정책을 설계해 IaC로 운영하고 있습니다.
- **분석 기반**: 외부 이벤트가 지표에 준 영향을 재는 분석 기반을 직접 제안해 개인적으로 만들고 있습니다.

경력은 [About](/about/)에 있습니다.

## 핵심 역량 {#skills}

<div class="table-wrap" markdown="1">

| 파트 | 분야 | 기술 | 대표 사례 |
| --- | --- | --- | --- |
| 데이터 엔지니어링 | 데이터 플랫폼·거버넌스 | Databricks(Unity Catalog) · Terraform · Terragrunt | 권한 정책을 제안해 조직 합의를 얻고 product 8개를 표준 모듈로 운영 |
| 데이터 엔지니어링 | 이벤트 스트리밍 | Kafka · Kafka Connect · Debezium · Kubernetes(EKS) · Helm | CDC 이벤트 하나를 여러 서비스가 각자 소비하는 구조, 커넥터 개발과 오픈소스 패치 |
| 데이터 엔지니어링 | 데이터 레이크 | Apache Iceberg · Spark · AWS Glue · S3 | 적재가 느려진 원인을 찾아 적재 구조를 바꿈 |
| 데이터 엔지니어링 | 워크플로 | Airflow(AWS MWAA) | 스케줄러 job을 MWAA로 옮겨 입수 대상(테이블·로그)마다 따로 실행·재시도·재처리 |
| 데이터 엔지니어링 | AI 연동 파이프라인 | GCP Workflows · Cloud Run · Cloud Vision · Vertex AI(Gemini) · BigQuery | 상품 이미지에서 OCR·생성형 AI로 검색 키워드를 뽑아 상품 약 5만 개 처리 |
| 분석 기반·데이터 활용 | 분석용 기준 데이터 | Python · Databricks(Jobs, Lakeview) · holidays · BIS 환율 | 13개국 휴일 달력과 휴일 지수 평가 절차를 만들어 분석가와 활용도 확인 |

</div>

사례마다 한 일과 판단을 한 페이지로 정리했고, 진행 과정과 회고는 [작업 기록](#docs)에 따로 남겼습니다.

## 사례 {#cases}

### 데이터 엔지니어링 {#cases-de}

파이프라인과 데이터 플랫폼을 설계·개발하고 운영한 사례입니다.

<div class="steps" markdown="1">

<div class="step" markdown="1">

<span class="when">Databricks · Unity Catalog · Terraform · Terragrunt</span>

### [Databricks 데이터 공간·권한 정책과 IaC 운영](/portfolio/databricks-governance-iac)

- **한 일**: 데이터 공간·권한 정책을 제안해 서비스 개발팀 리더 전원 인터뷰와 조직 전체 발표로 동의를 얻고, 관리 단위를 조직에서 product로 바꿨습니다. product 하나를 추가하면 데이터 공간, 접근 권한, 실행용 서비스 계정이 같은 구조로 만들어지는 표준 모듈을 구현했습니다. 설계 결정 23건은 각각 이유와 함께 기록했습니다.
- **결과**: product 8개(AWS·GCP 두 account)를 같은 모듈로 운영합니다. product 하나(리소스 약 60개)의 적용 작업이 30분 ~ 2시간에서 5 ~ 10분으로 줄었습니다(운영 경험 기준, 따로 측정하지 않음).
- **고친 문제**: 변경할 때마다 무관한 리소스가 함께 바뀌던 문제, 그룹을 바꿀 때 서비스 계정 권한까지 바뀌던 문제, 승인 화면에 그룹이 안 보이던 문제를 구조로 해소했습니다.

</div>

<div class="step" markdown="1">

<span class="when">Kafka · Kafka Connect · Debezium · Kubernetes</span>

### [이벤트 기반 데이터 파이프라인 구축](/portfolio/event-driven-pipeline)

- **한 일**: 원본 DB 변경을 Debezium으로 Kafka에 발행하고, CDC 토픽 하나를 데이터 레이크 적재·내부 API 호출·외부 발행·지연 측정 커넥터가 각자 소비하는 구조를 만들었습니다. 후속 연동은 EKS 위 Kafka Connect 클러스터에서 운영했습니다.
- **판단**: 후속 연동을 Kafka Connect 플러그인으로 통일했습니다. 값이 실제로 바뀐 이벤트만 골라 용도별로 분배하고, 외부 API 호출 실패는 별도 토픽(DLQ)으로 격리했습니다. 설정으로 안 풀리는 문제는 오픈소스(Avro Converter·Debezium) 코드를 직접 고쳤습니다.
- **현재**: 이벤트 발행과 지연 측정은 운영 중이고, 원본 변경부터 Kafka 기록까지 평균 약 0.8초입니다(7일 운영 지표). 분배·트리거 커넥터는 API 연동 요청으로 만든 것이라, API 호출이 필요 없어지면서 운영을 종료했습니다.

</div>

<div class="step" markdown="1">

<span class="when">Kafka Connect · Iceberg · Spark</span>

### [CDC 이벤트를 Iceberg에 적재하는 파이프라인](/portfolio/cdc-iceberg-ingestion)

- **한 일**: 원본 DB(DocumentDB, 이후 MongoDB Atlas)의 CDC 이벤트를 Iceberg에 적재하는 Kafka Connect sink를 만들어 운영했습니다. 적재가 느려지자 원인을 커밋 경합으로 짚고, buffer + Spark 배치 구조로 바꿨습니다.
- **규모**: 컬렉션 16개, 10분 표본 기준 초당 약 720건
- **결과**: 한 테이블에 동시에 커밋하던 writer를 8개에서 1개로, 커밋을 몇 초마다에서 10분마다 1회로 줄였고, 변경마다 따로 쌓이던 삭제용 파일을 없앴습니다.
- **현재**: 분석 요구 사항이 정해지지 않아 조직 결정으로 일몰했습니다.

</div>

<div class="step" markdown="1">

<span class="when">MWAA · AWS Glue · Terraform</span>

### [MWAA 도입을 통한 데이터 입수 파이프라인 관리](/portfolio/mwaa-ingestion-pipeline)

- **한 일**: Glue job 하나가 스케줄러로 동작하던 입수 파이프라인을 MWAA로 옮겼습니다. 환경은 Terraform으로 구성하고, MySQL 설정 row 하나가 DAG 하나가 되게 했습니다.
- **결과**: 여러 원천의 입수 단위(RDB 테이블, MongoDB 컬렉션, Elasticsearch 인덱스 등) 약 350~400개를 DAG 하나당 데이터 레이크 테이블 하나로 입수합니다. 실패하면 대상 단위로 재시도·알림·재처리하고, 실행 이력은 태스크 단위 로그로 남깁니다. 스케줄러용 Glue job 2개는 삭제했습니다.
- **회고**: 대상이 늘며 생긴 DAG 파싱 과부하를 사후에 분석해 개선 순서를 정리했습니다(미적용).
- **현재**: 운영한 뒤 다른 담당자에게 이관했습니다.

</div>

<div class="step" markdown="1">

<span class="when">GCP Workflows · Cloud Vision · Vertex AI · Gemini · BigQuery</span>

### [상품 이미지에서 검색 키워드 추출: OCR·생성형 AI 파이프라인](/portfolio/product-image-keywords)

- **한 일**: 레저 상품 상세 이미지의 글자를 읽어 생성형 AI로 검색 키워드와 요약을 만드는 팀 파이프라인에서, GCP의 OCR·생성형 AI 연동 영역을 설계·구현했습니다.
- **판단**: OCR 한도를 넘는 이미지는 경계를 겹쳐 나눠 읽었고, 생성형 AI는 상품별 호출 대신 요청을 테이블로 쌓아 배치 예측으로 처리했습니다. 요청이 많을 때 건별 호출보다 빨리 끝나고, 호출 비용은 가격표 기준 절반입니다. 응답은 응답 형식으로 구조를 고정하고, 파싱 실패와 중복을 따로 처리했습니다.
- **결과**: 상품 약 5만 개, 하루 300~600개를 처리해 사람이 검수했고, 키워드를 상품 검색에 시범 적용했습니다.
- **현재**: 원본 이미지 오류로 검색 결과가 어긋나 시범 적용에서 빠지면서 정리했습니다.

</div>

</div>

### 분석 기반·데이터 활용 {#cases-analysis}

파이프라인을 만들던 경험을 살려 분석가가 쓸 기준 데이터와 분석 절차를 만들고 있습니다.

<div class="steps" markdown="1">

<div class="step" markdown="1">

<span class="when">Python · Databricks · Lakeview · 데이터 분석</span>

### [글로벌 이벤트 영향도 분석: 휴일·환율 데이터부터](/portfolio/global-event-impact)

- **한 일**: 외부 이벤트가 지표에 준 영향을 같은 기준으로 재는 분석 플랫폼을 구상해 개념 문서로 팀에 공유했습니다. 분석가들의 의견을 근거로, 정식 요구 사항이 생기기 전에 개인적으로 만들기 시작했습니다.
- **첫 구현**: 13개국 휴일 달력, 휴일 지수를 실제 지표와 견줘 고르는 분석 절차, 비교 분석용 환율 적재
- **판단**: 분석 엔진보다 이벤트·영향의 정의와 신뢰도를 먼저 세웠습니다. 발생 여부를 검증할 필요가 없는 휴일부터 시작했고, 나라별 징검다리·관습 휴가도 데이터로 만들었습니다. 지수 후보 16가지는 실제 지표와 견주고 사람이 검토한 것만 적용하며, 휴일 데이터는 버전별로 쌓아 바뀐 점을 확인한 뒤 반영합니다.

</div>

</div>

## 작업 기록과 회고 {#docs}

진행 과정, 판단 근거, 회고를 그대로 남긴 기록입니다. 무엇을 했는지는 위 사례 페이지만으로 파악할 수 있고, 이 기록은 세부 근거가 궁금할 때 보시면 됩니다.

<div class="table-wrap" markdown="1">

| 기록 | 사례 | 내용 |
| --- | --- | --- |
| [상품 이미지에서 검색 키워드를 뽑는 OCR·생성형 AI 파이프라인 설계와 회고](/2026/12/03/product-image-keyword-extraction.html) | 상품 이미지 키워드 추출 | 전체 구조와 역할 분담, 이미지 분할 병합, 배치 예측 전환, 출력 안정화, 회고 |
| [글로벌 이벤트 영향도 분석의 개념 설계와 휴일·환율 데이터 구축](/2026/12/01/global-event-impact-holiday-fx.html) | 글로벌 이벤트 영향도 | 개념 문서의 핵심과 원칙, 휴일 달력과 버전 관리, 지수 평가 방법, 환율 적재 |
| [Databricks 데이터 공간·권한 정책 설계와 Terraform 구현](/2026/11/27/databricks-catalog-governance-iac.html) | Databricks 정책·IaC | 정책 3가지, 관리 단위 전환, 표준 모듈 구조, 운영 중 고친 문제 |
| [CDC 이벤트 분배·트리거·지연 측정 커넥터 설계와 회고](/2026/11/26/cdc-event-distribution-connectors.html) | 이벤트 기반 파이프라인 | 분배·API 호출·지연 측정 커넥터의 설계와 회고 |
| [쿠버네티스 위 Kafka Connect 클러스터 구성과 오픈소스 패치](/2026/10/23/kafka-connect-platform.html) | 이벤트 기반 파이프라인 | 클러스터 구성, 배포 방식, 오픈소스 패치의 이유 |
| [Iceberg 커밋 경합 리뷰](/2026/10/08/iceberg-commit-conflict-review.html) | CDC → Iceberg | 적재가 느려진 원인 분석 |
| [Buffer Writer 배치 적재 리뷰](/2026/10/15/buffer-writer-batch-review.html) | CDC → Iceberg | 바꾼 적재 구조의 성과와 회고 |
| [토스 Iceberg CDC 사례 비교](/2026/10/20/toss-iceberg-cdc-compare.html) | CDC → Iceberg | 공개된 외부 사례와 비교한 회고 |
| [Glue 스케줄러를 MWAA로 옮긴 데이터 입수 파이프라인 전환](/2026/10/23/glue-scheduler-to-mwaa.html) | MWAA 입수 파이프라인 | 전환 과정과 MWAA 구성 |
| [Airflow 동적 DAG 파싱 과부하 리뷰](/2026/10/22/airflow-dynamic-dag-parsing-review.html) | MWAA 입수 파이프라인 | 대상이 늘며 생긴 부하의 분석과 회고 |

</div>

## 기초 기술 노트 {#notes}

2020년에 정리한 기술 노트를 2026년에 보강했습니다. 각 글 끝에 이후 작업에서 다시 만난 부분을 더해 위 사례와 연결했습니다.

<div class="table-wrap" markdown="1">

| 글 | 다룬 내용 | 사례와의 연결 |
| --- | --- | --- |
| [Logstash로 MySQL 데이터를 Kafka로 보내기](/2020/08/06/post-logstash.html) | 쿼리 기반 수집의 한계, 로그 기반 CDC와 비교 | 수집을 CDC로 바꾸면 어려움이 다운스트림의 upsert 반영으로 옮겨 감 |
| [Apache Kafka](/2020/08/20/post-kafka.html) | 파티션·키·순서, offset 커밋과 전달 보장, KRaft | 키 설계와 offset 커밋 시점이 적재 정합성을 정함 |
| [Apache Flink](/2020/09/02/post-flink.html) | 상태와 체크포인트, event time과 watermark, 2단계 커밋 | 단일 committer 구조의 참고 모델 |
| [Apache ZooKeeper](/2020/09/19/post-zookeeper.html) | 과반수, leader 선출과 분산 lock | lock 기반 조율과 Iceberg OCC 커밋의 차이 |
| [Column-oriented Database](/2020/08/27/post-column-db.html) | 컬럼 저장의 장점과 대가, Parquet 구조 | 작은 파일, 삭제 파일, 컴팩션 문제의 뿌리 |
| [AWS VPC](/2020/08/05/post-aws-vpc.html) | Multi-AZ 재설계, endpoint, 저장소 이중화 | S3 데이터 레이크의 네트워크 비용 |
| [GitHub.io 구축하기](/2020/07/30/post-github-io.html) | 이 블로그의 구성과 문서 형식 | — |

</div>
