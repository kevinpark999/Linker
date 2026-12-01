# 무료 플랜 계정 연결 및 자동 배포

## 준비된 것과 남은 것

GitHub `kevinpark999/Linker`, Vercel Hobby `linker`, Supabase Free 프로젝트를 연결 준비했고, 첫 Vercel 운영 배포와 로그인 시안 표시를 확인했습니다. Supabase에는 `study-materials` 비공개 보관함이 있습니다. 화면의 실제 인증·AI·데이터 저장은 후속 구현입니다.

운영 주소는 https://linker-blush-one.vercel.app/ 입니다. 현재 모드는 Vercel Git 자동 배포입니다. `main` push 시 Vercel이 검사와 테스트를 통과한 화면을 배포하며, 별도 배포 토큰은 필요하지 않습니다. 로컬 저장만으로 배포하지 않습니다.

아래의 Supabase access token·DB 비밀번호·Vercel token 등록은 **향후 DB와 앱을 순차 배포하는 전체 파이프라인으로 전환할 때만** 필요합니다. 현재 이 비밀 값은 등록하지 않았으며 DB 마이그레이션 자동 적용도 비활성 상태입니다.

## 1. GitHub 개인 저장소

사용자가 만든 개인 계정 저장소 `kevinpark999/Linker`를 사용합니다. 현재 공개 저장소이므로 로컬 프로젝트 지침과 조사 메모는 `.gitignore`로 제외합니다. 비밀 키는 저장소의 공개 여부와 무관하게 커밋하지 않습니다.

```sh
git remote add origin https://github.com/kevinpark999/Linker.git
git add .
git commit -m "Set up portable build and Vercel Supabase deployment"
git push -u origin main
```

실행 전 계정의 Git 인증과 작성자 정보를 설정합니다. Git 저장소에 비밀 키를 넣지 않습니다. 현재 `.gitignore`는 `.env`, `.vercel`, Supabase 임시 파일과 빌드 결과를 제외합니다.

## 2. Supabase Free 프로젝트

1. Supabase에 로그인하고 Free 조직에서 프로젝트를 만듭니다. 사용 가능한 지역 중 이용자와 가까운 지역을 선택합니다.
2. 데이터베이스 비밀번호는 비밀번호 관리 도구에 보관합니다.
3. 프로젝트의 reference ID를 확인합니다. 프로젝트 URL 전체가 아니라 20자 프로젝트 식별자입니다.
4. 계정 설정에서 자동 배포용 access token을 발급합니다. 가능한 범위와 만료를 제한합니다.
5. 아래 GitHub 설정에 비밀번호와 토큰을 각각 저장합니다. 채팅이나 소스코드에 붙여넣지 않습니다.

첫 배포가 성공하면 Storage의 `study-materials`가 비공개로 생깁니다. 기존에 같은 이름의 공개 보관함이 있으면 마이그레이션이 중단됩니다. 내용을 확인한 뒤 별도의 변경으로 해결하세요. 자동 삭제나 공개 설정 변경은 하지 않습니다.

## 3. Vercel Hobby 프로젝트

1. 개인 계정의 Hobby 플랜에서 위 GitHub 저장소를 가져옵니다.
2. 프레임워크는 `Other`, 프로젝트 루트는 저장소 루트입니다.
3. 빌드 명령은 `node scripts/check.cjs && node --test tests/deployment.test.cjs`, 출력 디렉터리는 `dist`입니다. 테스트가 배포 파일도 생성합니다. `vercel.json`에 같은 설정이 있습니다.
4. 유료 부가 기능을 선택하지 않습니다. 현재 자동 업데이트는 Vercel Git 연동이 담당하고, GitHub Actions는 빌드 검사를 수행합니다.
5. 프로젝트 설정에서 Project ID와 Team/Account ID(환경변수 이름은 `VERCEL_ORG_ID`)를 확인합니다.
6. 계정 설정에서 배포용 token을 발급해 GitHub secret으로 보관합니다.

## 4. GitHub 저장소의 배포 설정

