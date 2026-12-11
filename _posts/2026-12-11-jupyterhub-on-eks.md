---
layout: post
title: "EKS에 올린 JupyterHub 분석 환경: 단일 서버에서 사용자별 노트북 컨테이너로"
tags: [JupyterHub, Kubernetes, EKS, EFS, Helm, ArgoCD]
author: caimask
---

분석가에게 노트북 환경을 제공하는 JupyterHub를 단일 서버에서 AWS EKS로 옮긴 기록입니다. 옮긴 뒤에는 사용자마다 노트북 컨테이너를 따로 실행했습니다.

- **왜 EKS인가**: 단일 서버에서는 모든 사용자가 한 서버의 자원을 나눠 썼습니다. 사용자가 노트북을 켤 때만 자원을 할당하고, 필요한 만큼 노드를 늘렸다 줄이는 동적인 인프라가 필요해 EKS를 도입했습니다.
- **만든 것**: JupyterHub 설치·운영 스크립트, 사용자 프로필과 노트북 이미지, 노드 그룹과 EKS 플러그인 구성, EFS 기반 개인·공유 저장소, 가이드 노트북 서비스, 이후 ArgoCD 배포용 chart입니다.
- **현재**: 운영을 종료했습니다. Python 코드와 라이브러리로 복잡한 분석을 하는 환경을 지원하려는 목적이었지만, 조직의 데이터 조회·분석은 대부분 SQL만으로 충분해서 주로 Redash가 쓰였습니다.
- **이 글**: 코드와 커밋 이력으로 구성과 바뀐 과정을 정리하고, 다시 읽으며 찾은 문제를 회고로 적었습니다.

