---
layout: page
title: About Me
permalink: /about/
feature-img: "assets/img/about-header-desk.png"
tags: [About, Archive]
---

**데이터 엔지니어 · 개발 경력 21년(데이터 분야는 2017년부터)**

경력이 길지만 지금도 직접 설계하고 코드를 쓰는 데이터 엔지니어입니다.

- **지금도 실무자**: 이전 회사들에서는 개발 리더와 Technical Lead를 맡았지만, 지금 회사에서는 엔지니어로 일합니다. Kafka Connect 커넥터와 Iceberg 적재(지금은 운영 종료)를 직접 만들어 운영했고, Avro Converter·Debezium 코드를 고쳐 사내 Kafka Connect 이미지에 넣었습니다. 지금은 Databricks 권한 정책의 Terraform 모듈을 구현해 운영합니다.
- **여러 파트를 거친 경력**: 모바일 플랫폼, 게임 서버, 광고 플랫폼, 데이터 플랫폼을 차례로 거쳤습니다. 데이터를 만드는 쪽(서비스·서버)과 쓰는 쪽(분석)이 각각 무엇을 필요로 하는지 이해합니다.
- **협업에서의 강점**: 그래서 다른 팀의 입장을 먼저 듣고 맞추는 일에 익숙합니다. 최근 조직 전체에 영향이 가는 작업에서는 서비스 개발팀 리더 전원을 인터뷰해 데이터 권한 정책에 합의했고, 그룹사 개발자·인프라 관리자와 함께 환경 구성과 공유 방식을 정했습니다.

## 핵심 역량 {#skills}

<div class="table-wrap" markdown="1">

| 파트 | 분야 | 기술 | 근거 |
| --- | --- | --- | --- |
| 데이터 엔지니어링 | 데이터 플랫폼·거버넌스 | Databricks · Unity Catalog · Terraform · Terragrunt | [Databricks 데이터 공간·권한 정책과 IaC 운영](/portfolio/databricks-governance-iac) |
| 데이터 엔지니어링 | 이벤트 스트리밍 | Kafka · Kafka Connect · Debezium · Schema Registry(Avro) | [이벤트 기반 데이터 파이프라인 구축](/portfolio/event-driven-pipeline) |
| 데이터 엔지니어링 | 데이터 레이크 | Apache Iceberg · Spark · AWS Glue · Glue Catalog · S3 | [CDC 이벤트를 Iceberg에 적재하는 파이프라인](/portfolio/cdc-iceberg-ingestion) |
| 데이터 엔지니어링 | 로그 수집·검증 | AWS Kinesis · Lambda · API Gateway · Glue · Athena · JSON Schema | [로그 정의서 기반 서비스 로그 입수](/portfolio/log-definition-ingestion) |
| 데이터 엔지니어링 | 워크플로 | Airflow(AWS MWAA) · Glue job | [Airflow(MWAA)로 옮긴 데이터 입수 파이프라인](/portfolio/mwaa-ingestion-pipeline) |
| 데이터 엔지니어링 | AI 연동 파이프라인 | GCP Workflows · Cloud Run · Cloud Vision · Vertex AI(Gemini) · BigQuery | [상품 이미지에서 검색 키워드 추출](/portfolio/product-image-keywords) |
| 분석 기반·데이터 활용 | 분석용 기준 데이터 | Python · Databricks(Jobs, Lakeview) · holidays(Python 휴일 라이브러리) · BIS(국제결제은행) 환율 | [글로벌 이벤트 영향도 분석: 휴일·환율 데이터부터](/portfolio/global-event-impact) |
| 분석 기반·데이터 활용 | 분석 환경 | JupyterHub · Kubernetes(EKS) · EFS · ArgoCD | [EKS에 올린 JupyterHub 분석 환경 구성](/portfolio/jupyterhub-on-eks) |
| 공통 | 인프라 | Kubernetes(EKS) · Helm · Terraform · Jenkins · CloudWatch · Grafana · Datadog | 위 사례 전반 |
| 공통 | 언어 | Java · Python | |

</div>

## 대표 사례 {#cases}

- **[Databricks 데이터 공간·권한 정책과 IaC 운영](/portfolio/databricks-governance-iac)**: 정책을 제안해 조직 합의를 얻고 표준 Terraform 모듈로 운영
- **[이벤트 기반 데이터 파이프라인 구축](/portfolio/event-driven-pipeline)**: CDC 이벤트 하나를 여러 서비스가 각자 소비하는 Kafka Connect 파이프라인
- **[CDC 이벤트를 Iceberg에 적재하는 파이프라인](/portfolio/cdc-iceberg-ingestion)**: 적재가 느려진 원인을 여러 writer가 한 테이블에 동시에 커밋하며 생긴 경합으로 짚고, 커밋을 한 곳으로 모으는 구조로 전환
- **[상품 이미지에서 검색 키워드 추출](/portfolio/product-image-keywords)**: 상품 이미지의 글자를 읽고(OCR) 생성형 AI로 키워드를 만드는 팀 파이프라인에서 OCR·생성형 AI 연동 부분을 설계·구현

