# 무료 플랜 계정 연결 및 자동 배포

## 준비된 것과 남은 것

로컬 빌드, 배포 검사, GitHub Actions, 비공개 Storage 초기 마이그레이션을 준비했습니다. 실제 GitHub 저장소 생성·push, Vercel Hobby 프로젝트, Supabase Free 프로젝트 생성과 계정 연결, 원격 DB 적용 및 첫 배포 확인은 계정 로그인 후 진행해야 합니다. 이 문서의 설정만으로 계정이나 프로젝트가 생성되지는 않습니다.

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
3. 빌드 명령은 `node scripts/check.cjs && node scripts/build.cjs`, 출력 디렉터리는 `dist`입니다. `vercel.json`에 같은 설정이 있습니다.
4. 유료 부가 기능을 선택하지 않습니다. 최초 가져오기 시 Vercel이 직접 수행하는 초기 배포가 있을 수 있습니다. 이후 자동 업데이트는 GitHub Actions가 담당합니다.
5. 프로젝트 설정에서 Project ID와 Team/Account ID(환경변수 이름은 `VERCEL_ORG_ID`)를 확인합니다.
6. 계정 설정에서 배포용 token을 발급해 GitHub secret으로 보관합니다.

## 4. GitHub 저장소의 배포 설정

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

## 5. 첫 배포 확인

1. GitHub Actions의 `Check and deploy`를 `main`에서 실행합니다.
2. `check`와 `production` 두 작업이 성공하는지 확인합니다.
3. Actions 요약에 표시된 배포 주소에서 로그인 시안, 프로필 이동, 네 가지 메뉴를 확인합니다.
4. Supabase Storage에서 `study-materials`가 private인지 확인합니다.
5. 화면 문구 한 곳을 수정하고 `main`에 push하여 두 번째 배포가 같은 운영 도메인에 반영되는지 확인합니다. 이 확인까지 마쳐야 자동 배포 연결 완료로 판단합니다.

## 이후 수정 방법

```sh
node scripts/check.cjs
node --test tests/deployment.test.cjs
git add .
git commit -m "Describe the change"
git push origin main
```

DB 변경은 새 SQL 파일을 `supabase/migrations/`에 추가합니다. 이미 적용한 파일은 수정하지 않습니다. DB 변경이 실패하면 앱 배포를 진행하지 않습니다. 새 DB 구조는 이전 앱 코드에서도 작동하도록 추가 후 전환하는 방식으로 작성하세요. Vercel 버전 되돌리기는 DB를 되돌리지 않습니다.

로컬 파일 저장만으로 push하지는 않습니다. 수정 중인 코드가 바로 운영에 올라가지 않도록 Git 커밋·push를 배포 시작점으로 사용합니다.

## 참고

- [Vercel Build Output API](https://vercel.com/docs/build-output-api)
- [Vercel Git 자동 배포 제어](https://vercel.com/docs/project-configuration/git-configuration)
- [Supabase CLI v3 원격 대상 및 CI 동의 옵션](https://supabase.com/docs/guides/local-development/cli/migrating-to-v3)
- [Vercel Hobby 조건](https://vercel.com/docs/plans/hobby)
- [Supabase 무료 한도](https://supabase.com/pricing)