작성 2026-12-11 · 기간 2021-02 ~ 2023-01 (단계별 시기는 [9장](#ownership)) · 역할: JupyterHub 구성 전체와 JupyterHub용 EKS 환경 셋업(노드 그룹·플러그인) 담당. 인증의 Keycloak 전환과 2022-07 이후 EKS 클러스터 관리는 다른 팀원 작업 · JupyterHub(Zero to JupyterHub Helm chart 1.0.1) · EKS · EFS · Terraform · Helm · ArgoCD
{: .meta}

작업 기록입니다. 무엇을 했는지는 한 페이지 요약인 사례에 있습니다: [EKS에 올린 JupyterHub 분석 환경 구성](/portfolio/jupyterhub-on-eks)
{: .meta}

<div class="summary" markdown="1">

## 요약 {#tldr}

1. **단일 서버에서 시작** 첫 구성은 EC2 한 대에서 JupyterHub Docker 컨테이너를 실행하고 ALB와 HTTPS를 붙인 형태였습니다. 사용자 노트북이 모두 같은 서버에서 돌았습니다.
2. **EKS로 전환** Zero to JupyterHub Helm chart로 옮겨, 사용자가 노트북을 켜면 그 사용자만의 pod가 실행되게 했습니다. 노드 그룹을 상시 운영용, 노트북용(SPOT), GPU용으로 나누고 cluster autoscaler가 노트북 노드를 0개부터 늘리게 했습니다.
3. **사용자 환경** 프로필 3종(기본, 데이터 과학, GPU)을 고르면 그에 맞는 이미지와 CPU·메모리가 할당됩니다. 4시간 동안 쓰지 않은 노트북은 자동으로 종료합니다.
4. **저장소** 개인 홈을 EBS로 만들었다가, 노드와 볼륨의 가용 영역(AZ)이 다르면 붙지 않는 문제 때문에 EFS로 바꿨습니다. 개인 영역과 공유 영역을 EFS 두 개로 나눴습니다.
5. **배포 방식** 처음에는 Helm 설치 스크립트로 배포했고, 이후 JupyterHub를 별도 저장소로 분리해 ArgoCD로 배포하는 chart를 만들었습니다.
6. **회고** 허용 사용자 확인 SQL을 문자열로 조립했고, 노트북 pod가 노드의 IAM 권한을 그대로 썼으며, root로 실행해 시작할 때마다 홈 전체의 소유자를 바꾸는 구조였습니다.
{: .items}

</div>

<div class="toc" markdown="1">

### 목차

1. [첫 구성: 단일 서버](#single)
2. [EKS로 옮긴 구조](#architecture)
3. [노드 그룹과 자동 확장](#nodes)
4. [사용자 프로필과 노트북 이미지](#profiles)
5. [저장소: EBS에서 EFS로](#storage)
6. [인증과 허용 사용자](#auth)
7. [데이터 접근과 가이드](#data)
8. [배포: 스크립트에서 ArgoCD로](#deploy)
9. [담당 범위와 인계](#ownership)
10. [회고: 다시 읽고 찾은 것](#retro)
11. [사용과 운영 종료](#sunset)

</div>

## 1. 첫 구성: 단일 서버 {#single}

첫 JupyterHub는 Terraform으로 EC2 한 대와 ALB를 만들고, 인스턴스 시작 스크립트(user data)에서 JupyterHub Docker 이미지를 빌드해 실행하는 구조였습니다.

- **서버** EC2 한 대에 JupyterHub 컨테이너 하나. 사용자 노트북도 모두 이 서버 안에서 돌았습니다.
- **접속** ALB에 HTTP·HTTPS listener를 두고 Route53 레코드를 연결했습니다.
- **인증** 처음에는 사내 LDAP 인증을 붙였고, 같은 주에 AWS Cognito를 쓰는 OAuth 인증(`GenericOAuthenticator`)으로 바꿨습니다.

이 구조에서는 모든 사용자가 한 서버의 CPU·메모리를 나눠 썼습니다. 사용자가 노트북을 켤 때만 자원을 할당하고 노드를 늘렸다 줄이는 동적인 인프라가 필요해, EKS로 옮기기로 했습니다.

## 2. EKS로 옮긴 구조 {#architecture}

JupyterHub의 공식 Kubernetes 배포 방식인 Zero to JupyterHub Helm chart를 썼습니다. hub와 proxy는 상시 운영 노드에 두고, 사용자가 노트북을 켜면 KubeSpawner가 그 사용자의 pod를 노트북 노드에서 실행합니다.

<div class="table-wrap" markdown="1">

| 구성 요소 | 하는 일 | 위치 |
| --- | --- | --- |
| hub · proxy | 로그인, 사용자 pod 생성·종료, 요청 전달 | 상시 운영 노드 |
| 사용자 노트북 pod | 사용자별 JupyterLab | 노트북 노드 (GPU 프로필은 GPU 노드) |
| nbviewer | 가이드 노트북을 읽기 전용으로 보여 줌. hub의 서비스로 등록 | 상시 운영 노드 |
| ingress(ALB) | 내부망 ALB에서 HTTPS 인증서를 처리하고 HTTP 요청은 HTTPS로 넘김(리디렉트). 접근 로그는 S3에 저장 | AWS |
| external-dns | ingress의 호스트 이름을 Route53에 자동 등록 | 상시 운영 노드 |
| cluster autoscaler | 대기 중인 pod가 있으면 노드를 늘리고, 비면 줄임 | 상시 운영 노드 |
| EFS | 사용자 개인 홈과 공유 영역 | AWS |

</div>

당시 회사에는 공식적으로 지원하는 EKS 환경이 없어서, JupyterHub를 위한 EKS 클러스터를 직접 셋업하고 노드 그룹, 플러그인, JupyterHub를 구성했습니다. Prometheus 모니터링에 필요한 일부 구성은 사내 인프라 담당 팀이 설치해 주었습니다.

이 클러스터는 나중에 사내 클라우드 시스템팀이 만든 공용 EKS와는 다릅니다. 공용 EKS는 Elastic Beanstalk에서 운영하던 서비스를 Kubernetes로 옮기려고 만든 환경이고, [Kafka Connect 클러스터](/2026/10/23/kafka-connect-platform.html)는 그 공용 EKS에 올렸습니다.

## 3. 노드 그룹과 자동 확장 {#nodes}

노드 그룹은 용도별로 셋을 두고, `eks-compute-type` 라벨로 pod가 실행될 노드를 정했습니다.

<div class="table-wrap" markdown="1">

| 노드 그룹 | 라벨 | 인스턴스 | 구매 방식 | 노드 수 (개발 / 상용) |
| --- | --- | --- | --- | --- |
| 상시 운영 | `manage` | t3.medium | 온디맨드 | 최소 4, 최대 10 / 최소 4, 최대 20 |
| 노트북 | `container` | t3.medium | SPOT | 최소 0, 최대 10 / 최소 0, 최대 20 |
| GPU 노트북 | `tensorflow` | g4dn.xlarge | 온디맨드 | 최소 0, 최대 5 / 최소 0, 최대 5 |

</div>

- **0개부터 늘림** 노트북과 GPU 노드 그룹은 최소 0개입니다. 아무도 노트북을 켜지 않으면 노드가 없고, 사용자가 켜서 pod가 대기하면 cluster autoscaler가 노드를 늘립니다. 사용자 노트북의 시작 대기 시간은 노드가 새로 추가되는 시간까지 기다릴 수 있게 10분(`startTimeout: 600`)으로 두었습니다.
- **SPOT과 온디맨드** 처음에는 상시 운영 노드도 SPOT으로 두었다가, hub·proxy·플러그인이 실행되는 노드라 온디맨드로 바꿨습니다. 사용자 노트북 노드는 SPOT을 유지했습니다.
- **GPU 노드** GPU 노드 그룹은 따로 정한 서브넷에 만들도록 분리했고, 개발 환경에서는 GPU 노드 그룹의 가용 영역을 바로잡았습니다.
- **플러그인** cluster autoscaler, external-dns, ingress controller(ALB), EBS CSI driver와 gp3 기본 storage class를 설치 스크립트로 구성했습니다. 모니터링용 metrics server와 Prometheus는 인프라 담당 팀이 설치해 주었습니다.
- **autoscaler OOM** 운영 중 cluster autoscaler가 메모리 부족으로 종료되는 일이 있어, 메모리를 300Mi에서 600Mi로 늘리고 버전을 1.20에서 1.22로 올렸습니다.

## 4. 사용자 프로필과 노트북 이미지 {#profiles}

사용자는 노트북을 켤 때 프로필을 고릅니다. 프로필마다 이미지, CPU·메모리, 실행될 노드가 정해져 있습니다.

<div class="table-wrap" markdown="1">

| 프로필 | 기반 이미지 | 추가한 것 | 자원 | 노드 |
| --- | --- | --- | --- | --- |
| 기본 (처음 선택됨) | Jupyter base-notebook | pandas, numpy, 자원 사용량 표시 확장, 코드 정리 도구 | CPU 1, 메모리 2G | 노트북 |
| 데이터 과학 | Jupyter pyspark-notebook | SciPy, PySpark, R Spark, Scala 커널(spylon) | CPU 1, 메모리 2G | 노트북 |
| GPU | Jupyter tensorflow-notebook | PyTorch | CPU 3, 메모리 14G | GPU |

</div>

- **이미지 빌드** 처음에는 로컬 빌드 스크립트로 이미지를 만들어 ECR에 올렸고, 이후 사내 공용 Docker 레지스트리와 Jenkins CI로 옮겨 개발·상용 이미지를 따로 빌드했습니다. GPU용으로 CUDA 기반 이미지도 따로 만들었습니다.
- **자동 종료(culling)** 30분마다 확인해 4시간 동안 쓰지 않은 노트북 pod를 종료합니다. 노트북 pod가 종료되면 cluster autoscaler가 빈 노드를 줄일 수 있습니다.
- **기본 화면** 노트북을 열면 JupyterLab(`/lab`)으로 들어가게 했습니다.

## 5. 저장소: EBS에서 EFS로 {#storage}

처음에는 개인 홈을 chart 기본 방식대로 사용자마다 EBS 볼륨(5Gi)을 동적으로 만들고, 공유 영역만 미리 만든 EFS에 두었습니다.

그런데 EBS 볼륨은 만들어진 가용 영역(AZ)에서만 붙습니다. 노트북 노드가 여러 AZ에 걸쳐 늘었다 줄었다 하니, 사용자의 EBS 볼륨과 다른 AZ에 노드가 추가되면 볼륨이 붙지 않았습니다. 그래서 개인 홈도 EFS로 옮겼습니다.

<div class="table-wrap" markdown="1">

| 영역 | 저장소 | 노트북 안 경로 | EFS 안 경로 |
| --- | --- | --- | --- |
| 개인 홈 | 개인용 EFS | `/home/jovyan` | `home/{사용자}` |
| 공유 영역 | 공유용 EFS | `/home/jovyan/shared` | `notebook/{사용자}` |

</div>

- **PVC 구성** EFS를 NFS 방식의 PersistentVolume으로 정의하고, 사용자별로는 `subPath`로 경로를 나눴습니다. 여러 pod가 함께 쓰도록 `ReadWriteMany`로 두었습니다.
- **권한** EFS에 처음 만들어지는 홈의 소유자를 맞추려고, 노트북을 root(`uid: 0`)로 시작해 홈 디렉터리 소유자를 바꾼 뒤(`CHOWN_HOME`) 사용자 권한으로 바꿔 실행하게 했습니다. 이 방식의 문제는 [10장](#retro)에 적었습니다.

## 6. 인증과 허용 사용자 {#auth}

EKS로 옮긴 뒤에는 사내 LDAP으로 인증하고, 로그인 직후 실행되는 훅(`post_auth_hook`)에서 MySQL의 허용 사용자 테이블을 확인해 허용된 사용자만 들어오게 했습니다. 관리자 계정과, 가이드 노트북을 관리하는 전용 계정도 따로 지정했습니다.

이후 인증은 다른 팀원이 사내 Keycloak OIDC로 바꿨습니다. Keycloak의 역할(role)로 일반 사용자와 관리자를 구분하는 방식이라, 허용 사용자 테이블 확인은 이때 빠졌습니다.

## 7. 데이터 접근과 가이드 {#data}

노트북에서 바로 데이터 레이크를 조회할 수 있게 몇 가지를 붙였습니다.

- **Athena 설정** 노트북 환경 변수에 Athena 작업 그룹과 결과 저장 위치를 넣어, 사용자가 설정 없이 Athena 쿼리를 실행할 수 있게 했습니다.
- **AWS 권한** 노트북 pod가 노드의 인스턴스 메타데이터에 접근할 수 있게 열어(`blockWithIptables: false`), 노드의 IAM 역할로 S3와 Athena에 접근하게 했습니다.
- **공용 라이브러리** 노트북이 시작될 때(`postStart`) S3에 올려 둔 팀 공용 라이브러리를 홈의 `lib` 폴더로 받아 오게 했습니다.
- **가이드 노트북** nbviewer를 hub 서비스로 등록하고, 가이드 계정의 노트북(예: Athena 쿼리 예제)을 JupyterHub 첫 화면에서 바로 열어 볼 수 있게 했습니다.

## 8. 배포: 스크립트에서 ArgoCD로 {#deploy}

처음에는 Helm 명령을 묶은 스크립트로 설치·갱신·삭제했습니다. 스크립트는 `WORK_ENV`(개발/상용)에 따라 설정 파일을 고르고, 클러스터 이름과 EFS 이름은 Terraform 출력값에서 읽었습니다.

이후 JupyterHub를 인프라 설정 저장소에서 별도 저장소로 분리하면서 배포 방식을 바꿨습니다.

1. **분리** JupyterHub 설치 스크립트와 노트북 이미지 빌드 파일을 새 저장소로 옮기고, Terraform 출력값에 의존하던 부분을 고정값으로 바꿨습니다. 이미지 빌드는 사내 공용 CI로 옮겼습니다.
2. **ingress** proxy 앞에 ALB ingress를 직접 두고, HTTP 요청의 HTTPS 리디렉트, 접근 로그, 상태 확인에서 정상으로 볼 응답 코드(200~399)를 설정했습니다.
3. **ArgoCD chart** Zero to JupyterHub chart 1.0.1을 저장소에 넣고 개발·상용 values 파일을 나눴습니다. nbviewer도 chart로 만들었고, EFS PV·PVC는 별도 앱(infra)으로 분리했습니다.
4. **환경 구분** 개발 환경은 `develop` 브랜치, 상용 환경은 `master` 브랜치를 기준으로 배포하고, 자동 동기화는 끄고 수동으로 배포했습니다.
{: .items}

## 9. 담당 범위와 인계 {#ownership}

<div class="table-wrap" markdown="1">

| 시기 | 작업 | 작업자 |
| --- | --- | --- |
| 2021-02 | 단일 서버 JupyterHub (EC2, ALB, LDAP → Cognito 인증) | 본인 |
| 2021-03 | EKS용 JupyterHub 설치 스크립트, 노트북 이미지, EKS 클러스터·노드 그룹 Terraform 초안 | 본인 |
| 2021-06 | external-dns 연계, EFS 공유 영역, nbviewer, 인스턴스 메타데이터 접근, culling 오류 수정, 허용 사용자 확인 | 본인 |
| 2021-07 ~ 08 | 노드 그룹 Terraform과 라벨, SPOT, ingress controller, gp3, 프로필 분리, Athena 설정, 개인 홈 EFS 전환, GPU 이미지 | 본인 |
| 2021-10 ~ 11 | 이미지 정리, 상시 운영 노드 온디맨드 전환, GPU 노드 그룹 분리 | 본인 |
| 2022-03 | Keycloak OIDC 인증 전환 | 다른 팀원 |
| 2022-06 | cluster autoscaler OOM 수정 | 본인 |
| 2022-07 ~ | 클러스터에 ArgoCD, VPA, 알림 추가. 이후 클러스터 관리 코드를 별도 저장소로 옮기고 버전 업그레이드 등을 담당 | 다른 팀원 |
| 2022-09 | CI 기반 노트북 이미지 빌드, 개발·상용 이미지 분리 | 본인 |
| 2022-10 ~ 2023-01 | JupyterHub 저장소 분리, ALB ingress, ArgoCD 배포 chart, nbviewer chart, EFS PVC 앱 | 본인 |

</div>

EKS 클러스터는 중간에 다른 팀원에게 넘어갔습니다. 담당이 넘어간 뒤의 클러스터 작업은 JupyterHub를 위한 것이 아니었고, JupyterHub는 그 클러스터에서 계속 제가 맡았습니다.

## 10. 회고: 다시 읽고 찾은 것 {#retro}

<div class="findings" markdown="1">

<div class="finding" markdown="1">

### <span class="pill bad">높음</span> <span class="id">R1</span> 허용 사용자 확인 SQL을 문자열로 조립했습니다 {#r1}

로그인 뒤 훅에서 사용자 이름을 f-string으로 SQL에 그대로 넣었습니다. 이름은 LDAP 인증을 통과한 값이었지만, 파라미터 바인딩을 썼어야 했습니다. 이 확인 로직은 Keycloak 전환 때 빠졌습니다.

</div>

<div class="finding" markdown="1">

### <span class="pill warn">중간</span> <span class="id">R2</span> 노트북 pod가 노드의 IAM 권한을 그대로 썼습니다 {#r2}

인스턴스 메타데이터 접근을 열어 두었기 때문에, 모든 사용자 노트북이 노드 IAM 역할의 권한을 똑같이 가졌습니다. 사용자나 프로필별로 권한을 나눌 수 없는 구조였습니다. 서비스 계정별 IAM 역할(IRSA)로 나눴어야 했습니다.

</div>

<div class="finding" markdown="1">

### <span class="pill warn">중간</span> <span class="id">R3</span> root로 시작해 홈 전체의 소유자를 매번 바꿨습니다 {#r3}

EFS 홈의 소유자를 맞추려고 노트북을 root로 시작하고 `CHOWN_HOME_OPTS: -R`로 홈 전체를 재귀적으로 바꿨습니다. 처음 한 번이면 되는 작업을 노트북을 켤 때마다 했고, 파일이 많을수록 시작이 늦어지는 구조였습니다. EFS access point로 소유자를 고정하는 편이 나았습니다.

</div>

<div class="finding" markdown="1">

### <span class="pill info">낮음</span> <span class="id">R4</span> 시작할 때마다 패키지를 설치하고, 실패를 숨겼습니다 {#r4}

`postStart`에서 노트북을 켤 때마다 `pip install awscli`를 하고 공용 라이브러리를 받았습니다. 다운로드 실패는 `|| true`로 넘겨, 라이브러리가 빠진 채 노트북이 떠도 사용자는 알 수 없었습니다. awscli는 이미지에 넣었어야 했습니다.

</div>

<div class="finding" markdown="1">

### <span class="pill info">낮음</span> <span class="id">R5</span> 설정 파일에 토큰이 평문으로 들어 있었습니다 {#r5}

nbviewer 서비스의 API 토큰 같은 값이 values 파일에 평문으로 커밋되어 있었습니다. Kubernetes Secret이나 Secrets Manager로 분리했어야 했습니다.

</div>

</div>

> **배운 점**
>
> 사용자별 노트북 환경은 "켤 때만 자원을 쓴다"는 목표는 이뤘지만, 사용자별로 나눠야 할 것(권한, 저장소 소유자)을 노드나 시작 스크립트에 맡긴 부분이 문제로 남았습니다. 자원뿐 아니라 권한과 데이터도 사용자 단위로 나누는 설계를 처음부터 했어야 했습니다.
{: .callout .info}

## 11. 사용과 운영 종료 {#sunset}

JupyterHub는 Python 코드와 라이브러리로 복잡한 데이터 분석을 하는 환경을 지원하려고 만들었습니다. 하지만 조직의 데이터 조회·분석은 대부분 SQL만으로 충분했고, 그래서 SQL 기반 도구인 Redash가 주로 쓰였습니다. JupyterHub는 지금 운영을 종료한 상태입니다.

실제 사용자 수와 노드·비용 절감 효과는 코드로 확인되지 않아 적지 않았습니다.
