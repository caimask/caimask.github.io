---
layout: page
title: About Me
permalink: /about/
feature-img: "assets/img/test001.png"
tags: [About, Archive]
---

**데이터 엔지니어 · 개발 경력 21년(데이터 분야는 2017년부터)**

CDC·이벤트 스트리밍과 데이터 레이크 입수 파이프라인을 설계·개발하고 운영해 왔습니다. Kafka Connect 플러그인과 오픈소스 패치, Iceberg 적재, Airflow(MWAA) 기반 입수 관리를 직접 만들었습니다. 지금은 Databricks의 데이터 공간·권한 정책을 설계해 Terraform으로 운영하고, 외부 이벤트가 지표에 준 영향을 재는 분석 기반을 직접 제안해 개인적으로 만들고 있습니다. 운영을 마친 시스템도 코드를 다시 읽어 결함과 개선 순서를 문서로 남깁니다.

## 핵심 역량 {#skills}

<div class="table-wrap" markdown="1">

| 파트 | 분야 | 기술 | 근거 |
| --- | --- | --- | --- |
| 데이터 엔지니어링 | 데이터 플랫폼·거버넌스 | Databricks · Unity Catalog · Terraform · Terragrunt | [Databricks 데이터 공간·권한 정책과 IaC 운영](/portfolio/databricks-governance-iac) |
| 데이터 엔지니어링 | 이벤트 스트리밍 | Kafka · Kafka Connect · Debezium · Schema Registry(Avro) | [이벤트 기반 데이터 파이프라인 구축](/portfolio/event-driven-pipeline) |
| 데이터 엔지니어링 | 데이터 레이크 | Apache Iceberg · Spark · AWS Glue · Glue Catalog · S3 | [CDC 이벤트를 Iceberg에 적재하는 파이프라인](/portfolio/cdc-iceberg-ingestion) |
| 데이터 엔지니어링 | 워크플로 | Airflow(AWS MWAA) · Glue job | [MWAA 도입을 통한 데이터 입수 파이프라인 관리](/portfolio/mwaa-ingestion-pipeline) |
| 분석 기반·데이터 활용 | 분석용 기준 데이터 | Python · Databricks(Jobs, Lakeview) · holidays · BIS 환율 | [글로벌 이벤트 영향도 분석: 휴일·환율 데이터부터](/portfolio/global-event-impact) |
| 공통 | 인프라 | Kubernetes(EKS) · Helm · Terraform · Jenkins · CloudWatch · Datadog | 위 사례 전반 |
| 공통 | 언어 | Java · Python | |

</div>

## 대표 사례 {#cases}

**데이터 엔지니어링**

- **[Databricks 데이터 공간·권한 정책과 IaC 운영](/portfolio/databricks-governance-iac)** (2026-02 ~ 현재): 정책을 제안해 조직 전체의 동의를 얻고, product 단위 표준 모듈로 구현해 product 8개를 운영. product 하나의 적용 작업을 30분 ~ 2시간에서 5 ~ 10분으로 줄임.
- **[이벤트 기반 데이터 파이프라인 구축](/portfolio/event-driven-pipeline)** (2023-08 ~ 2025-10): CDC 토픽 하나를 적재·API 호출·지연 측정 커넥터가 각자 소비하는 구조와 Kafka Connect 플러그인 개발.
- **[CDC 이벤트를 Iceberg에 적재하는 파이프라인](/portfolio/cdc-iceberg-ingestion)** (2023-08 ~ 2024-12): Iceberg sink 커넥터를 만들고, 커밋 경합을 짚어 buffer + Spark 배치 구조로 전환.
- **[MWAA 도입을 통한 데이터 입수 파이프라인 관리](/portfolio/mwaa-ingestion-pipeline)** (2022-10 ~ 2024-09): Glue 스케줄러를 MWAA로 옮겨 설정 기반 DAG으로 입수 관리. 이후 다른 담당자에게 이관.

**분석 기반·데이터 활용** (진행 중)

- **[글로벌 이벤트 영향도 분석: 휴일·환율 데이터부터](/portfolio/global-event-impact)** (2026-10 ~ 현재): 분석가들이 필요로 한 외부 이벤트 데이터를 다룰 분석 플랫폼을 구상해 개념 문서를 팀에 공유. 정식 요구 사항이 생기기 전에 개인적으로 13개국 휴일 달력·휴일 지수 평가 절차·환율 적재를 만들고 분석가와 활용도를 확인 중.

