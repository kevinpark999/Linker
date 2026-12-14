# 무료 플랜 계정 연결 및 자동 배포

## 준비된 것과 남은 것

GitHub `kevinpark999/Linker`, Vercel Hobby `linker`, Supabase Free 프로젝트를 사용합니다. 소셜 로그인, 프로필 저장, 나이스 학교 검색, 텍스트 GPT 대화는 서버 환경 변수와 DB 마이그레이션을 적용하면 활성화됩니다.

## 실제 기능 활성화

사진 첨부는 보관함 선택·기기 카메라 촬영을 지원합니다(기기와 브라우저에 따라 기본 파일 선택기가 열릴 수 있습니다). JPG·PNG·WebP 한 장, 원본 최대 12MB를 지원하며 큰 사진은 기기에서 최대 2400px/전송 2MB 이하로 줄입니다. PDF는 10MB, 텍스트 파일은 12KB/3000자까지 지원합니다. 2MB를 넘는 PDF는 2MB씩 나눠 OpenAI에 보내고, 인식이 끝나면 임시 파일 삭제를 요청합니다. 임시 파일에는 1시간 만료도 설정합니다. 앱의 학습 기록에는 첨부 이름과 인식한 내용이 저장됩니다.

첨부 없이 설명한 문제는 `/api/problem-search`에서 OpenAI 웹 검색을 사용합니다. 출처와 전체 문제를 확인한 뒤 시작하며, 확인 가능한 출처가 없으면 찾지 못했다고 표시합니다. 원문을 직접 입력했다면 입력창의 ‘검색 없이 시작’을 선택할 수 있습니다. 이미지 인식과 웹 검색은 `OPENAI_API_KEY`가 필요하며 웹 검색 도구 비용은 일반 대화 비용에 추가됩니다. 키가 없거나 검색 오류가 나면 검색 성공이나 미발견으로 위장하지 않고 연결 오류를 안내합니다.

1. 현재 Supabase 운영 프로젝트의 초기 인증 테이블은 SQL Editor에서 적용했습니다. 다른 환경에는 `supabase/migrations/20261201010000_linker_accounts.sql`을 한 번 적용합니다. 운영에서 CLI 자동 적용을 켤 때에는 이미 적용한 저장소·인증 초기 변경을 확인해 마이그레이션 이력을 동기화합니다.
   - 학습 기록과 학습 상황을 배포하기 전 `supabase/migrations/20261201020000_study_activity.sql`을 적용합니다. 완료한 타이머 세션과 저장된 대화를 한국 시간 기준으로 집계합니다.
