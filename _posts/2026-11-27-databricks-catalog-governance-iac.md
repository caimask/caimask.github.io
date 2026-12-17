---
layout: post
title: Databricks 데이터 공간·권한 정책 설계와 Terraform 구현
tags: [Databricks, Unity Catalog, Terraform, Terragrunt, Data Governance, IaC]
author: caimask
---

Databricks(Unity Catalog)에서 "누가 어떤 데이터 공간을 갖고, 누가 무엇을 읽고 바꿀 수 있는가"를 정하는 정책을 설계하고, Terraform·Terragrunt 코드로 구현해 운영하는 기록입니다.

- **정책 문서**: 카탈로그 운영, 관리자 주체, 외부 데이터 연결
- **1차 구현(조직 단위)**: 조직 단위로 카탈로그 안의 스키마를 나눠 주었습니다.
- **2차 구현(product 단위)**: 관리 단위를 프로젝트·제품(product)으로 바꾸고, product 하나가 카탈로그와 권한 묶음 하나가 되도록 다시 만들었습니다.

작성 2026-11-27 · 기간 2026-02 ~ 현재 (단계별 시기는 [6장](#implementation)) · 역할: 정책 제안과 문서 3건 작성, 1·2차 구현(모두 직접 설계·개발)과 운영, 서비스 개발팀 리더 전원 인터뷰와 조직 전체 발표로 합의, 가이드 문서와 서포트 채널 운영 · Databricks(AWS·GCP 두 account) · Unity Catalog · Terraform · Terragrunt
{: .meta}

작업 기록입니다. 무엇을 했는지는 한 페이지 요약인 사례에 있습니다: [Databricks 데이터 공간·권한 정책과 IaC 운영](/portfolio/databricks-governance-iac)
{: .meta}

<div class="summary" markdown="1">

## 요약 {#tldr}

1. **정책** 카탈로그를 용도에 따라 세 등급, Private(원천·작업), Public(공유), 완성 데이터용 등급(이름은 Product로, 관리 단위 product와는 다른 말)으로 나누고, 권한을 조회·개발·관리 세 묶음으로 정했습니다. 관리자 권한을 주는 방식과 외부 데이터(Lakehouse Federation, Delta Sharing)를 노출하는 방식도 문서로 정했습니다.
2. **관리 단위 전환** 조직 단위로 공간과 권한을 주던 방식에서는 조직이 바뀔 때 소유권을 새 담당 조직으로 옮기기 어려웠습니다. 그래서 관리 단위를 조직에서 프로젝트·제품으로, 데이터 공간을 스키마에서 카탈로그로 바꿨습니다.
3. **구현** product 하나를 IaC의 최소 배포 단위로 두고, 신청서 항목과 1:1인 입력만 받는 표준 모듈 하나로 카탈로그·서비스 주체(SP, 프로그램용 계정)·그룹·권한·예산·접근 요청 경로를 함께 만듭니다. 하나의 코드 트리로 AWS·GCP 두 account를 관리하고, 지금 product 8개가 이 모듈로 배포되어 있습니다.
4. **운영하며 고친 것** 무관한 리소스가 apply마다 바뀌는 문제, 그룹을 바꾸면 SP 권한까지 함께 바뀌는 문제, 권한 승인 화면에 그룹이 보이지 않는 문제를 원인부터 짚어 구조로 고쳤고, 결정마다 기록(ADR 23건)을 남겼습니다.
{: .items}

</div>

<div class="toc" markdown="1">

### 목차

1. [배경과 문제](#background)
2. [정책 1: 카탈로그 운영](#catalog-policy)
3. [정책 2: 관리자 주체](#admin-policy)
4. [정책 3: 외부 데이터](#external-policy)
5. [관리 단위 전환: 조직 → product, 스키마 → 카탈로그](#unit)
6. [구현: product 단위 표준 모듈](#implementation)
7. [운영하며 고친 것](#fixes)
8. [당시 가정과 확인한 사실](#assumptions)
9. [적용 상태와 결과](#outcome)
10. [남은 과제](#next)
11. [참고](#refs)

</div>

## 1. 배경과 문제 {#background}

Databricks를 여러 팀이 함께 쓰기 시작하면서 데이터 공간을 어떻게 나누고 권한을 어떻게 줄지 정해야 했습니다. 정해진 규칙 없이 콘솔에서 그때그때 카탈로그와 권한을 만들면 세 가지가 어려워집니다.

- **노출 통제**: 개인정보가 섞인 원천 데이터와 공유해도 되는 정제 데이터가 같은 공간에 있으면, 필요한 사람에게 필요한 만큼만 보여 주기 어렵습니다.
- **소유와 책임**: 어떤 데이터를 누가 관리하는지가 공간 구조에 드러나지 않습니다.
- **재현과 감사**: "이 데이터의 권한 구조는?"이라는 질문에 답하려면 흩어진 카탈로그·그룹·grant를 하나씩 따라가야 합니다.

그래서 정책을 문서로 정하고, 그 정책대로만 리소스가 만들어지도록 IaC로 구현했습니다. 정책은 요청받은 일이 아니라 제가 먼저 제안한 것입니다. 1차 구현은 문서를 정리하기 전에 시작해 문서화와 함께 진행했습니다. 관리 단위를 바꾸는 2차 구현을 앞두고는, 이 방식의 장점을 정리해 조직 전체에 발표하고 팀 리더를 인터뷰해 동의를 얻은 뒤 적용했습니다.

### 합의 과정

2차 구현을 앞두고 발표와 인터뷰로 진행 사항을 공유하고 합의를 얻었습니다. 정책을 쓸 사람은 법인 안에서 서비스 개발을 맡은 팀들이었습니다. 각 팀은 자기가 개발한 서비스에서 나오는 데이터를 분석할 공간과 인프라가 필요했습니다. 제안의 핵심은 기존에 스키마 단위로 나눠 주던 데이터 공간을 카탈로그로 넓히고, 각 팀이 자기 데이터의 권한을 직접 관리하게 하는 것이었습니다.

- **팀 리더 인터뷰** 팀 리더를 한 명씩 인터뷰해, Databricks를 잘 쓰는 방법에 대한 요구와 개발·운영 환경 구성 요청을 모았습니다. 제안 내용에 대한 반대는 없었고, 인터뷰에서 따로 나온 것은 사용 방법 안내와 클라우드 리전 요청이었습니다.
- **지원하지 못한 요청** 개발자가 있는 서울 리전에 개발 환경을 두고, 상용 서비스는 유럽 리전에 둘 수 있는지 묻는 요청이 있었습니다. Databricks on GCP가 서울 리전을 지원하지 않아 개발 환경의 서울 리전은 지원하지 못했고, 이 미지원 사항을 이유와 함께 공유했습니다.
- **가이드 문서** 설정된 환경에서 제공하는 리소스, 팀이 직접 하는 권한 관리, 파이프라인 배포 방법을 가이드 문서로 만들어 제공했습니다.
- **서포트 채널** 이후 질문과 추가 요청은 서포트 채널로 모아 지원했습니다.
{: .items}

## 2. 정책 1: 카탈로그 운영 {#catalog-policy}

### 카탈로그의 세 가지 용도

<div class="table-wrap" markdown="1">

| 카탈로그 | 담는 데이터 | 접근 |
| --- | --- | --- |
| Private | 아직 정제되지 않았거나 비공개로 둘 데이터 (Medallion의 Bronze) | 그룹마다 전용 스키마. 다른 그룹은 볼 수 없음 |
| Public | 정제되었거나 목적이 분명한 공유 데이터 (Silver·Gold) | 그룹마다 전용 스키마. 전체 사용자에게 조회 권한, 다른 workspace에서도 읽을 수 있게 공유 |
| Product | 특정 목적에 맞춰 완성된 데이터 (Gold) | 데이터를 만든 팀이 카탈로그 전체를 관리, 사용자에게는 읽기 권한 |

</div>

### 권한 세트

<div class="table-wrap" markdown="1">

| 이름 | 권한 | 쓰는 곳 |
| --- | --- | --- |
| Data User | `USE_CATALOG`, `USE_SCHEMA`, `BROWSE`, `SELECT`, `EXECUTE` | 조회만. Public·Product의 사용자 |
| Data Developer | `ALL_PRIVILEGES` | Private 스키마에서 여러 사람이 함께 만들고 고칠 때 |
| Data Manager | Data User + `CREATE_SCHEMA`, `CREATE_TABLE` | Product 카탈로그의 소유 팀 |

</div>

표는 정책 문서의 정의입니다. IaC 구현에서는 Product 카탈로그의 소유 그룹에 카탈로그 `ALL_PRIVILEGES`를 주었습니다. 선택해서 켜는 읽기·쓰기 그룹에는 `USE_CATALOG`, `USE_SCHEMA`, `SELECT`, `MODIFY`, `CREATE_TABLE`, `CREATE_SCHEMA`를 주었습니다. Data Manager 정의에 없는 `MODIFY`가 있어서, 다른 사람이 만든 테이블의 데이터도 고칠 수 있습니다.

Private·Public 카탈로그에서는 스키마를 미리 만들어 그룹마다 하나씩 주고, `CREATE_SCHEMA`는 아무에게도 주지 않았습니다. 같은 `ALL_PRIVILEGES`라도 카탈로그 수준에서 주면 스키마 생성 권한이 들어가고, 스키마 수준에서 주면 들어가지 않습니다. 그래서 Data Developer 권한은 각 그룹의 스키마에만 걸었습니다.

### 공유 방식: 테이블, Materialized View, View

Public 카탈로그로 데이터를 공유하는 방법 세 가지를 비교했습니다.

<div class="table-wrap" markdown="1">

| 방식 | 저장 중복 | 원본과 동기화 | 다른 workspace에 연결할 때 |
| --- | --- | --- | --- |
| Public에 원본 테이블을 직접 생성 | 없음 | 해당 없음 | Public만 연결하면 됨 |
| Materialized View로 복제 | 있음 | 주기적 갱신 필요 | Public만 연결하면 됨. 원본 장애와 분리됨 |
| View로 노출 (권장) | 없음 | 자동 | **원본이 있는 Private 카탈로그도 함께 연결해야 함** |

</div>

View를 권장했습니다. 저장 중복이 없고 원본이 바뀌면 따로 작업하지 않아도 맞춰지기 때문입니다. 대신 마지막 열의 제약이 있습니다. 직접 확인해 보니, 원본이 다른 카탈로그에 있는 View를 다른 workspace에서 읽으려면 원본 카탈로그도 그 workspace에 연결해야 했습니다. 그래서 공간을 연결하는 것과 데이터를 읽을 권한을 주는 것을 따로 다뤘습니다. 연결 범위가 넓어져도 권한이 없으면 데이터가 보이지 않으므로, 이 제약이 데이터 노출로 이어지지는 않습니다.

### Product 카탈로그 지정 기준

Product 카탈로그는 "완성된 데이터"에만 주기로 했고, 기준으로 데이터 성숙도와 품질, 소유와 책임, 문서화, 의사결정에 쓰이는지를 들었습니다. 다만 이 기준을 판정하는 구체적인 조건은 정하지 못했고, 문서에도 미확정으로 남겼습니다([남은 과제](#next)).

## 3. 정책 2: 관리자 주체 {#admin-policy}

관리자 한 명이 여러 workspace를 맡는 경우가 많은데, 공통 리소스를 배포하고 권한을 넣을 때 workspace마다 다른 SP를 써야 했습니다. 자격 증명 관리가 중복되고 배포 자동화가 복잡해졌습니다. 그래서 관리 방식을 다음처럼 정했습니다.

- 관리 그룹을 대상 workspace의 사용자로 등록해, 그룹 구성원이 그 workspace에 들어올 수 있게 합니다.
- 관리자와 관리용 SP에 대상 workspace의 관리자 권한을 줍니다. 관리용 SP 하나로 여러 workspace의 공통 리소스를 배포합니다.

정책 문서를 쓸 때는 관리자 권한도 그룹이 아니라 사용자와 SP에 하나씩 직접 주기로 했습니다. Databricks가 "그룹을 통해 간접 할당된 사용자를 추가하면 직접 할당으로 처리되어, 나중에 그룹을 지워도 접근 권한과 관리자 권한이 남는다"고 경고하기 때문입니다.

2차 구현에서는 이 범위를 다시 정했습니다. 권한을 사용자와 SP에 직접 주는 원칙은 dev·prod 환경별 권한을 정확히 가르기 위한 것입니다([SP 권한 문제](#fixes) 참고). 관리자 권한은 이 원칙에서 뺐고, 관리 그룹과 관리용 SP에 줍니다.

## 4. 정책 3: 외부 데이터 {#external-policy}

Databricks 밖에 있는 데이터를 연결하는 두 방식에도 원칙을 정했습니다.

<div class="table-wrap" markdown="1">

| 대상 | 분류 | 노출 방식 | 막으려는 것 |
| --- | --- | --- | --- |
| Foreign Catalog (Lakehouse Federation) | Private처럼 제한 | 일반 사용자에게 직접 권한을 주지 않음. 원천 저장소의 관리자가 카탈로그 소유자가 되어, 필요한 데이터만 Public 카탈로그의 View·Materialized View로 노출 | 원천 DB 과부하(커넥션 풀 고갈, CPU), 외부 클라우드 비용 |
| 공유받은 카탈로그 (Delta Sharing) | 공유받은 데이터 전용 분류 | 직접 접근을 제한하고, 필요한 테이블만 내부 카탈로그에 참조 계층으로 둠. 큰 스캔은 내부 저장소로 복제(CTAS)를 검토 | 원본 저장소의 egress·API 비용 |

</div>

자주 쓰는 외부 데이터는 Materialized View로 내부에 두고, 외부에서 Product 카탈로그까지 이어지는 계보(lineage)를 유지해 원천이 바뀔 때 영향 범위를 바로 볼 수 있게 하는 것도 원칙에 넣었습니다.

## 5. 관리 단위 전환: 조직 → product, 스키마 → 카탈로그 {#unit}

**당시 가정** 그룹을 팀·부서 같은 조직 단위로 만들고, 조직마다 스키마를 하나씩 주면 소유와 책임이 분명해진다고 보았습니다.
{: .q}

1차 구현(조직 단위)은 그렇게 만들었고, 조직 개편을 겪으며 한계가 드러났습니다. 담당이 다른 조직으로 넘어가도 공간과 권한은 이전 조직 그룹에 묶여 있어, 소유권과 권한을 기존 관리 주체에서 새 담당 조직으로 옮기기 어려웠습니다. 데이터 거버넌스 관점에서 소유 경계는 사람이나 조직 구조가 아니라 데이터가 속한 프로젝트·제품 도메인에 맞춰야 한다고 판단했습니다.

<div class="table-wrap" markdown="1">

| 축 | 1차 | 2차 | 이유 |
| --- | --- | --- | --- |
| 그룹의 기준 | 조직(팀·부서) | 프로젝트·제품(product) | 조직이 바뀌어도 소유 경계가 바뀌지 않음 |
| 데이터 공간 | 카탈로그 안의 그룹별 스키마 | product별 카탈로그 | 카탈로그 권한이 하위 스키마·테이블에 상속되어 관리가 단순해지고, 카탈로그마다 저장 위치를 따로 지정해 물리적으로도 분리 |

</div>

적용 절차도 함께 정했습니다. product 담당자가 신청서에 product 이름, 담당자, 알림 채널을 적어 내면, 사용자 계정·그룹 연동을 거쳐 IaC로 product의 데이터 공간·권한·관리용 SP·컴퓨트 리소스를 등록합니다.

## 6. 구현: product 단위 표준 모듈 {#implementation}

<div class="table-wrap" markdown="1">

| 시기 | 단계 | 내용 |
| --- | --- | --- |
| 2026-02 ~ 06 | 1차 구현(조직 단위) | 조직 단위로 데이터 공간을 나눔. 정책 문서 3건을 구현과 함께 정리(2026-03) |
| 2026-05 ~ 06 | 합의 | 2차 구현을 앞두고 서비스 개발팀 리더 전원 인터뷰와 조직 전체 발표 |
| 2026-07 ~ 현재 | 2차 구현(product 단위) | 관리 단위를 product로 바꿔 다시 구현. 조직 단위로 만든 기존 카탈로그 이관, product 8개 운영 |

</div>

### 1차 구현

정책 문서의 템플릿 그대로, yaml 값 파일 하나를 쓰고 apply하면 카탈로그 생성, 그룹별 권한, 그룹별 스키마, workspace 연결이 한 번에 만들어지게 했습니다. 관리자 주체도 같은 방식으로 관리 그룹과 관리용 SP를 만들고 대상 workspace에 등록했습니다. 그룹은 미리 만들어져 있어야 했고, 그룹 생성은 이 과정에 들어가지 않았습니다.

### 2차 구현

조직 단위 관리의 한계는 조직 개편 때 드러났고([5장](#unit)), 실제로 코드를 다시 짠 계기는 조직이 쓸 클라우드 환경이 바뀐 것이었습니다. 다시 구현하는 김에 관리 단위를 product로 바꿨습니다. 조직 단위로 만든 기존 카탈로그도 product 단위 구조로 옮겼습니다. product 하나가 만드는 것은 다음과 같습니다.

```text
account 수준
├── owner 그룹 (+ 선택: 읽기·쓰기 그룹, 읽기 전용 그룹)
├── 환경별 SP (dev, prod) ─ 어떤 그룹에도 넣지 않음
│   └── (선택) GitHub Actions용 OIDC federation 정책
├── 예산 (월 한도를 넣은 경우)
└── 카탈로그 <product>_<env>
    ├── 스키마 bronze / silver / gold (선택)
    ├── 권한 (아래 표)
    ├── 태그 (조직, product, 환경, 분류)
    ├── 환경 간 접근 규칙 (아래 설명)
    └── 접근 요청(RFA) 수신자 = product 담당자

workspace 수준
├── 작업 디렉터리 /<product>
├── secret scope <product>
└── Slack 알림 대상 (선택)
```

<div class="table-wrap" markdown="1">

| 주체 | 카탈로그 권한 | 조건 |
| --- | --- | --- |
| owner 그룹 | `ALL_PRIVILEGES` | 항상 |
| 환경별 product SP | `ALL_PRIVILEGES` (그룹이 아닌 직접 grant) | 항상 |
| 읽기·쓰기 그룹 | `USE_CATALOG`, `USE_SCHEMA`, `MODIFY`, `SELECT`, `CREATE_TABLE`, `CREATE_SCHEMA` | 켠 경우, 지정한 환경만 |
| 읽기 전용 그룹 | `USE_CATALOG`, `USE_SCHEMA`, `SELECT`, `EXECUTE`, `READ_VOLUME` | 켠 경우, 지정한 환경만 |

</div>

그룹에 들어 있지 않은 사용자는 접근 요청을 거쳐야 데이터를 읽을 수 있습니다. 접근 요청은 product 담당자에게 가고, 담당자가 승인 화면에서 요청자를 읽기 그룹에 넣으면 끝납니다.

### 환경 간 접근: dev는 prod를 읽고, prod는 dev를 읽지 않음

두 환경의 역할이 다르므로 접근 방향을 한쪽으로만 열었습니다.

- **개발 환경**은 기존 데이터를 바탕으로 새 데이터를 발굴하는 곳입니다. 그러려면 기반이 되는 상용 데이터가 필요하므로, 개발 환경에서 상용 데이터를 가져다 쓸 수 있게 읽기 접근을 둡니다.
- **상용 환경**은 완성된 데이터가 있는 곳입니다. 완성되지 않은 데이터가 섞여 들면 오염되므로, 다른 공간의 데이터, 특히 개발 중인 데이터에는 접근하지 못하게 막습니다.

이 규칙도 product 모듈이 만드므로, 모든 product가 같은 방향의 접근 구조를 갖습니다.

### 구조에 대한 결정

<div class="table-wrap" markdown="1">

| 결정 | 이유 | 버린 대안 |
| --- | --- | --- |
| product를 IaC의 최소 배포 단위로 둠 | 팀마다 카탈로그·그룹·SP·grant 5~10개를 따로 조립하면 구성이 팀마다 제각각이 되고 감사가 어려움 | 팀이 리소스를 자유롭게 조합, 콘솔 + 스크립트 |
| 모듈 입력은 신청서 항목과 1:1만 둠 | 신청 절차와 코드가 어긋나지 않게. 새 입력은 신청서 개정과 함께만 추가 | 입력을 자유롭게 열기, 신청서를 파싱해 자동 생성 |
| 모듈을 단방향 의존 계층으로 나눔 | 리소스 하나를 감싼 기본 모듈(27종) → 함께 배포되는 묶음 → product·account·workspace 단위 순으로만 의존해 변경 파급을 예측 가능하게 | 하나의 큰 모듈, 유틸 모듈 자유 조합 |
| Terragrunt로 묶고 설정 디렉터리(leaf)마다 state를 나눔 | product 하나의 실패가 다른 product를 막지 않게. provider·backend 설정은 공통 파일 하나에서 생성 | Terraform만 쓰고 root마다 설정 복사, 단일 state |
| 하나의 leaf가 dev와 prod를 함께 관리 | product는 논리적으로 하나. 환경 간 접근 규칙 같은 관계를 한곳에서 표현 | 환경별 leaf (신청 값이 두 곳에 복제됨) |
| 하나의 코드 트리로 AWS·GCP account 관리 | 같은 모듈을 재사용. account 경계는 provider 생성 단계와 모듈의 workspace 필터 두 겹으로 강제 | account별 저장소 (모듈 코드 복제) |
| 자격 증명은 git에서 제외한 파일의 account별 map으로 주입 | secret이 커밋·로그에 남지 않게. CI에서는 secret 없이 OIDC로 인증 | 환경 변수, 평문 tfvars |

</div>

## 7. 운영하며 고친 것 {#fixes}

### apply마다 무관한 리소스가 바뀌는 문제

각 모듈은 workspace를 이름으로 받고, 실제 workspace ID는 data source로 조회했습니다. 그런데 그 모듈이 "변경 중인 다른 모듈"에 `depends_on`으로 걸린 트리 아래에 있으면, Terraform은 data source 조회를 plan이 아니라 apply로 미룹니다. 그러면 workspace ID가 apply 후에야 정해지는 값이 되고, 그 값을 쓰는 카탈로그 grant·workspace 연결·디렉터리 권한이 줄줄이 "바뀔 예정"으로 잡혀 무관한 리소스가 대량으로 바뀌거나 다시 만들어졌습니다.

workspace ID는 바뀌지 않는 고정값이고, 설정 파일에 이미 들어 있었습니다. 문제는 값이 아니라 조회 경로였습니다. 그래서 설정 파일만 읽어 이름 → ID 맵을 내놓는, 아무것에도 의존하지 않는 조회 모듈을 두고 data source 조회를 모두 이것으로 바꿨습니다. ID가 plan 시점에 정해지므로 무관한 리소스가 바뀌던 문제가 사라졌습니다.

### 그룹을 바꾸면 SP 권한까지 함께 바뀌는 문제

읽기·쓰기 그룹을 켜는 변경을 넣자, plan에 SP의 카탈로그 권한 변경이 함께 나타났습니다. 읽기 전용 그룹만 켤 때는 나타나지 않는 비대칭이 단서였고, SP가 그룹 생성·멤버십 경로에 얽혀 있던 것이 원인이었습니다.

SP는 그룹에 넣지 않고, 카탈로그 grant와 디렉터리 권한에 SP를 직접 등록하도록 바꿨습니다. 직접 등록하는 목적은 dev·prod 환경마다 권한을 가진 주체를 정확히 하나로 정하는 것입니다. 환경별 작업이 그 환경의 SP 권한으로만 실행되어야 다른 환경 권한으로 잘못 실행되는 오류가 없습니다. SP 권한은 상수(`ALL_PRIVILEGES`, 디렉터리 `CAN_MANAGE`)로 두고 그룹 옵션을 참조하지 않게 했습니다. SP 권한은 product가 있는 한 있어야 하는 것이지, 그룹이 있느냐에 딸린 것이 아니라고 보았습니다. 덕분에 "이 SP는 왜 이 권한을 갖나"라는 감사 질문에도 grant 한 줄로 답할 수 있습니다.

### 접근 승인 화면에 그룹이 보이지 않는 문제

접근 요청은 product 담당자가 승인 화면에서 요청자를 그룹에 넣는 흐름입니다. 그런데 Databricks는 승인자가 **그 그룹의 멤버일 때만** 그룹을 승인 화면에 보여 줍니다. 담당자에게 그룹 관리자(manager) 역할만 주었더니 그룹이 보이지 않았습니다. 관리 권한과 멤버십은 다른 것이었습니다. 담당자를 읽기·쓰기·읽기 전용 그룹의 멤버이자 관리자로 함께 등록해, account 관리자 도움 없이 담당자가 직접 승인하고 팀원을 추가할 수 있게 했습니다.

### 그 밖의 결정

- **그룹의 workspace 할당은 항상 전 환경** account 수준 그룹을 디렉터리 권한 같은 workspace 리소스에서 쓰려면 먼저 workspace에 할당돼야 합니다. 할당까지 권한 범위에 맞춰 좁히면, 나중에 범위를 넓힐 때 할당이 새로 생기면서 관련 리소스도 함께 변경됩니다. 그래서 할당은 모든 환경에 항상 두고, 권한 범위만 좁히도록 나눴습니다.
- **product 목록을 조회 가능한 테이블로** provider에는 테이블의 행을 관리하는 리소스가 없습니다. product마다 JSON 파일 하나를 Unity Catalog volume에 쓰고, 그 위에 뷰를 두었습니다. 파일 생성·변경·삭제가 행 추가·갱신·삭제로 그대로 이어지고, apply 후에야 정해지는 SP ID도 같은 apply 안에서 들어갑니다.
- **storage credential은 1단계만 코드로** AWS는 클라우드가 먼저 신원(IAM role)을 만들고, GCP는 Databricks가 먼저 신원(GCP 서비스 계정)을 만듭니다. 순서가 반대일 뿐 같은 두 단계입니다. 버킷 권한 부여는 다른 팀 소유라 이 코드가 할 수 없으므로, credential 생성까지만 코드로 하고 권한 요청에 필요한 값을 출력하게 했습니다.
- **받은 Share** provider가 기존 Shared Catalog에 Share를 추가로 붙이는(mount) 기능을 지원하지 않습니다. 카탈로그는 대표 Share 하나로 코드가 만들고, 두 번째 Share부터는 UI로 붙인 뒤 yaml에 기록합니다. Share를 붙인 뒤에는 API가 돌려주는 값이 달라지므로, 카탈로그가 다시 만들어지지 않도록 해당 속성의 생성 후 변경은 무시합니다.
- **CI 인증 정책 동시 생성 실패** SP 하나에 GitHub Actions용 OIDC 인증 정책(federation 정책)을 여러 개 동시에 만들면 하나만 성공하고 나머지가 빈 메시지의 500으로 실패했습니다. provider 저장소에 같은 현상이 이슈로 올라와 있고 API 쪽 문제로 열려 있습니다. 순서를 코드로 강제하지 않고, 이 오류일 때 Terragrunt가 apply를 다시 실행하도록 했습니다.
{: .items}

설계 결정은 결정마다 "의도와 문제 / 방법과 결정 / 결과 / 재평가 조건" 네 절로 기록해 23건을 남겼습니다. 한 번 채택한 기록은 고치지 않고, 결정이 바뀌면 새 기록을 쓰고 서로 연결합니다.

## 8. 당시 가정과 확인한 사실 {#assumptions}

<div class="table-wrap" markdown="1">

| 당시 가정 | 확인한 사실 | 그래서 |
| --- | --- | --- |
| View만 Public에 두면 다른 workspace와 독립적으로 공유된다 | 원본이 다른 카탈로그에 있으면 원본 카탈로그도 그 workspace에 연결해야 함 | 공간 연결과 데이터 읽기 권한을 분리해 노출을 막음 |
| 조직 단위 그룹이면 소유와 책임이 분명하다 | 조직 개편 때 소유권·권한을 이전 조직에서 새 담당 조직으로 옮기기 어려움 | 관리 단위를 product로 전환 |
| data source로 workspace ID를 조회해도 plan이 안정적이다 | `depends_on` 아래에서는 조회가 apply 단계로 미뤄져 무관한 리소스까지 바뀜 | 설정 파일 기반 정적 조회로 교체 |
| SP를 그룹 멤버로 두면 권한 관리가 한곳에 모인다 | 그룹을 바꾸면 SP 실효 권한까지 바뀌고, 그룹이 없는 product에서는 SP가 권한을 잃음 | SP 직접 grant |
| 담당자에게 그룹 관리자 역할을 주면 접근 승인을 할 수 있다 | 승인 화면은 그룹 멤버에게만 그룹을 보여 줌 | 담당자를 멤버이자 관리자로 등록 |

</div>

## 9. 적용 상태와 결과 {#outcome}

<div class="table-wrap" markdown="1">

| 항목 | 상태 |
| --- | --- |
| 카탈로그 운영·관리자 주체 정책 | 문서화, 1차 구현, 2차 구현을 위한 발표·팀 리더 인터뷰로 합의. 조직 단위로 만든 기존 카탈로그는 product 단위 구조로 이관 |
| product 단위 2차 구현 | 운영 중. product 8개(AWS 2, GCP 6)가 같은 모듈로 배포됨. 관리자, 저장소, product 목록, 클러스터 정책, 공유 SQL warehouse, 받은 Share도 같은 트리에서 관리 |
| 외부 데이터 정책 | 문서화. Delta Sharing으로 받은 Share의 카탈로그는 코드로 관리. Foreign Catalog(Lakehouse Federation) 연결은 아직 코드에 없음 |

</div>

결과는 다음과 같습니다.

- **적용 작업 시간** 이전 Terraform 구성은 리소스별·workspace별·법인별로 설정을 따로 관리해, 많은 설정값을 하나하나 직접 써야 했습니다. 적용·배포하고 검증하기까지 30분 ~ 2시간이 걸렸습니다. 확정된 정책에 맞춰 입력을 간소화한 뒤로는 입력 작성부터 배포·검증까지 5 ~ 10분입니다. 운영하며 겪은 범위이고, 따로 측정해 기록한 값은 아닙니다.
- **한 번에 관리하는 리소스** 이전 구성은 리소스별로 코드가 나뉘어 리소스마다 따로 작성했습니다. product 단위 모듈은 product 하나에 필요한 리소스 약 60개(데이터 공간·권한·관리용 SP·컴퓨트 등)를 함께 관리하고, 사용자는 제공된 리소스 안에서 직접 관리합니다.
- **새 product 개설** 새 product는 product용 설정 디렉터리(leaf) 하나를 만들고 신청서 항목을 채운 뒤 PR을 merge하고 apply하는 순서로 열립니다. 모든 product가 같은 카탈로그·권한·SP 구조를 가지므로, 권한 구조를 묻는 질문에 모듈 하나로 답할 수 있습니다.
- **owner 그룹** owner 그룹도 코드로 만들 수 있게 해(기존 product는 그대로 두는 옵션), product를 새로 만드는 과정에서 코드 밖의 그룹 생성 절차를 뺄 수 있게 됐습니다.
- **plan 정리** workspace ID 조회 경로를 바꾼 뒤로, 그 때문에 생기던 무관한 리소스 변경이 plan에서 사라졌습니다.
{: .items}

## 10. 남은 과제 {#next}

- **Product 카탈로그 지정 기준**: 성숙도·소유·문서화·활용이라는 방향만 있고, 판정 조건은 정하지 못했습니다.
- **외부 데이터 정책의 구현**: Foreign Catalog 연결과 그 위의 View 노출을 코드로 옮기는 일이 남아 있습니다.
- **버킷 권한 부여**: 다른 팀 소유 버킷의 권한은 여전히 사람이 요청합니다.
- **CI 인증 정책 동시 생성 문제**: SP 하나에 GitHub Actions용 OIDC 인증 정책을 동시에 여러 개 만들면 하나만 성공합니다. 재시도로 우회하고 있으며, provider 이슈가 해결되면 재시도 규칙을 없앨 수 있습니다.

## 11. 참고 {#refs}

- [Databricks: What are catalogs in Unity Catalog?](https://docs.databricks.com/aws/en/catalogs/)
- [Databricks: Unity Catalog privileges and securable objects](https://docs.databricks.com/aws/en/data-governance/unity-catalog/manage-privileges/privileges)
- [Databricks: Limit catalog access to specific workspaces (workspace binding)](https://docs.databricks.com/aws/en/catalogs/binding)
- [Databricks: What is Lakehouse Federation?](https://docs.databricks.com/aws/en/query-federation/)
- [Delta Sharing](https://delta.io/sharing)
- [Databricks: What is the medallion lakehouse architecture?](https://www.databricks.com/glossary/medallion-architecture)
- [Terragrunt documentation](https://terragrunt.gruntwork.io/docs/)
- [terraform-provider-databricks issue #5826 (federation policy 동시 생성)](https://github.com/databricks/terraform-provider-databricks/issues/5826)
