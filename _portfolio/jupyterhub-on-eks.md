---
layout: post
title: EKS에 올린 JupyterHub 분석 환경 구성
date: 2026-12-11
tags: [JupyterHub, Kubernetes, EKS, EFS, ArgoCD]
author: caimask
---

분석가에게 노트북 환경을 제공하는 JupyterHub를 단일 서버에서 AWS EKS로 옮기고 운영했습니다. 옮긴 뒤에는 사용자마다 노트북 컨테이너를 따로 실행했습니다.

- **출발점**: 첫 JupyterHub는 EC2 한 대에서 실행되어, 모든 사용자가 한 서버의 자원을 나눠 썼습니다.
- **전환**: 노트북을 켤 때만 자원을 할당하고 노드를 늘렸다 줄이는 동적인 인프라가 필요해 EKS로 옮겼습니다.
- **현재**: 함께 구성했던 데이터 플랫폼을 이관할 때 운영을 종료했습니다. Python 코드와 라이브러리로 복잡한 분석을 하는 환경을 목표로 했지만, 조직의 데이터 조회·분석은 대부분 SQL로 충분해 주로 Redash가 쓰였습니다.

역할: JupyterHub 구성 전체(설치·운영 스크립트, 프로필과 노트북 이미지, EFS 저장소, 가이드 노트북, ArgoCD 배포 chart)와 JupyterHub용 EKS 환경 셋업(노드 그룹, 노드 자동 확장 등 클러스터 부가 구성 요소). 당시 사내에 공식 지원 EKS 환경이 없어 직접 셋업. 인증의 Keycloak 전환과 2022-07 이후의 EKS 클러스터 관리는 다른 팀원 작업
{: .meta}