그 밖에 [로그 정의서 기반 서비스 로그 입수](/portfolio/log-definition-ingestion)(운영 종료), [MWAA 입수 파이프라인](/portfolio/mwaa-ingestion-pipeline)(운영 종료), [글로벌 이벤트 영향도 분석](/portfolio/global-event-impact)(휴일 달력 운영 중), [EKS에 올린 JupyterHub 분석 환경](/portfolio/jupyterhub-on-eks)(운영 종료)이 있습니다.

> **[→ 포트폴리오에서 사례별 한 일과 판단, 회고 보기](/portfolio/)**
{: .callout .info}

## 경력 {#career}

### 현 직장 (2020-08 ~ 현재)

조직 개편에 맞춰 시기마다 새 프로젝트를 맡았기 때문에, 직무명과 업무를 시기별로 나눠 적었습니다. 기간이 겹치는 구간은 새 프로젝트를 시작하면서 앞 업무를 함께 맡은 기간입니다.

<div class="table-wrap" markdown="1">

| 기간 | 직무 | 프로젝트와 주요 업무 |
| --- | --- | --- |
| 2025-07 ~ 현재 | Data Engineer | 그룹사 간 지표 공유와 데이터 교환을 위한 Databricks 통합 데이터 플랫폼 구축. 그룹사 개발자·인프라 관리자와 환경 구성·공유 방식을 협의. [Databricks 데이터 공간·권한 정책과 IaC 운영](/portfolio/databricks-governance-iac), [글로벌 이벤트 영향도 분석](/portfolio/global-event-impact) |
| 2025-04 ~ 2025-12 | Software Engineer | Databricks에서 GCS로 데이터를 쓰는 AWS–GCP 간 이동 파이프라인, GCP Workflows 기반 데이터 변환·AI 서비스 연동 파이프라인, Cloud Vision과 생성형 AI로 상품 이미지에서 키워드·요약 추출. [상품 이미지 키워드 추출](/portfolio/product-image-keywords) |
| 2025-01 ~ 2025-03 | Software Engineer | Databricks에서 상품 정보 수집과 룰 기반 태그 추출, Databricks Job으로 ETL 파이프라인 구성 |
| 2024-05 ~ 2024-09 | Software Engineer | GCP 생성형 AI 모델의 일괄 예측 파이프라인, AWS 원천 데이터로 모델 입력을 준비하는 환경, AWS–GCP 간 데이터 전송의 보안 검토와 운영 설계 |
| 2023-08 ~ 현재 | Software Engineer | 데이터 저장소의 변경을 이벤트로 만들고 처리하는 환경 구성, Kafka Connect 환경 구성·운영, 커스텀 커넥터 개발. [이벤트 기반 데이터 파이프라인](/portfolio/event-driven-pipeline), [CDC → Iceberg 적재](/portfolio/cdc-iceberg-ingestion) |
| 2020-08 ~ 2024-09 | Data Engineer | 서비스 로그 정의서 등록·관리 도구(들어온 로그를 정의서로 검증해 정상·오류로 분리), 정형·비정형 데이터 입수 시스템 개발·운영(적재, 스키마 관리), Redash·JupyterHub 분석 도구 제공, 장애 알람과 로그 관리. [로그 정의서 기반 입수](/portfolio/log-definition-ingestion), [MWAA 입수 파이프라인](/portfolio/mwaa-ingestion-pipeline), [EKS에 올린 JupyterHub](/portfolio/jupyterhub-on-eks) |

</div>

### 이전 경력

회사마다 한 포지션에서 시스템을 만들고 운영하며 기능을 넓혔습니다.

<div class="table-wrap" markdown="1">

| 기간 | 소속 · 직무 | 주요 업무 |
| --- | --- | --- |
| 2017-08 ~ 2020-08 | 게임 서비스 기업 · 서버 개발 리더 | 합류 전에 구축된 Kafka·Flink(Hadoop YARN) 실시간 스트리밍 환경 운영, 스트림 잡(게임 데이터를 분석·재구성해 적재)과 Hadoop MapReduce 일 배치 개발, 게임 로그 형식 전환, HBase를 걷어내고 MySQL·Spring Boot 기반으로 옮기는 저장소·처리 구조 전환 주도(Scala → Java), 가공 데이터 제공 API 서버. [회고](/2026/12/08/game-stream-platform-retro.html) |
| 2017-01 ~ 2017-08 | 광고 플랫폼 기업 · 서버 개발 리더 | 광고 연동 시스템(광고 이벤트 수집·적재, 이상 수치 분석), 광고 집행 운영 도구(신규 광고 연동, 이벤트 기반 통계 조회) |
| 2014-08 ~ 2016-12 | 게임 개발사 · Technical Lead | Akka 기반 무중단 업데이트·자동 복구 게임 서버, 게임 라이프사이클·DB 연계·모듈별 복구 로직 개발, 스프린트 단위 작업 관리와 배분 |
| 2005-03 ~ 2014-08 | 모바일 솔루션 기업 · 책임연구원 | WIPI 플랫폼 탑재 단말의 Porting Layer 구축·테스트, Android 응용 프로그램과 IPTV 셋톱박스 시스템 개발 |

</div>
