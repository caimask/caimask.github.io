---
layout: page
title: About Me
permalink: /about/
feature-img: "assets/img/test001.png"
tags: [About, Archive]
---

<!-- 자리표시자: [대괄호] 안의 내용을 실제 정보로 바꿔 주세요. 이 주석은 화면에 보이지 않습니다. -->

**데이터 엔지니어 · [N]년차**

CDC·이벤트 스트리밍과 데이터 레이크 입수 파이프라인을 설계·개발하고 운영해 왔습니다. Kafka Connect 플러그인과 오픈소스 패치, Iceberg 적재, Airflow(MWAA) 기반 입수 관리를 직접 만들었습니다. 지금은 Databricks의 데이터 공간·권한 정책을 설계해 Terraform으로 운영하고, 외부 이벤트가 지표에 준 영향을 재는 분석 기반을 직접 제안해 개인적으로 만들고 있습니다. 운영을 마친 시스템도 코드를 다시 읽어 결함과 개선 순서를 문서로 남깁니다.

[한 줄 소개: 일하는 방식이나 지향점. 예) "만든 시스템의 한계를 숫자와 코드로 설명할 수 있는 엔지니어를 지향합니다."]

## 핵심 역량 {#skills}

<div class="table-wrap" markdown="1">

| 파트 | 분야 | 기술 | 근거 |
| --- | --- | --- | --- |
| 데이터 엔지니어링 | 데이터 플랫폼·거버넌스 | Databricks · Unity Catalog · Terraform · Terragrunt | [Databricks 데이터 공간·권한 정책과 IaC 운영](/portfolio/databricks-governance-iac) |
| 데이터 엔지니어링 | 이벤트 스트리밍 | Kafka · Kafka Connect · Debezium · Schema Registry(Avro) | [이벤트 기반 데이터 파이프라인 구축](/portfolio/event-driven-pipeline) |
| 데이터 엔지니어링 | 데이터 레이크 | Apache Iceberg · Spark · AWS Glue · Glue Catalog · S3 | [CDC 이벤트를 Iceberg에 적재하는 파이프라인](/portfolio/cdc-iceberg-ingestion) |
| 데이터 엔지니어링 | 워크플로 | Airflow(AWS MWAA) · Glue job | [MWAA 도입을 통한 데이터 입수 파이프라인 관리](/portfolio/mwaa-ingestion-pipeline) |
| 분석 기반·데이터 활용 | 분석용 기준 데이터 | Python · Databricks(Jobs, Lakeview) · holidays · BIS 환율 | [글로벌 이벤트 영향도 분석: 휴일·환율 데이터부터](/portfolio/global-event-impact) |
| 공통 | 인프라 | Kubernetes(EKS) · Helm · Terraform · Jenkins · CloudWatch | 위 사례 전반 |
| 공통 | 언어 | Java · Python · [그 밖의 언어] | |

</div>

## 대표 사례 {#cases}

**데이터 엔지니어링**

- **[Databricks 데이터 공간·권한 정책과 IaC 운영](/portfolio/databricks-governance-iac)** (2026-02 ~ 현재): 정책을 제안해 조직 전체의 동의를 얻고, product 단위 표준 모듈로 구현해 product 8개를 운영.
- **[이벤트 기반 데이터 파이프라인 구축](/portfolio/event-driven-pipeline)** (2023-08 ~ 2025-10): CDC 토픽 하나를 적재·API 호출·지연 측정 커넥터가 각자 소비하는 구조와 Kafka Connect 플러그인 개발.
- **[CDC 이벤트를 Iceberg에 적재하는 파이프라인](/portfolio/cdc-iceberg-ingestion)** (2023-08 ~ 2024-12): Iceberg sink 커넥터를 만들고, 커밋 경합을 짚어 buffer + Spark 배치 구조로 전환.
- **[MWAA 도입을 통한 데이터 입수 파이프라인 관리](/portfolio/mwaa-ingestion-pipeline)** (2022-10 ~ 2024-09): Glue 스케줄러를 MWAA로 옮겨 설정 기반 DAG으로 입수 관리. 이후 다른 담당자에게 이관.

**분석 기반·데이터 활용** (진행 중)

- **[글로벌 이벤트 영향도 분석: 휴일·환율 데이터부터](/portfolio/global-event-impact)** (2026-10 ~ 현재): 분석가들이 필요로 한 외부 이벤트 데이터를 다룰 분석 플랫폼을 구상해 개념 문서를 팀에 공유. 정식 요구 사항이 생기기 전에 개인적으로 13개국 휴일 달력·휴일 지수 평가 절차·환율 적재를 만들고 분석가와 활용도를 확인 중.

전체 목록은 [포트폴리오](/portfolio/)에 있습니다.

## 경력 {#career}

<div class="table-wrap" markdown="1">

| 기간 | 회사 · 팀 | 역할과 주요 업무 |
| --- | --- | --- |
| [YYYY-MM] ~ 현재 | [회사] · [팀] | 데이터 엔지니어. 위 대표 사례의 파이프라인 설계·개발·운영 |
| [YYYY-MM] ~ [YYYY-MM] | [회사] · [팀] | [직무]. [주요 업무 한 줄] |
| [YYYY-MM] ~ [YYYY-MM] | [회사] · [팀] | [직무]. [주요 업무 한 줄] |

</div>

## 학력 · 자격 {#education}

- [학교 · 전공 · 졸업 연도]
- [자격증 또는 교육 과정 · 취득 연도]

## 연락처 {#contact}

- GitHub: [github.com/caimask](https://github.com/caimask)
- Email: [이메일 주소]
- LinkedIn: [링크]