전체 목록은 [포트폴리오](/portfolio/)에 있습니다.

## 경력 {#career}

### 현 직장 (2020-08 ~ 현재)

조직 개편에 맞춰 시기마다 새 프로젝트를 맡아 직무명과 업무가 나뉩니다. 기간이 겹치는 구간은 새 프로젝트를 시작하면서 앞 업무를 함께 맡은 기간입니다. 기간은 사례 페이지와 같은 기준(작업 기록)입니다.

<div class="table-wrap" markdown="1">

| 기간 | 직무 | 프로젝트와 주요 업무 |
| --- | --- | --- |
| 2025-07 ~ 현재 | Data Engineer | 그룹사 간 지표 공유와 데이터 교환을 위한 Databricks 통합 데이터 플랫폼 구축. 그룹사 개발자·인프라 관리자와 환경 구성과 공유 방식을 협의. [Databricks 데이터 공간·권한 정책과 IaC 운영](/portfolio/databricks-governance-iac), [글로벌 이벤트 영향도 분석](/portfolio/global-event-impact) |
| 2025-04 ~ 2025-06 | Software Engineer | Databricks에서 GCS로 쓰는 AWS–GCP 간 데이터 이동 파이프라인, GCP Workflows 기반 데이터 변환·AI 서비스 연동 파이프라인, Vision AI와 생성형 AI로 상품 이미지에서 키워드·요약 추출 |
| 2025-01 ~ 2025-03 | Software Engineer | Databricks에서 상품 정보 수집과 룰 기반 태그 추출, Databricks Job으로 ETL 파이프라인 구성 |
| 2024-05 ~ 2024-09 | Software Engineer | GCP 생성형 AI 모델의 일괄 예측 파이프라인, AWS 원천 데이터로 모델 입력을 준비하는 환경, AWS–GCP 간 데이터 전송의 보안 검토와 운영 설계 |
| 2023-08 ~ 2025-10 | Software Engineer | 데이터 저장소의 변경을 이벤트로 만들고 처리하는 환경 구성, Kafka Connect 환경 구성·운영, 커스텀 커넥터 개발. [이벤트 기반 데이터 파이프라인](/portfolio/event-driven-pipeline), [CDC → Iceberg 적재](/portfolio/cdc-iceberg-ingestion) |
| 2020-08 ~ 2024-09 | Data Engineer | 클라이언트 로그 정의·관리 도구(입수 클라이언트 검증, 오류 감지·필터링), 정형·비정형 데이터 입수 시스템 개발·운영(적재, 스키마 관리), Redash·JupyterHub 분석 도구 제공, 장애 알람과 로그 관리. [MWAA 입수 파이프라인](/portfolio/mwaa-ingestion-pipeline) |

</div>

### 이전 경력

회사마다 한 포지션에서 시스템을 만들고 운영하며 기능을 넓혔습니다.

<div class="table-wrap" markdown="1">

| 기간 | 소속 · 직무 | 주요 업무 |
| --- | --- | --- |
| 2017-08 ~ 2020-08 | 게임 서비스 기업 · 서버 개발 리더 | 이벤트 데이터 수집·공급용 Kafka 구축·운영, Flink + Hadoop YARN 기반 실시간 스트리밍 처리(게임 데이터를 분석·재구성해 적재), Hadoop MapReduce 일 배치, 가공 데이터 제공 API 서버 |
| 2017-01 ~ 2017-08 | 광고 플랫폼 기업 · 서버 개발 리더 | 광고 연동 시스템(광고 이벤트 수집·적재, 이상 수치 분석), 광고 집행 back-office(신규 광고 연동, 이벤트 기반 통계 조회) |
| 2014-08 ~ 2016-12 | 게임 개발사 · Technical Lead | Akka 기반 무정비 업데이트·자동 복구 게임 서버, 게임 라이프사이클·DB 연계·모듈별 복구 로직 개발, 스프린트 단위 작업 관리와 배분 |
| 2005-03 ~ 2014-08 | 모바일 솔루션 기업 · 책임연구원 | WIPI 플랫폼 탑재 단말의 Porting Layer 구축·테스트, Android 응용 프로그램과 IPTV 셋톱박스 시스템 개발 |

</div>

## 링크 {#links}

- GitHub: [github.com/caimask](https://github.com/caimask)
