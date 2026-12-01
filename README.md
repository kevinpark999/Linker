# 학습 도움 앱

수능 수학 학습 앱의 화면 시안과 배포 기반입니다. 현재 화면은 예시 데이터로 동작하며 실제 소셜 인증, AI 응답, 사용자 기록 저장은 아직 연결하지 않았습니다.

## 실행과 빌드

Node.js 24를 사용합니다. 현재 시안은 외부 패키지 설치 없이 실행할 수 있습니다.

```sh
node output/preview-server.cjs
node scripts/check.cjs
node --test tests/deployment.test.cjs
node scripts/build.cjs
```

미리보기는 `http://127.0.0.1:5217`입니다. 다른 포트는 `PORT` 환경변수로 지정합니다. npm이 설치되어 있으면 `npm run dev`, `npm run build`, `npm test`도 사용할 수 있습니다.

주 화면의 원본은 `output/study-app.fragment.html`, 바깥 문서와 아이콘 처리는 `output/preview-shell.html`입니다. 개별 디자인 작업용 fragment/CSS/JS 파일의 변경은 주 화면에 자동 병합되지 않습니다. 주 화면을 수정하려면 원본 fragment를 수정하세요. `output/app-preview.html`은 미리보기 실행 시 생성하는 결과물입니다.

사고 모드 별도 예시는 `output/thinking-mode.html`과 `output/thinking-mode.js`입니다. 빌드 결과는 `dist/`, Vercel 업로드 결과는 `.vercel/output/`에 생성합니다. 화면의 디자인과 예시 학습 흐름은 유지하고, 이번 작업에서는 Next.js로의 화면 재작성이나 인증·AI 기능 개발을 진행하지 않았습니다.

## 자동 배포

설정 파일: `.github/workflows/deploy.yml`

- PR: 화면 조립, JavaScript 문법, 배포 파일과 내부 링크를 검사합니다.
- `main` push: Vercel Git 연동이 검사와 테스트를 실행하고 통과한 화면을 운영 주소에 자동 배포합니다. GitHub Actions에서도 같은 검사를 실행합니다.
- Vercel 자체 Git 자동 배포는 `vercel.json`에서 활성화했습니다. 별도 배포 토큰 없이 코드 변경을 반영합니다. 다른 브랜치의 미리보기는 Vercel Git 연동이 담당합니다.
- DB 변경 자동 적용은 아직 활성화하지 않았습니다. Supabase의 초기 비공개 보관함은 대시보드에서 생성했습니다. 실제 인증·기록 저장 연결은 후속 작업입니다.
- 전체 DB + 앱 순차 배포 코드도 남겨 두었습니다. 필요한 Secrets/Variables를 등록하고, Vercel Git 배포를 끈 뒤 `DEPLOY_MODE=pipeline`을 설정해야 활성화됩니다. 이 모드에서만 DB 변경 후 앱 배포 순서와 동시 배포 대기를 보장합니다.

운영 주소: https://linker-blush-one.vercel.app/ · 저장소: https://github.com/kevinpark999/Linker

로컬 파일 저장만으로 배포되지는 않습니다. 커밋하고 `main`에 push하면 자동 배포됩니다. [배포 안내](docs/deployment.md)를 참고하세요.

## Supabase

Free 플랜의 프로젝트 1개로 시작합니다. `supabase/migrations/`의 초기 변경은 `study-materials` 비공개 파일 보관함만 만듭니다. 자료 형식·용량 정책, 점수 기준, 인증 테이블은 이번에 확정하지 않습니다.

Better Auth를 후속 구현할 계획이므로 Supabase Auth의 사용자를 가정하는 접근 정책을 만들지 않았습니다. 브라우저에는 업로드 권한이 없으며, 실제 업로드 기능을 개발할 때 서버에서 본인 자료인지 검사하고 서명 URL을 발급해야 합니다. 화면의 로그인 버튼은 현재 시안 동작 그대로입니다.

## 운영 범위

Vercel은 Hobby, Supabase는 Free로 연결합니다. 유료 기능이나 업그레이드를 자동 신청하는 코드는 없습니다. 무료 한도 초과나 프로젝트 일시 중지는 각 서비스 대시보드에서 확인해야 하며, 비활성 중지를 우회하는 주기적 호출은 설정하지 않았습니다.

정적 화면을 공개하는 배포 기반이며, 사용자별 학습 앱 전체를 구현한 상태는 아닙니다. 이후 서버·인증 기능을 추가할 때 서버용 빌드와 CI 검증도 함께 확장해야 합니다.
