---
layout: post
title: Airflow(MWAA)로 옮긴 데이터 입수 파이프라인
date: 2026-10-23
tags: [Airflow, MWAA, AWS Glue, Terraform, Data Pipeline]
author: caimask
---

여러 원천의 데이터와 서비스 로그를 S3 데이터 레이크에 입수하는 파이프라인을 직접 만들어 운영했습니다.

- **원천**: MySQL, Elasticsearch, S3 파일, DynamoDB와 서비스 로그
- **전환**: Glue job이 스케줄러로 동작하던 구조(DB 수집용, 로그 수집용 하나씩)를 AWS MWAA(관리형 Airflow)로 옮겨, 입수 대상 하나마다 Airflow DAG 하나가 만들어지게 했습니다.
- **회고**: 대상이 늘면서 Airflow가 DAG을 읽어 들이는 부담이 커진 문제를 사후에 분석해 개선 순서를 정리했습니다(미적용).
- **현재**: 직접 운영한 뒤 같은 구성 그대로 다른 담당자에게 넘겼고, 이후 입수 파이프라인이 Databricks로 옮겨 가면서 이 구성은 폐기됐습니다.

역할: 입수 라이브러리와 Glue 스케줄러 설계·개발, MWAA 환경 구성(Terraform)과 DAG 전환, Glue 4.0 전환, 운영, DAG 파싱 사후 검토
{: .meta}