이 절은 선택 사항인 전체 파이프라인 모드용입니다. 전환 시에는 `vercel.json`의 `git.deploymentEnabled`를 `false`로 바꾸고 GitHub 저장소 Variable에 `DEPLOY_MODE=pipeline`을 추가합니다. 설정을 모두 등록한 뒤 같은 변경에서 전환해야 중복 배포를 피할 수 있습니다.

저장소의 Settings → Secrets and variables → Actions에서 아래 값을 등록합니다. GitHub 무료 개인 비공개 저장소에서도 쓸 수 있도록 별도의 Environments 기능이나 승인자를 요구하지 않습니다.

Secrets:

| 이름 | 값 |
| --- | --- |
| `SUPABASE_ACCESS_TOKEN` | Supabase 계정 access token |
| `SUPABASE_DB_PASSWORD` | 해당 프로젝트의 DB 비밀번호 |
| `VERCEL_TOKEN` | Vercel 배포 token |

Variables:

| 이름 | 값 |
| --- | --- |
| `SUPABASE_PROJECT_REF` | Supabase 프로젝트 reference ID |
| `VERCEL_ORG_ID` | Vercel Team/Account ID |
| `VERCEL_PROJECT_ID` | Vercel Project ID |

현재 정적 시안은 Supabase URL/키를 읽지 않습니다. 따라서 인증용 비밀 키를 Vercel의 브라우저 환경변수에 넣지 마세요. 후속 서버 구현에서 `.env.example`의 서버 전용 값을 연결합니다.

## 5. 전체 파이프라인 전환 후 확인

1. GitHub Actions의 `Check and deploy`를 `main`에서 실행합니다.
2. `check`와 `production` 두 작업이 성공하는지 확인합니다.
3. Actions 요약에 표시된 배포 주소에서 로그인 시안, 프로필 이동, 네 가지 메뉴를 확인합니다.
4. Supabase Storage에서 `study-materials`가 private인지 확인합니다.
5. 변경을 `main`에 push하여 두 번째 배포가 같은 운영 도메인에 반영되는지 확인합니다. DB 변경이 포함되는 경우에만 초기 SQL 적용과 마이그레이션 기록도 확인합니다.

## 이후 수정 방법

```sh
node scripts/check.cjs
node --test tests/deployment.test.cjs
git add .
git commit -m "Describe the change"
git push origin main
```

DB 변경은 새 SQL 파일을 `supabase/migrations/`에 추가합니다. 이미 적용한 파일은 수정하지 않습니다. 전체 파이프라인 모드에서는 DB 변경 실패 시 앱 배포를 진행하지 않습니다. 현재 Vercel Git 모드에서는 SQL 파일을 자동 적용하지 않습니다. 새 DB 구조는 이전 앱 코드에서도 작동하도록 추가 후 전환하는 방식으로 작성하세요. Vercel 버전 되돌리기는 DB를 되돌리지 않습니다.

로컬 파일 저장만으로 push하지는 않습니다. 수정 중인 코드가 바로 운영에 올라가지 않도록 Git 커밋·push를 배포 시작점으로 사용합니다.

## 참고

공개 시안은 같은 사이트의 JavaScript만 실행하도록 제한합니다. 브라우저에서 API 요청과 폼의 실제 전송을 막고 외부 페이지의 프레임 삽입을 차단합니다. 다음 단계에서 서버 기능을 연결하면 필요한 경로별로 정책을 조정합니다.

실제 학습 자료를 받기 전에는 가입·세션을 서버에서 검증하고, 모든 기록 및 파일 요청에서 사용자 소유권을 확인합니다. 비공개 보관함 접근은 짧은 만료 시간을 둔 서명 URL로 제공하고, 서버에서 파일 크기와 형식을 검증합니다. 계정과 자료를 지우는 경로, 서버 전용 키의 보관, 개인정보를 제외한 로그를 함께 구현합니다.

- [Vercel Build Output API](https://vercel.com/docs/build-output-api)
- [Vercel Git 자동 배포 제어](https://vercel.com/docs/project-configuration/git-configuration)
- [Supabase CLI v3 원격 대상 및 CI 동의 옵션](https://supabase.com/docs/guides/local-development/cli/migrating-to-v3)
- [Vercel Hobby 조건](https://vercel.com/docs/plans/hobby)
- [Supabase 무료 한도](https://supabase.com/pricing)