기간: 2021-02 ~ 2023-01 (단계별 시기는 [진행 경과](#timeline))
{: .meta}

기술: JupyterHub(Zero to JupyterHub Helm chart) · Kubernetes(EKS) · cluster autoscaler · EFS · Terraform · Helm · ArgoCD · Jenkins
{: .meta}

<div class="summary" markdown="1">

## 한눈에 보기 {#tldr}

- **문제**: 단일 서버에서는 모든 사용자가 한 서버의 CPU·메모리를 나눠 썼습니다.
- **판단**: 사용자가 노트북을 켜면 그 사용자의 pod가 실행되는 구조로 바꾸고, 노트북 노드는 0개에서 시작해 필요할 때만 늘렸습니다. 노드가 여러 가용 영역(AZ)에 추가되므로 개인 홈은 EBS 대신 EFS에 두었습니다.
- **결과**: 프로필 3종(기본, 데이터 과학, GPU)을 골라 쓰는 환경을 만들었고, 쓰지 않는 노트북은 4시간 뒤 자동으로 종료해 노드가 줄게 했습니다. 실제 분석에는 주로 Redash가 쓰였고, 지금은 운영을 종료했습니다.

</div>

## 문제 {#problem}

첫 JupyterHub는 Terraform으로 만든 EC2 한 대에서 Docker 컨테이너로 실행하는 구조였습니다. 사용자 노트북이 모두 이 서버 안에서 실행됐기 때문에, 쓸 수 있는 자원이 서버 한 대의 크기로 정해졌고 사용자가 노트북을 쓰지 않을 때도 서버는 계속 켜져 있었습니다.

## 핵심 판단 {#decisions}

<div class="qa" markdown="1">

<details markdown="1">
<summary>서버를 키울까, 사용자마다 컨테이너를 실행할까?</summary>

- **판단**: EKS에서 사용자마다 pod
- **한 일**: Zero to JupyterHub Helm chart로 옮겨, JupyterHub 본체는 상시 운영 노드에 두고 사용자 노트북은 노트북 노드에서 실행

</details>

<details markdown="1">
<summary>노드는 어떻게 나누고 늘릴까?</summary>

- **판단**: 용도별 노드 그룹 3개, 노트북 노드는 0개부터
- **한 일**: 상시 운영(온디맨드), 노트북(SPOT, 최소 0), GPU(최소 0)로 나누고 라벨로 pod가 실행될 노드를 정함. cluster autoscaler가 대기 중인 pod를 보고 노드를 늘리고, 비면 줄임

</details>

<details markdown="1">
<summary>사용자 홈은 어디에 둘까?</summary>

- **판단**: EBS에서 EFS로
- **한 일**: 처음에는 사용자마다 EBS를 만들었지만, 볼륨과 다른 AZ에 노드가 추가되면 붙지 않았음. 개인용·공유용 EFS 두 개를 두고 사용자별 경로로 나눔

</details>

<details markdown="1">
<summary>배포는 어떻게 할까?</summary>

- **판단**: 스크립트에서 ArgoCD로
- **한 일**: Helm 명령을 묶은 스크립트로 시작했고, 이후 JupyterHub를 별도 저장소로 분리해 chart(JupyterHub, nbviewer, EFS 연결 설정)를 ArgoCD로 배포. 개발 환경은 `develop`, 상용 환경은 `master` 브랜치를 기준으로 배포

</details>

</div>

노트북에서 바로 데이터 레이크를 조회할 수 있게 Athena 설정을 환경 변수로 넣고, 팀 공용 라이브러리를 노트북 시작 때 받아 오게 했습니다. 사용 예제는 nbviewer로 띄운 가이드 노트북으로 제공했습니다.

## 결과 {#result}

<div class="table-wrap" markdown="1">

| 항목 | 단일 서버 | EKS | 평가 |
| --- | --- | --- | --- |
| 자원 할당 | 서버 하나를 모두가 나눠 씀 | 사용자마다 pod, 프로필별 CPU·메모리 | <span class="pill ok">개선</span> |
| 쓰지 않을 때 | 서버가 계속 켜져 있음 | 4시간 미사용 노트북을 종료하고 빈 노드를 줄임 | <span class="pill ok">개선</span> |
| 사용자 홈 | 서버 디스크 | EFS 개인·공유 영역 | <span class="pill ok">개선</span> |
| 운영 대상 | EC2 한 대 | 클러스터와 그 위의 구성 요소 여러 개 | <span class="pill warn">감수</span> 운영할 구성 요소가 늘어난 대가 |
| 실제 사용 | — | SQL로 충분한 분석이 많아 Redash가 주로 쓰임 | <span class="pill bad">미흡</span> 운영 종료 |

</div>

## 회고 {#retro}

상세 글을 쓰며 설정을 다시 읽고 찾은 문제입니다. 운영을 종료한 구성이라 고치지 않았습니다.

- **허용 사용자 확인 SQL** 로그인한 사용자가 허용 목록에 있는지 DB에서 확인할 때, 사용자 이름을 문자열로 이어 붙여 SQL을 만들었습니다. 파라미터 바인딩을 썼어야 했습니다. 이 로직은 이후 Keycloak 전환 때 빠졌습니다.
- **노트북 권한** 노트북 pod가 노드의 IAM 역할을 그대로 써서, 사용자별로 권한을 나눌 수 없었습니다.
- **홈 소유자 변경** 노트북을 root로 시작해 켤 때마다 홈 전체의 소유자를 재귀적으로 바꿨습니다.

> **배운 점**
>
> "켤 때만 자원을 쓴다"는 목표는 이뤘지만, 권한과 저장소 소유자처럼 사용자 단위로 나눠야 할 것을 노드나 시작 스크립트에 맡긴 부분이 문제로 남았습니다. 그리고 만든 환경의 목표(Python 기반의 복잡한 분석)와 조직이 실제로 분석하는 방식(SQL 조회)이 달랐습니다.
{: .callout .info}

## 진행 경과 {#timeline}

<div class="table-wrap" markdown="1">

| 시기 | 단계 | 내용 |
| --- | --- | --- |
| 2021-02 | 단일 서버 | EC2 한 대, ALB와 HTTPS, 사내 인증 연동 |
| 2021-03 ~ 08 | EKS 전환 | 설치 스크립트, 노트북 이미지, 노드 그룹과 클러스터 부가 구성 요소, 프로필, 개인 홈 EFS 전환, GPU 이미지 |
| 2021-11 | 노드 조정 | 상시 운영 노드 온디맨드 전환, GPU 노드 그룹 분리 |
| 2022-03 | 인증 전환 | Keycloak OIDC (다른 팀원) |
| 2022-07 ~ | EKS 인계 | 클러스터 관리를 다른 팀원이 맡음. 이후 클러스터 작업은 본인 담당이 아님 |
| 2022-09 ~ 2023-01 | 배포 전환 | CI 이미지 빌드, 저장소 분리, ALB ingress, ArgoCD 배포 chart |
| 이후 | 운영 종료 | 데이터 플랫폼을 이관하는 시점에 운영 종료. 분석은 SQL 기반 도구가 주로 쓰임 |

</div>

## 상세 문서 {#docs}

- [EKS에 올린 JupyterHub 분석 환경: 단일 서버에서 사용자별 노트북 컨테이너로](/2026/12/11/jupyterhub-on-eks.html)<span class="why">단일 서버 구성, 노드 그룹과 자동 확장, 프로필과 이미지, EBS → EFS 전환, 인증, ArgoCD 배포, 담당 범위, 회고</span>
{: .headlines}