2. [Vercel 환경 변수](https://vercel.com/kevinpark999-8233/linker/settings/environment-variables)에서 **Production**에 값을 등록합니다. DB 비밀번호와 키는 환경 변수에만 입력하세요.
   - `DATABASE_URL`에는 Supabase Connect 화면의 Session pooler PostgreSQL 연결 문자열을 넣습니다. DB 비밀번호에 특수 문자가 있으면 URL 인코딩합니다. TLS 인증서 검증을 끄지 마세요.
   - `BETTER_AUTH_URL`은 `https://linker-blush-one.vercel.app`입니다. `BETTER_AUTH_SECRET`은 비밀번호 관리 도구 등으로 생성한 32자 이상의 무작위 값입니다.
   - 각 개발자 콘솔의 client ID·secret을 각각 `GOOGLE_CLIENT_ID`·`GOOGLE_CLIENT_SECRET`, `KAKAO_CLIENT_ID`·`KAKAO_CLIENT_SECRET`, `NAVER_CLIENT_ID`·`NAVER_CLIENT_SECRET`에 넣습니다. 카카오·네이버는 계정 식별자만 사용하므로 이메일이나 프로필을 필수 동의 항목으로 설정할 필요가 없습니다.
   - 이메일 회원가입과 비밀번호 재설정을 열려면 `RESEND_API_KEY`와 발신 주소 `AUTH_EMAIL_FROM`을 등록합니다. 발신 주소는 Resend에서 인증한 도메인을 사용합니다.
   - `OPENAI_API_KEY`에는 OpenAI API 프로젝트 키를 넣습니다. 학습 프로필을 저장한 모든 로그인 사용자가 GPT를 이용할 수 있습니다. 앱에서 일일 요청 횟수는 제한하지 않습니다. 기본 모델은 `gpt-6-luna`이며 `OPENAI_MODEL`로 변경할 수 있습니다.
   - 과학 첨부 원본 대조와 과학 심층해석은 기본 설정에서 `gpt-6.2-astra`를 사용합니다. `OPENAI_MODEL`에 다른 모델을 지정하면 그 모델을 따르며, `OPENAI_SCIENCE_MODEL`로 과학 작업의 모델을 별도로 지정할 수 있습니다.
   - `NEIS_API_KEY`는 기본 검색의 호출 한도나 데이터 범위를 확대할 때 등록할 수 있습니다.
3. 제공자 콘솔에 다음 콜백을 각각 등록합니다.
   - Google `https://linker-blush-one.vercel.app/api/auth/callback/google`
   - 카카오 `https://linker-blush-one.vercel.app/api/auth/callback/kakao`
   - 네이버 `https://linker-blush-one.vercel.app/api/auth/callback/naver`
4. Vercel에서 다시 배포한 다음, 각 로그인 방식으로 가입 → 학교 검색 → 프로필 저장 → 로그아웃 → 재로그인을 확인합니다. 가입한 계정으로 두 학습 모드에 텍스트를 보내 응답을 확인합니다.

운영 테스트에서 미성년 학습자나 실제 개인정보를 받기 전에 가입 동의, 보관 기간, 삭제 방법, AI 처리 고지를 준비합니다. 첨부는 별도 기능입니다.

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

이 자동 배포 설정의 비밀 값은 런타임 환경 변수와 별개입니다. 런타임 키는 Vercel Production의 서버 전용 값으로 등록합니다.

## 5. 전체 파이프라인 전환 후 확인

1. GitHub Actions의 `Check and deploy`를 `main`에서 실행합니다.
2. `check`와 `production` 두 작업이 성공하는지 확인합니다.
3. Actions 요약에 표시된 배포 주소에서 로그인 시안, 프로필 이동, 네 가지 메뉴를 확인합니다.
4. Supabase Storage에서 `study-materials`가 private인지 확인합니다.
5. 변경을 `main`에 push하여 두 번째 배포가 같은 운영 도메인에 반영되는지 확인합니다. DB 변경이 포함되는 경우에만 초기 SQL 적용과 마이그레이션 기록도 확인합니다.

## 이후 수정 방법

국어·영어 학습 기준은 `server/study-skills/<스킬>/SKILL.md`에서 관리합니다. 운영 서버는 과목·갈래·모드에 맞는 파일을 첫 해설과 후속 질문에 적용합니다. 기준을 수정하면 등록된 로컬 Codex 스킬의 같은 파일에 복사하고, 동일한 자료로 두 차례의 응답을 확인합니다. 이 파일들은 Vercel 서버 함수에 포함됩니다.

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

브라우저는 같은 사이트의 JavaScript와 API만 사용하며 일반 폼 전송과 외부 페이지의 프레임 삽입은 차단합니다. OAuth·나이스·GPT 연결은 서버 경로에서 처리합니다.

실제 학습 자료를 받기 전에는 가입·세션을 서버에서 검증하고, 모든 기록 및 파일 요청에서 사용자 소유권을 확인합니다. 비공개 보관함 접근은 짧은 만료 시간을 둔 서명 URL로 제공하고, 서버에서 파일 크기와 형식을 검증합니다. 계정과 자료를 지우는 경로, 서버 전용 키의 보관, 개인정보를 제외한 로그를 함께 구현합니다.

- [Vercel Build Output API](https://vercel.com/docs/build-output-api)
- [Vercel Git 자동 배포 제어](https://vercel.com/docs/project-configuration/git-configuration)
- [Supabase CLI v3 원격 대상 및 CI 동의 옵션](https://supabase.com/docs/guides/local-development/cli/migrating-to-v3)
- [Vercel Hobby 조건](https://vercel.com/docs/plans/hobby)
- [Supabase 무료 한도](https://supabase.com/pricing)
