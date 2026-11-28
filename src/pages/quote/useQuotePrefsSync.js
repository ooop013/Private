import { useEffect, useState, useSyncExternalStore } from "react";
import { subscribePrefs } from "./quotePrefs.js";
import { getSyncStatus, subscribeSyncStatus, syncQuotePrefs } from "./quotePrefsRemote.js";

// 견적·관리 화면이 공통으로 쓰는 ‘기기 설정 동기화’ 훅.
//
// · 화면이 열릴 때, 그리고 폰/브라우저로 다시 돌아올 때 계정 값을 확인해
//   이 브라우저 값보다 새로우면 localStorage에 반영한다(PC에서 고친 세부 옵션·파츠 분류 등).
// · 값이 바뀌면 화면이 다시 그려지도록 버전 숫자를 돌려준다.
export function useQuotePrefsSync() {
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let alive = true;
    const run = () => {
      syncQuotePrefs()
        .then((result) => {
          if (!alive) return;
          if (result?.changed) setVersion((n) => n + 1);
        })
        .catch(() => {});
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") run();
    };

    const unsubscribe = subscribePrefs(() => setVersion((n) => n + 1));
    run();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);

    return () => {
      alive = false;
      unsubscribe();
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, []);

  return version;
}

// 지금 계정과 맞추고 있는지·마지막으로 맞춘 때·실패 사유를 화면에 그대로 쓰는 훅.
export function useQuoteSyncStatus() {
  return useSyncExternalStore(subscribeSyncStatus, getSyncStatus, getSyncStatus);
}