기간: 2022-10 ~ 2024-09, 회고 2026-10 (MWAA 전환·운영 기간. Spark 기반 입수 라이브러리는 그 전부터 개발해 사용. 단계별 시기는 [진행 경과](#timeline))
{: .meta}

기술: AWS MWAA(Airflow 2.2.2) · AWS Glue · Terraform · Spark · MySQL · Trino · OpenSearch
{: .meta}

<div class="summary" markdown="1">

## 한눈에 보기 {#tldr}

- **문제**: 스케줄러가 Glue job 안에서 스레드와 큐로 실행 판단, 동시성 제어, 선행 작업 대기를 모두 직접 처리했습니다. 대상별 실행 이력이 없었고, 실패한 대상만 다시 돌릴 방법도 없었습니다.
- **판단**: 입수 로직은 그대로 두고 실행 계층만 Airflow로 바꿨습니다. 스케줄러가 하던 실행 시각 판단, 동시 실행 수 제한, 입수 전에 먼저 돌려야 하는 작업(선행 작업) 대기, 재처리를 Airflow의 기본 기능으로 하나씩 옮겼습니다.
- **결과**: 여러 원천의 입수 단위(RDB 테이블, Elasticsearch 인덱스 등) 약 350~400개를 단위마다 DAG 하나로 데이터 레이크 테이블 하나에 입수하게 했습니다. 태스크별 재시도와 실행 기록을 갖췄고, 대상 하나만 골라 재처리할 수 있게 됐습니다. 스케줄러 역할을 하던 Glue job 2개는 삭제했습니다.

</div>

## 문제 {#problem}

Glue Trigger가 매시 스케줄러 job을 깨우면, 스케줄러가 수집 그룹(같은 원천을 묶은 단위)마다 스레드를 띄워 실행할 대상을 고르고, 메모리 안에서 가용 리소스를 계산하며 Spark job을 실행했습니다. 워크플로 엔진이 기본으로 주는 기능을 직접 만들고 있었던 셈입니다. 실패해도 재시도나 알림으로 이어지지 않았고, 대상 하나를 다시 처리하려면 인자를 바꿔 스케줄러 job 전체를 다시 돌려야 했습니다.

## 핵심 판단 {#decisions}

<div class="qa" markdown="1">

<details markdown="1">
<summary>파이프라인 전체를 다시 만들까, 실행 계층만 바꿀까?</summary>

- **판단**: 실행 계층만 교체
- **이유**: 입수 대상을 등록해 두는 설정 테이블, 입수 라이브러리, Spark job을 그대로 둬서 대상 등록 절차가 바뀌지 않고 전환 범위가 작아짐

</details>

<details markdown="1">
<summary>대상을 묶은 DAG 몇 개로 둘까, 대상마다 DAG을 둘까?</summary>

- **판단**: 대상마다 DAG
- **이유**: 대상마다 스케줄, 선행 작업, 재처리 단위가 달라 실패와 재처리를 대상 하나 단위로 다룸

</details>

<details markdown="1">
<summary>동시성·선행 작업을 코드로 유지할까, Airflow 기능을 쓸까?</summary>

- **판단**: Airflow 기능(pool)과 선행 작업 전용 DAG을 씀
- **이유**: 그룹이 쓸 수 있는 리소스와 작업이 쓰는 리소스를 선언만 하면 됨. 선행 작업은 실행 기록을 먼저 확인해, 같은 그룹의 DAG 여러 개가 기다려도 한 번만 실행

</details>

</div>

실행 계층은 가장 널리 쓰이는 Airflow로 하되, 직접 구성하지 않고 AWS의 관리형 서비스 MWAA를 택했습니다. 비용을 내고 Airflow 운영 부담을 AWS에 맡기고, 같은 AWS 안의 사내 서비스와 저장소에 접근하기 쉬운 구조를 만들기 위해서입니다. 환경은 Terraform으로 정의하고, 웹서버는 비공개로 두고 내부 ALB를 거쳐서만 접근하게 했습니다.

## 결과 {#result}

<div class="table-wrap" markdown="1">

| 항목 | 전환 전 (Glue 스케줄러) | 전환 후 (MWAA) | 평가 |
| --- | --- | --- | --- |
| 실행 단위 | 스케줄러 job 1회 안에서 전체 처리 | 대상마다 DAG | <span class="pill ok">개선</span> |
| 동시성 제어 | 스레드·큐·메모리 안의 리소스 계산 | 그룹·원천 유형별 pool | <span class="pill ok">개선</span> |
| 실패 처리 | 재시도·알림 없음 | 태스크 재시도 + 알림 | <span class="pill ok">개선</span> |
| 재처리 | 스케줄러 job 전체 재실행 | 대상 하나만 수동 실행 | <span class="pill ok">개선</span> |
| 실행 이력 | 스케줄러 로그 하나에 섞임 | 태스크 단위 감사 로그 | <span class="pill ok">개선</span> |
| 플러그인·의존성 변경 | S3에 올리면 다음 실행부터 | MWAA 환경 갱신에 약 20분 | <span class="pill warn">감수</span> Airflow 운영을 AWS에 맡긴 대가 |

</div>

## 하위 이슈: DAG 파싱 과부하 {#parsing}

대상마다 DAG을 만들면서 "DAG을 만드는 비용"이 새로 생겼습니다. DAG 파일 하나가 설정 테이블에 등록된 입수 대상마다 DAG을 만들어 DAG 수백 개를 담고, 워커는 태스크를 시작할 때마다 이 파일을 다시 실행합니다. 그래서 파싱 경로에 있는 외부 호출(설정 조회, pool 조회·생성)이 "설정 수 × 파싱 횟수"만큼 늘어났습니다. 설정 조회가 실패하면 그 파일의 DAG이 모두 함께 UI에서 빠지는 문제도 찾았습니다.

개선 순서는 **설정 조회 실패가 다른 DAG에 번지지 않게 막기 → 파싱 중 외부 호출 없애기 → 워커에서는 실행할 DAG 하나만 만들기 → 파일 나누기**로 정했습니다. 파일부터 나누면 파일마다 반복되는 조회도 함께 늘어나므로 마지막에 둡니다. 아직 적용하지 않았습니다.

## 다음 과제 {#next}

- **파싱 과부하 개선 적용** 위 순서대로 적용하고, 파일별 파싱 시간과 태스크 대기 시간을 적용 전후로 비교합니다.
- **Airflow 버전 업그레이드** 워커에서 DAG 하나만 만드는 데 쓰는 `get_parsing_context()`는 Airflow 2.4부터 있어, 2.2.2 환경을 올리는 것이 선행 조건입니다.
{: .items}

> **배운 점**
>
> 스케줄러를 걷어 낸 효과는 코드를 줄인 것보다 **실행 단위를 대상 하나로 바꾼 것**에서 왔습니다. 반대로 대상마다 DAG을 만들자 DAG 생성 비용이 대상 수에 비례해 늘었습니다. 대상 수만큼 반복되는 비용은 설계할 때 먼저 계산해 두었어야 했습니다.
{: .callout .info}

## 진행 경과 {#timeline}

<div class="table-wrap" markdown="1">

| 시기 | 단계 | 내용 |
| --- | --- | --- |
| 2022-10 | MWAA 전환 | 환경 구성(Terraform)과 DAG 전환 |
| 2024-08 ~ 09 | Glue 4.0 전환 | 입수 job 버전 전환 |
| 2024-09 | 이관 | 같은 구성 그대로 다른 담당자에게 넘김 |
| 2026-06 | 폐기 | 입수 파이프라인을 Databricks로 옮기며 폐기 |
| 2026-10 | 회고 | DAG 파싱 과부하 분석과 개선 순서 정리 |

</div>

## 상세 문서 {#docs}

- [Glue 스케줄러를 MWAA로 옮긴 데이터 입수 파이프라인 전환](/2026/10/23/glue-scheduler-to-mwaa.html)<span class="why">전환 전 구조, 옮긴 이유, MWAA 환경 구성, 스케줄러 기능을 Airflow로 대응시킨 방식, Glue 오퍼레이터, Glue 4.0 전환</span>
- [Airflow 동적 DAG 파싱 과부하 리뷰](/2026/10/22/airflow-dynamic-dag-parsing-review.html)<span class="why">파싱 시점과 비용 계산, 발견한 결함, 개선안 코드, 파일 하나와 파일 N개의 비용 계산, 적용 순서</span>
{: .headlines}
