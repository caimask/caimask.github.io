---
layout: post
title: Databricks 데이터 공간·권한 정책과 IaC 운영
date: 2026-12-01
tags: [Databricks, Unity Catalog, Terraform, Terragrunt, Data Governance]
author: caimask
---

Databricks(Unity Catalog)의 데이터 공간·권한 정책을 제안하고, 정책대로만 리소스가 만들어지도록 Terraform·Terragrunt로 구현해 운영하고 있습니다.

- **정책**: 누가 어떤 데이터 공간(Unity Catalog의 카탈로그)을 갖고, 누가 무엇을 읽고 바꿀 수 있는지, 외부에서 받는 데이터는 어떻게 노출할지 정하고 문서로 만들었습니다.
- **재설계**: 조직 개편으로 조직 단위 관리의 한계가 드러났고, 조직이 쓰는 클라우드 환경이 바뀌어 코드를 다시 짜게 됐을 때 관리 단위를 프로젝트·제품(product)으로 바꿨습니다.
- **합의**: 분석 공간이 필요한 서비스 개발팀 리더 전원을 인터뷰하고, 조직 전체에 발표해 동의를 얻었습니다. 지원할 수 없는 요청은 이유와 함께 공유하고, 가이드 문서와 서포트 채널을 운영했습니다.
- **현재**: 조직 단위로 만들었던 카탈로그도 product 구조로 옮겼고, product 8개가 이 구조로 운영되고 있습니다.

역할: 정책 제안과 문서 작성, 두 차례 구현(조직 단위, product 단위)과 운영, 팀 리더 인터뷰와 조직 전체 발표, 가이드 문서와 서포트 채널 운영
{: .meta}

