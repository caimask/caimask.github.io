---
layout: post
title: Databricks 데이터 공간·권한 정책과 IaC 운영
date: 2026-12-01
tags: [Databricks, Unity Catalog, Terraform, Terragrunt, Data Governance]
author: caimask
---

Databricks(Unity Catalog)에서 누가 어떤 데이터 공간을 갖고, 누가 무엇을 읽고 바꿀 수 있는지를 정하는 정책을 직접 제안하고 문서로 만들었습니다. 장점을 정리해 조직 전체에 발표해 동의를 얻었고, 정책대로만 리소스가 만들어지도록 Terraform·Terragrunt로 구현했습니다. 1차 구현은 정책 문서를 정리하기 전인 2026-02에 시작해 문서화와 함께 진행했습니다. 조직 개편으로 조직 단위 관리의 한계가 드러났고, 조직이 쓸 클라우드 환경이 바뀌어 다시 구현해야 할 때 관리 단위를 product로 바꿨습니다. 1차 카탈로그도 새 구조로 옮겼고, 지금 product 8개가 이 구조로 운영되고 있습니다.

역할: 정책 제안, 문서 3건 작성(2026-03)과 조직 전체 대상 발표로 합의, 1차 구현(2026-02 ~ 06, 문서화와 병행), 2차 재설계·구현과 운영(2026-07 ~ 현재)
{: .meta}

기술: Databricks(AWS·GCP 두 account) · Unity Catalog · Terraform · Terragrunt · GitHub Actions(OIDC)
{: .meta}

<div class="summary" markdown="1">

## 한눈에 보기 {#tldr}

- **문제**: 규칙 없이 그때그때 카탈로그와 권한을 만들면 노출 통제, 소유와 책임, 권한 구조 감사가 모두 어려워집니다. 조직 단위로 공간을 나눈 1차 정책은 조직 개편 때 소유권을 떼어 내기 어려웠습니다.
- **판단**: 소유 경계를 조직이 아니라 **데이터가 속한 product**에 맞추고, product 하나를 카탈로그·권한·SP 묶음 하나이자 IaC의 최소 배포 단위로 정했습니다.
- **결과**: product 8개가 같은 표준 모듈로 배포되어 같은 권한 구조를 갖습니다. 운영 중 드러난 churn과 권한 문제를 원인부터 짚어 구조로 고쳤고, 결정 23건을 기록으로 남겼습니다.

</div>

## 문제 {#problem}

여러 팀이 Databricks를 함께 쓰기 시작하면서 데이터 공간과 권한을 정할 규칙이 필요했습니다. 처음에는 팀·부서 단위 그룹에 카탈로그 안의 스키마를 하나씩 주면 소유가 분명해진다고 보았습니다. 그런데 담당이 다른 조직으로 넘어가도 공간과 권한은 이전 조직 그룹에 묶여 있어, 소유권을 기존 관리 주체에서 떼어 내기 어려웠습니다.

## 핵심 판단 {#decisions}

<div class="table-wrap" markdown="1">

| 당시 가정 | 확인한 사실 | 그래서 한 일 |
| --- | --- | --- |
| 조직 단위 그룹과 그룹별 스키마면 소유와 책임이 분명하다 | 조직 개편 때 소유권과 권한을 이전 조직에서 떼어 내기 어려움 | 관리 단위를 product로, 데이터 공간을 스키마에서 카탈로그로 바꿈. 카탈로그 권한이 하위에 상속되어 관리가 단순해짐 |
| SP를 그룹 멤버로 두면 권한 관리가 한곳에 모인다 | 그룹을 바꾸는 변경이 SP의 실효 권한까지 흔듦 | SP는 그룹에 넣지 않고 직접 grant. dev·prod 환경마다 권한을 가진 주체를 하나로 정해 다른 환경 권한으로 실행되는 오류를 막음 |
| data source로 workspace ID를 조회해도 plan이 안정적이다 | `depends_on` 아래에서는 조회가 apply로 밀려 무관한 grant·연결이 대량으로 바뀜 | 설정 파일만 읽는 정적 조회로 바꿔 ID를 plan 시점에 정함 |

</div>

환경 사이의 접근은 한 방향으로만 열었습니다. 개발 환경은 상용 데이터를 바탕으로 새 데이터를 발굴하는 곳이라 상용 데이터를 읽을 수 있게 두고, 완성된 데이터가 있는 상용 환경은 개발 중인 데이터로부터 오염되지 않게 접근을 막습니다. 이 규칙도 product 모듈이 만들어 모든 product에 같게 적용됩니다.

## 결과 {#result}

<div class="table-wrap" markdown="1">

| 항목 | 상태 | 평가 |
| --- | --- | --- |
| product 단위 표준 모듈 | product 8개(AWS 2, GCP 6)를 같은 모듈로 배포. 입력은 신청서 항목과 1:1, 하나의 코드 트리로 두 account 관리 | <span class="pill ok">운영 중</span> |
| 1차 구현 카탈로그 | 2차 구조로 이관 | <span class="pill ok">완료</span> |
| 무관한 리소스 변경(churn) | workspace ID 조회 경로를 바꾼 뒤 plan에서 사라짐 | <span class="pill ok">해소</span> |
| 접근 요청 승인 | 담당자를 그룹 멤버이자 관리자로 등록해, account 관리자 없이 담당자가 직접 승인 | <span class="pill ok">해소</span> |
| 버킷 권한 부여 | 다른 팀 소유라 코드 밖에서 사람이 요청 | <span class="pill warn">감수</span> |
| 외부 데이터 정책 | 문서화. Delta Sharing으로 받은 Share는 코드로 관리, Foreign Catalog 연결은 아직 코드에 없음 | <span class="pill warn">일부 적용</span> |

</div>

product 하나를 여는 데 걸리는 시간 같은 측정 수치는 남기지 않았습니다.

## 다음 과제 {#next}

- **Product 카탈로그 지정 기준**: 성숙도·소유·문서화·활용이라는 방향만 있고, 판정 조건은 정하지 못했습니다.
- **외부 데이터 정책 구현**: Foreign Catalog 연결과 그 위의 View 노출을 코드로 옮기는 일이 남아 있습니다.
- **federation 정책 동시 생성 문제**: provider 이슈로 재시도해 우회하고 있으며, 이슈가 해결되면 재시도 규칙을 걷어 냅니다.

> **배운 점**
>
> 권한 구조는 사람이나 조직이 아니라 데이터가 속한 단위에 묶어야 오래갑니다. 그리고 그 구조가 코드에서 흔들리지 않으려면, 바뀌지 않는 값은 조회하지 말고 고정값으로 두고, 권한마다 그것을 갖는 이유를 하나만 두는 편이 낫습니다.
{: .callout .info}

## 상세 문서 {#docs}

<div class="table-wrap" markdown="1">

| 문서 | 내용 |
| --- | --- |
| [Databricks 데이터 공간·권한 정책 설계와 Terraform 구현](/2026/11/27/databricks-catalog-governance-iac.html) | 카탈로그·관리자·외부 데이터 정책, 관리 단위 전환, product 표준 모듈의 구조 결정, 운영 중 고친 문제와 당시 가정 |

</div>
