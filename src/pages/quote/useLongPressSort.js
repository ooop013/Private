// 꾹 눌러서 순서 이동 (롱프레스 드래그 정렬).
//
// - 항목(또는 ⠿ 핸들)을 약 250ms 꾹 누르면 들린 상태(.is-dragging)가 되고,
//   손가락/마우스를 끌면 그 자리에서 순서가 바로 바뀐다.
// - 누른 뒤 250ms 안에 8px 넘게 움직이면 일반 스크롤로 보고 취소한다.
//   (평소 화면 스크롤을 방해하지 않기 위해)
// - 롱프레스가 켜진 뒤에만 touchmove 기본 동작을 막아, 그때부터 드래그로 움직인다.
// - 항목에는 `data-sort-id`만 달면 되고, 컨테이너에 반환값(containerProps)을 펼친다.
//
// 사용:
//   const sort = useLongPressSort({ onMove: (fromId, toId) => move(...), onEnd: () => save() });
//   <tbody {...sort.containerProps}> <tr data-sort-id={r.id} className={sort.dragId === r.id ? "is-dragging" : ""}>

import { useCallback, useEffect, useRef, useState } from "react";

export const HOLD_MS = 250;
export const MOVE_TOLERANCE = 8;

// 입력칸·버튼 위에서 꾹 누르는 것은 드래그가 아니라 그 요소의 동작으로 둔다.
const IGNORE_SELECTOR = "input, select, textarea, button, a, label, [data-no-sort]";

// 축이 세로인 표(1D)에서는 가운데를 지날 때, 가로 칩 줄은 좌우 가운데를 지날 때,
// 그리드(2D)에서는 읽는 순서(위→아래, 같은 줄이면 왼쪽→오른쪽)의 앞/뒤로 판단한다.
export function isAfterPointer(rect, x, y, axis) {
  if (!rect) return false;
  if (axis === "grid") {
    if (y < rect.top) return false;
    if (y > rect.bottom) return true;
    return x > rect.left + rect.width / 2;
  }
  if (axis === "x") return x > rect.left + rect.width / 2;
  return y > rect.top + rect.height / 2;
}

// 지금 위치(fromIndex)에서 hover 항목의 앞/뒤(targetIndex)로 옮길 때의 최종 인덱스.
export function resolveTargetIndex(fromIndex, hoverIndex, after) {
  if (fromIndex < 0 || hoverIndex < 0) return fromIndex;
  const raw = hoverIndex + (after ? 1 : 0);
  if (raw <= fromIndex) return raw;
  return raw - 1; // 자기 자신을 뺀 뒤의 자리
}

export function useLongPressSort({ onMove, onEnd, axis = "y", holdMs = HOLD_MS, tolerance = MOVE_TOLERANCE, disabled = false }) {
  const [dragId, setDragId] = useState(null);
  const onMoveRef = useRef(onMove);
  const onEndRef = useRef(onEnd);
  const stateRef = useRef(null);
  const suppressClickRef = useRef(false);
  const timerRef = useRef(null);
  const hostRef = useRef(null);

  useEffect(() => {
    onMoveRef.current = onMove;
  }, [onMove]);

  useEffect(() => {
    onEndRef.current = onEnd;
  }, [onEnd]);

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const stop = useCallback((reset = true) => {
    clearTimer();
    const s = stateRef.current;
    if (s) {
      window.removeEventListener("pointermove", s.onMove);
      window.removeEventListener("pointerup", s.onUp);
      window.removeEventListener("pointercancel", s.onUp);
    }
    if (reset) {
      stateRef.current = null;
      setDragId(null);
      document.body.classList.remove("is-sorting");
    }
  }, [clearTimer]);

  // 롱프레스가 켜진 동안에는 손가락으로 화면이 스크롤되지 않게 막는다.
  // (React의 touchmove는 passive라 preventDefault가 안 먹어서 직접 단다)
  useEffect(() => {
    const onTouchMove = (e) => {
      const host = hostRef.current;
      if (!stateRef.current?.active) return;
      if (host && e.target instanceof Node && !host.contains(e.target)) return;
      if (e.cancelable) e.preventDefault();
    };
    document.addEventListener("touchmove", onTouchMove, { passive: false });
    return () => document.removeEventListener("touchmove", onTouchMove);
  }, []);

  useEffect(() => () => stop(), [stop]);

  const containerProps = {
    ref: (el) => {
      hostRef.current = el;
    },
    onPointerDownCapture: (e) => {
      if (disabled) return;
      if (e.pointerType === "mouse" && e.button !== 0) return;
      if (e.target?.closest?.(IGNORE_SELECTOR)) return;
      const host = e.target?.closest?.("[data-sort-id]");
      if (!host || !e.currentTarget?.contains?.(host)) return;
      const id = host.getAttribute("data-sort-id");
      if (!id) return;

      stop();
      const s = {
        id,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        active: false,
        onMove: null,
        onUp: null,
      };
      stateRef.current = s;

      s.onMove = (ev) => {
        const cur = stateRef.current;
        if (!cur || ev.pointerId !== cur.pointerId) return;
        const dx = ev.clientX - cur.startX;
        const dy = ev.clientY - cur.startY;
        if (!cur.active) {
          // 롱프레스 전에 손가락이 움직이면 스크롤로 보고 포기한다.
          if (Math.hypot(dx, dy) > tolerance) stop();
          return;
        }
        if (ev.cancelable) ev.preventDefault();
        const el = document.elementFromPoint(ev.clientX, ev.clientY);
        const hover = el?.closest?.("[data-sort-id]");
        const hoverId = hover?.getAttribute("data-sort-id");
        if (!hoverId || hoverId === cur.id) return;
        const after = isAfterPointer(hover.getBoundingClientRect(), ev.clientX, ev.clientY, axis);
        onMoveRef.current?.(cur.id, hoverId, after);
      };

      s.onUp = (ev) => {
        const cur = stateRef.current;
        if (!cur || (ev.pointerId != null && ev.pointerId !== cur.pointerId)) return;
        const wasActive = cur.active;
        stop();
        if (wasActive) {
          suppressClickRef.current = true;
          window.setTimeout(() => {
            suppressClickRef.current = false;
          }, 60);
          // 끌어서 순서를 바꿨으면 다 놓은 순간을 알린다(저장·계정 업로드에 쓴다).
          try {
            onEndRef.current?.();
          } catch {
            // 정리 콜백 하나가 실패해도 드래그 종료 처리는 그대로 둔다.
          }
        }
      };

      window.addEventListener("pointermove", s.onMove, { passive: false });
      window.addEventListener("pointerup", s.onUp);
      window.addEventListener("pointercancel", s.onUp);

      timerRef.current = window.setTimeout(() => {
        const cur = stateRef.current;
        if (!cur) return;
        cur.active = true;
        setDragId(cur.id);
        document.body.classList.add("is-sorting");
        suppressClickRef.current = true;
        try {
          navigator.vibrate?.(8);
        } catch {
          // 진동이 없는 기기에서는 조용히 넘어간다.
        }
      }, holdMs);
    },
    // 드래그가 끝난 직후의 클릭(이름 수정 등)이 실행되지 않게 한다.
    onClickCapture: (e) => {
      if (!suppressClickRef.current) return;
      e.preventDefault();
      e.stopPropagation();
    },
    onContextMenu: (e) => {
      if (stateRef.current?.active) e.preventDefault();
    },
  };

  return { containerProps, dragId, isDragging: dragId != null };
}