기간: 2026-02 ~ 현재 (단계별 시기는 [진행 경과](#timeline))
{: .meta}

기술: Databricks(AWS·GCP 두 account) · Unity Catalog · Terraform · Terragrunt · GitHub Actions(OIDC)
{: .meta}

<div class="summary" markdown="1">

## 한눈에 보기 {#tldr}

- **문제**: 규칙 없이 그때그때 카탈로그와 권한을 만들면 노출 통제, 소유와 책임 구분, 권한 구조 감사가 모두 어려워집니다. 처음에 조직 단위로 공간을 나눴더니, 조직 개편 때 소유권을 새 담당 조직으로 옮기기 어려웠습니다.
- **판단**: 소유 경계를 조직이 아니라 **데이터가 속한 product**에 맞추고, product 하나를 카탈로그·권한·서비스 주체(SP, 프로그램용 계정) 묶음 하나이자 IaC의 최소 배포 단위로 정했습니다. 구조를 정한 결정 23건은 각각 배경과 이유를 결정 기록으로 남겼습니다.
- **결과**: product 8개가 같은 표준 모듈로 배포되어 같은 권한 구조를 갖습니다. product 하나(리소스 약 60개)를 적용하는 작업이 30분 ~ 2시간에서 5 ~ 10분으로 줄었습니다. 운영 중에는 변경할 때마다 관련 없는 리소스까지 함께 바뀌던 문제, 그룹을 바꾸면 SP 권한까지 바뀌던 문제, 승인 화면에 그룹이 보이지 않던 문제가 드러났고, 이를 원인부터 짚어 구조로 고쳤습니다.

</div>

## 문제 {#problem}

여러 팀이 Databricks를 함께 쓰기 시작하면서 데이터 공간과 권한을 정할 규칙이 필요했습니다. 처음에는 팀·부서 단위 그룹에 카탈로그 안의 스키마를 하나씩 주면 소유가 분명해진다고 보았습니다. 그런데 담당이 다른 조직으로 넘어가도 공간과 권한은 이전 조직 그룹에 묶여 있어, 소유권을 새 담당 조직으로 옮기기 어려웠습니다.

## 구조 {#architecture}

<div class="flow">
<div class="flow-row"><span class="node">product 신청서<small>product 이름 · 담당자 · 알림 채널</small></span><span class="arr">→</span><span class="node mine">product 표준 모듈<small>Terraform · Terragrunt, CI는 OIDC로 인증</small></span><span class="arr">→</span><div class="flow-col"><span class="node">account<small>owner 그룹 · 환경별 SP · 예산</small></span><span class="node">카탈로그 &lt;product&gt;_dev · _prod<small>권한 · 태그 · dev에서 prod 읽기만 허용</small></span><span class="node">workspace<small>작업 디렉터리 · secret scope</small></span></div></div>
</div>

<p class="flow-legend"><span class="key mine">본인</span> <span class="key">기존 구성·데이터</span></p>

## 핵심 판단 {#decisions}

<div class="qa" markdown="1">

<details markdown="1">
<summary>데이터 공간과 권한을 무엇 단위로 나눌까?</summary>

- **당시 가정**: 조직 단위 그룹과 그룹별 스키마면 소유와 책임이 분명하다
- **확인한 사실**: 조직 개편 때 소유권과 권한을 이전 조직에서 새 담당 조직으로 옮기기 어려움
- **그래서 한 일**: 관리 단위를 product로, 데이터 공간을 스키마에서 카탈로그로 바꿈. 카탈로그 권한이 하위에 상속되어 관리가 단순해짐

</details>

<details markdown="1">
<summary>SP를 그룹 멤버로 둬도 되나?</summary>

- **당시 가정**: SP를 그룹 멤버로 두면 권한 관리가 한곳에 모인다
- **확인한 사실**: 그룹을 바꾸면 SP의 실제 권한까지 함께 바뀜
- **그래서 한 일**: SP는 그룹에 넣지 않고 직접 grant. dev·prod 환경마다 권한을 가진 주체를 하나로 정해 다른 환경 권한으로 실행되는 오류를 막음

</details>

<details markdown="1">
<summary>workspace ID를 data source로 조회해도 plan이 안정적인가?</summary>

- **당시 가정**: data source로 workspace ID를 조회해도 plan이 안정적이다
- **확인한 사실**: `depends_on` 아래에서는 조회가 apply 단계로 미뤄져 무관한 grant·연결이 대량으로 바뀜
- **그래서 한 일**: 설정 파일만 읽는 정적 조회로 바꿔 ID를 plan 시점에 정함

</details>

</div>

환경 사이의 접근은 한 방향으로만 열었습니다. 개발 환경은 상용 데이터를 바탕으로 새 데이터를 발굴하는 곳이라 상용 데이터를 읽을 수 있게 두고, 완성된 데이터가 있는 상용 환경은 개발 중인 데이터에 오염되지 않도록 접근을 막습니다. 이 규칙도 product 모듈이 만들어 모든 product에 같게 적용됩니다.

## 결과 {#result}

<div class="table-wrap" markdown="1">

| 항목 | 상태 | 평가 |
| --- | --- | --- |
| product 단위 표준 모듈 | product 8개(AWS 2, GCP 6)를 같은 모듈로 배포. 입력은 신청서 항목과 1:1, 하나의 코드 트리로 두 account 관리 | <span class="pill ok">운영 중</span> |
| product 적용 작업 시간 | 설정값을 하나하나 직접 쓰던 방식은 30분 ~ 2시간, 정책에 맞춰 줄인 입력으로는 5 ~ 10분(입력 작성부터 배포·검증까지) | <span class="pill ok">단축</span> |
| 한 번에 관리하는 리소스 | product 하나에 필요한 리소스 약 60개(데이터 공간·권한·관리용 SP·컴퓨트 등)를 모듈 하나로 함께 관리. 이전에는 리소스별로 코드가 나뉘어 리소스마다 따로 작성. 만들어 준 공간 안의 관리는 사용하는 팀이 직접 맡음 | <span class="pill ok">통합</span> |
| 조직 단위로 만든 기존 카탈로그 | product 구조로 옮김 | <span class="pill ok">완료</span> |
| 관련 없는 리소스까지 바뀌는 문제 | workspace ID 조회 경로를 바꾼 뒤 plan에서 사라짐 | <span class="pill ok">해소</span> |
| 접근 요청 승인 | 담당자를 그룹 멤버이자 관리자로 등록해, account 관리자 없이 담당자가 직접 승인 | <span class="pill ok">해소</span> |
| 버킷 권한 부여 | 다른 팀 소유라 코드로 관리하지 못하고 수동으로 요청 | <span class="pill warn">감수</span> |
| 외부에서 받는 데이터의 정책 | 문서화. Delta Sharing으로 받은 Share는 코드로 관리, Foreign Catalog 연결은 아직 코드에 없음 | <span class="pill warn">일부 적용</span> |

</div>

작업 시간은 입력 작성부터 배포·검증까지 걸린 시간을 운영하며 겪은 범위로 적은 값이고, 따로 측정해 기록한 값은 아닙니다.

## 다음 과제 {#next}

- **완성 데이터용 카탈로그 지정 기준**: 정책에서 카탈로그를 용도별로 나눌 때 완성된 데이터에만 주는 등급(이름은 Product로, 관리 단위 product와는 다른 말)을 두었습니다. 성숙도·소유·문서화·의사결정 활용이라는 기준만 있고, 판정 조건은 정하지 못했습니다.
- **외부에서 받는 데이터의 정책 구현**: Foreign Catalog 연결과 그 위의 View 노출을 코드로 옮기는 일이 남아 있습니다.
- **CI 인증 정책 동시 생성 실패**: SP 하나에 GitHub Actions용 OIDC 인증 정책을 동시에 여러 개 만들면 하나만 성공하는 Terraform provider 문제가 있어, 실패하면 다시 적용하게 해 우회하고 있습니다. 문제가 해결되면 재시도 규칙을 걷어 냅니다.

> **배운 점**
>
> 권한 구조는 사람이나 조직이 아니라 데이터가 속한 단위에 묶어야 오래갑니다. 그리고 그 구조가 코드에서 의도치 않게 바뀌는 일을 막으려면, 변하지 않는 값은 조회하지 말고 고정값으로 두어야 하고, SP처럼 권한을 그룹을 거쳐 받을지 직접 받을지 한 경로로만 정해야 합니다.
{: .callout .info}

## 진행 경과 {#timeline}

<div class="table-wrap" markdown="1">

| 시기 | 단계 | 내용 |
| --- | --- | --- |
| 2026-02 ~ 06 | 1차 구현(조직 단위) | 조직 단위로 데이터 공간을 나눔. 정책 문서 3건을 구현과 함께 정리 |
| 2026-05 ~ 06 | 합의 | product 단위로 바꾸기 전에 서비스 개발팀 리더 전원 인터뷰와 조직 전체 발표. GCP 서울 리전 개발 환경은 지원할 수 없어 이유와 함께 공유 |
| 2026-07 ~ 현재 | 2차 구현(product 단위) | 관리 단위를 product로 바꿔 다시 구현. 1차에 만든 카탈로그도 옮김, product 8개 운영 |

</div>

## 상세 문서 {#docs}

- [Databricks 데이터 공간·권한 정책 설계와 Terraform 구현](/2026/11/27/databricks-catalog-governance-iac.html)<span class="why">카탈로그·관리자·외부 데이터 정책, 관리 단위 전환, product 표준 모듈의 구조 결정, 운영 중 고친 문제와 당시 가정</span>
{: .headlines}
