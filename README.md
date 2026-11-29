# ROOM9 매출관리 (Private)

대구 수성구 1인 네일샵 **room9** 원장용 프라이빗 장부 앱.
매출·재료비·가계부·견적·방문예정 고객을 한 곳에서 관리한다.

- React 19 + Vite + Supabase(Auth, Postgres, Storage)
- 레트로 깍두기 디자인: `Galmuri11` (+ `NeoDunggeunmo` 대체), 크림 종이 `#fcf8ee` / `#efe8d8`,
  잉크 테두리 `#1d1a16` 2px, 픽셀 그림자 `4px 4px 0`
- **초대 전용**: `app_invites` 명단에 있는 이메일만 앱에 들어올 수 있다.

## 화면

| 탭 | 내용 |
| --- | --- |
| 홈 | 월 총매출·순이익·카드 수수료·정산대기, 캘린더, 일별 매출 차트, 카드·현금 비중 |
| 매출관리 | 날짜별 매출 등록/수정, 분할결제, 카드 정산금액 입력 |
| 재료비관리 | 재료비 등록, 카테고리 관리, 기간별 CSV 내보내기 |
| 가계부 | 지출내역(수입/지출/이체), 계좌관리, 예산관리 |
| 견적 | 가격규칙 기반 시술 조립 견적, 등급(베이직·스탠다드·프리미엄 등)별 단가, 가격표 관리 |
| 방문예정 | 방문 고객과 요청 아트 이미지 |

## 시작하기

```bash
npm install
cp .env.example .env.local     # 값을 채운다
npm run dev
```

`VITE_SUPABASE_URL` 과 `VITE_SUPABASE_PUBLISHABLE_KEY`(= anon public key)가 필요하다.
값이 없으면 앱은 흰 화면 대신 설정 안내 화면을 보여 준다.

## Supabase 준비 (한 번만)

1. **기존 스키마**는 그대로 둔다. 이미 적용되어 있다면 다시 실행하지 않아도 된다
   (`supabase/schema.sql`, `split-payments.sql`, `visits.sql`).
2. **초대 잠금** — SQL Editor 에서 `supabase/invite-gate.sql` 실행.
   그다음 본인 이메일을 관리자로 넣는다.

   ```sql
   insert into public.app_invites (email, role, note)
   values ('내이메일@example.com', 'owner', '원장')
   on conflict (email) do update set role = 'owner';
   ```

   이걸 넣기 전에는 명단이 비어 있어 잠금이 열려 있고, 앱 위쪽에 안내 띠가 뜬다.
3. (선택) 서버에서까지 강제하려면 `supabase/invite-gate-strict.sql` 실행.
   실행 전에 본인 이메일이 owner 로 들어 있는지 반드시 확인한다.
4. (선택) 초대받지 않은 이메일의 **회원가입 자체를 막으려면**
   `invite-gate-strict.sql` 의 `before_user_created_hook` 함수를 만든 뒤
   Dashboard > Authentication > Hooks > *Before user created* 에서 선택한다.

## 초대 관리

관리자(owner)로 로그인하면 오른쪽 위 **초대 관리** 버튼이 보인다.
이메일을 추가하면 그 사람은 로그인 화면에서 같은 이메일로 회원가입한 뒤 들어올 수 있다.
명단에서 지우면 그 계정은 앱에 들어올 수 없다(계정 자체는 남는다).

## 빌드 / 배포

```bash
npm run build     # dist/
npm run preview
```

- **Vercel / Netlify**: 환경변수 두 개를 넣고 그대로 배포. (`base` 는 `/`)
- **GitHub Pages**: `VITE_BASE=/Private/ npm run build` 로 빌드해 `dist/` 를 올린다.
  비공개 저장소의 Pages 는 유료 플랜이 필요하다.
  또 anon key 는 빌드 결과물에 그대로 들어가므로, 저장소를 공개로 두면
  누구나 읽을 수 있다는 점을 감안한다(데이터는 RLS+초대 잠금으로 보호).

## 견적의 등급 단가

규칙마다 등급(베이직·스탠다드·프리미엄 …)을 붙이고 등급별 금액과 **손님 안내 메모**를 적을 수 있다
(가격표 관리 > 가격규칙 > 등급 단가 · 옵션).

- 그 규칙을 쓰는 파츠는 견적 만들기에서 등급별로 `− 수량 +` 을 따로 담는다(베이직 1개 + 프리미엄 1개).
- 등급 이름·금액·메모는 손님에게 보여 주는 견적 화면에 나오고,
  영수증 이미지·카톡 복사 문구에는 `파츠명 (등급명)` 으로만 나간다(메모는 넣지 않는다).
- 등급 설정은 DB가 아니라 견적 기기 설정(`quotePrefs`, `room9_rule_grades_v1`)에 저장되어
  폰·PC로 함께 동기화된다. 등급이 없는 규칙의 파츠는 예전처럼 수량-금액 티어로 동작한다.

## 디자인

`src/index.css` 한 파일에 디자인 토큰과 모든 화면 스타일이 들어 있다.
컴포넌트는 기존 클래스 이름을 그대로 쓰므로, 마크업/데이터를 건드리지 않고
스타일만 바꿀 수 있다. 폰트는 `src/assets/fonts/` 에 자체 호스팅한다.

- Galmuri11 (본문·제목), GalmuriMono11 (금액·숫자), Galmuri9 (작은 라벨)
- NeoDunggeunmo (대체 글꼴)
