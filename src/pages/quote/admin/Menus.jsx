import { useCallback, useEffect, useState } from "react";
import { supabase } from "../../../lib/supabase";
import { onEnter, won } from "../../../lib/utils";
import { Modal } from "../../../components/Ui";
import {
  getBaseMenuOptions,
  saveBaseMenuOptions,
  renameBaseMenuOptions,
  newBaseMenuOption,
  parsePrice,
} from "../baseMenuOptions";
import { splitAddons, setAddonGroup, clearAddonGroup } from "../addonGroups";
import { applyOrder, moveInOrder } from "../quoteOrder";
import {
  readAddonQtyPrefs,
  setAddonQtyEnabled,
  isAddonQtyEnabled,
} from "../addonQtyPrefs";

// group: addon_menus 표를 ‘추가메뉴’("addon")와 ‘추가 옵션’("care") 중 어느 쪽으로 보여주는지.
// 지정하면 이 표에서 새로 추가한 항목의 소속을 저장해서, 이름과 상관없이 이 표에 남게 한다.
function MenuTable({ title, hint, table, list, userId, onChange, options, orderCategory, onMoved, qtyToggle, group }) {
  const [newName, setNewName] = useState("");
  // 추가메뉴·추가 옵션의 수량 스테퍼 ON/OFF 설정
  const [qtyPrefs, setQtyPrefs] = useState(readAddonQtyPrefs);
  const [saving, setSaving] = useState(false);

  function toggleQty(r) {
    setAddonQtyEnabled(r.id, !isAddonQtyEnabled(r.id, r.name, qtyPrefs));
    setQtyPrefs(readAddonQtyPrefs());
  }

  // 새 항목을 만들면서, 만들어진 id를 받아 어느 표 소속인지 저장한다.
  async function add() {
    const name = newName.trim();
    if (!name || saving) return;
    setSaving(true);
    const { data, error } = await supabase.from(table)
      .insert({ user_id: userId, name, price: 0 })
      .select()
      .single();
    if (error) {
      setSaving(false);
      return alert("추가 실패: " + error.message);
    }
    const created = Array.isArray(data) ? data[0] : data;
    if (group) {
      let id = created?.id;
      if (id == null) {
        // insert 응답에 id가 없으면 방금 만든 행을 이름으로 다시 찾는다.
        const { data: rows } = await supabase.from(table).select("*").eq("name", name)
          .order("created_at", { ascending: false }).limit(1);
        id = rows?.[0]?.id;
      }
      if (id == null || !setAddonGroup(id, group)) {
        alert(`'${name}'은(는) 추가됐지만 분류 저장에 실패했어요. 브라우저 저장 공간을 확인한 뒤 표에서 ‘이동’ 버튼으로 옮겨 주세요.`);
      }
    }
    setSaving(false);
    setNewName("");
    onChange();
  }
  async function rename(r) {
    const name = prompt("이름 수정", r.name)?.trim();
    if (!name || name === r.name) return;
    await supabase.from(table).update({ name }).eq("id", r.id);
    // 기본메뉴 이름을 바꾸면 저장해 둔 세부 옵션도 새 이름으로 따라간다.
    if (options) renameBaseMenuOptions(r.name, name);
    onChange();
  }
  async function updatePrice(r, value) {
    const price = Number(value);
    if (Number.isNaN(price) || price === Number(r.price)) return;
    await supabase.from(table).update({ price }).eq("id", r.id);
    onChange();
  }
  async function remove(r) {
    if (!confirm(`'${r.name}'을(를) 삭제할까요?`)) return;
    await supabase.from(table).delete().eq("id", r.id);
    if (group) clearAddonGroup(r.id);
    onChange();
  }
  // 반대쪽 표로 옮긴다(이름이 키워드와 맞지 않아도 표를 따라간다).
  function moveGroup(r) {
    const target = group === "care" ? "addon" : "care";
    if (!setAddonGroup(r.id, target)) {
      alert("분류 저장에 실패했습니다. 브라우저 저장 공간을 확인해 주세요.");
      return;
    }
    onChange();
  }
  function move(r, delta) {
    if (!orderCategory) return;
    moveInOrder(list, orderCategory, r.id, delta);
    onMoved?.();
  }

  return (
    <div className="panel">
      <h3>{title}</h3>
      {hint && <div className="hint" style={{ marginBottom: 12 }}>{hint}</div>}
      <table className="table">
        <thead>
          <tr>
            <th style={{ width: 58 }}>순서</th>
            <th>이름</th>
            <th className="r">금액</th>
            {qtyToggle && <th className="r">수량</th>}
            {options && <th className="r">세부옵션</th>}
            <th></th>
          </tr>
        </thead>
        <tbody>
          {list.length === 0 && (
            <tr><td colSpan={4 + (options ? 1 : 0) + (qtyToggle ? 1 : 0)} className="empty">등록된 항목이 없습니다.</td></tr>
          )}
          {list.map((r, i) => (
            <tr key={r.id}>
              <td>
                <div className="order-btns">
                  <button className="btn sm" onClick={() => move(r, -1)}
                    disabled={i === 0 || !orderCategory} aria-label="위로">▲</button>
                  <button className="btn sm" onClick={() => move(r, 1)}
                    disabled={i === list.length - 1 || !orderCategory} aria-label="아래로">▼</button>
                </div>
              </td>
              <td>
                <span className="chip" onClick={() => rename(r)}>{r.name}</span>
              </td>
              <td className="r">
                <input
                  key={r.price}
                  className="input sm r"
                  type="number"
                  defaultValue={r.price}
                  onBlur={(e) => updatePrice(r, e.target.value)}
                  onKeyDown={(e) => onEnter(e, () => e.currentTarget.blur())}
                />
              </td>
              {qtyToggle && (
                <td className="r">
                  <button
                    className={`btn sm ${isAddonQtyEnabled(r.id, r.name, qtyPrefs) ? "primary" : ""}`}
                    onClick={() => toggleQty(r)}
                    title="수량 ON이면 선택했을 때 − 1 + 스테퍼가 나오고, OFF면 한 번 눌러 켜고 끄는 칩이 됩니다.">
                    수량 {isAddonQtyEnabled(r.id, r.name, qtyPrefs) ? "ON" : "OFF"}
                  </button>
                </td>
              )}
              {options && (
                <td className="r">
                  <button className="btn sm" onClick={() => options.onEdit(r)}>
                    옵션 ({options.countFor(r)})
                  </button>
                </td>
              )}
              <td className="r">
                {group && (
                  <button className="btn sm" onClick={() => moveGroup(r)}
                    title={group === "care" ? "이 항목을 위 ‘추가메뉴’ 표로 옮깁니다." : "이 항목을 아래 ‘추가 옵션 (보강·케어)’ 표로 옮깁니다."}>
                    {group === "care" ? "→ 추가메뉴" : "→ 추가 옵션"}
                  </button>
                )}
                <button className="btn sm danger" onClick={() => remove(r)}>삭제</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
        <input className="input" placeholder="새 항목 이름"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          onKeyDown={(e) => onEnter(e, add)} />
        <button className="btn primary" onClick={add} disabled={saving}>추가</button>
      </div>
    </div>
  );
}

export default function Menus({ user }) {
  const [baseMenus, setBaseMenus] = useState([]);
  const [addonMenus, setAddonMenus] = useState([]);
  const [optionMenu, setOptionMenu] = useState(null);
  const [optionRows, setOptionRows] = useState([]);
  const [optionTick, setOptionTick] = useState(0);
  const [orderTick, setOrderTick] = useState(0);

  const load = useCallback(async () => {
    const [b, a] = await Promise.all([
      supabase.from("base_menus").select("*").order("created_at"),
      supabase.from("addon_menus").select("*").order("created_at"),
    ]);
    setBaseMenus(b.data ?? []);
    setAddonMenus(a.data ?? []);
  }, []);

  useEffect(() => {
    // Supabase의 외부 데이터를 화면 진입 시 동기화한다.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  function openOptions(menu) {
    setOptionMenu(menu);
    setOptionRows(getBaseMenuOptions(menu.name));
  }

  function patchOption(id, patch) {
    setOptionRows((rows) => rows.map((o) => (o.id === id ? { ...o, ...patch } : o)));
  }

  // 폰 숫자 키패드에는 -가 없을 때가 있어서, ± 버튼으로 부호를 바꿀 수 있게 한다.
  function flipSign(o) {
    const raw = String(o.price ?? "").trim();
    if (raw.startsWith("-") || raw.startsWith("−")) patchOption(o.id, { price: raw.slice(1) });
    else if (raw) patchOption(o.id, { price: `-${raw}` });
    else patchOption(o.id, { price: "-" });
  }

  function saveOptions() {
    if (!optionMenu) return;
    const cleaned = optionRows
      .map((o) => ({ ...o, label: o.label.trim() }))
      .filter((o) => o.label);
    if (!saveBaseMenuOptions(optionMenu.name, cleaned)) {
      alert("저장에 실패했습니다. 브라우저 저장 공간을 확인해 주세요.");
      return;
    }
    setOptionTick((n) => n + 1);
    setOptionMenu(null);
    setOptionRows([]);
  }

  // 순서는 localStorage에 저장되므로, 바뀔 때마다 다시 읽어 정렬한다.
  void orderTick;
  const orderedBase = applyOrder(baseMenus, "base");
  const grouped = splitAddons(addonMenus);
  const orderedAddon = applyOrder(grouped.addon, "addon");
  const orderedCare = applyOrder(grouped.care, "care");

  return (
    <div>
      <div className="page-head">
        <h1 className="page-title">기본/추가메뉴 관리</h1>
      </div>
      <MenuTable title="기본메뉴 (단일 선택)" table="base_menus"
        list={orderedBase} userId={user.id} onChange={load}
        orderCategory="base" onMoved={() => setOrderTick((n) => n + 1)}
        options={{
          countFor: (r) => {
            void optionTick; // 옵션 저장 후 개수 표시를 다시 계산한다.
            return getBaseMenuOptions(r.name).length;
          },
          onEdit: openOptions,
        }} />

      <MenuTable title="추가메뉴 (다중 선택)" table="addon_menus"
        hint="제거·연장 1손·기장추가·야간시술처럼 시술에 바로 붙는 항목입니다. 여기서 새로 추가한 항목은 이름과 상관없이 이 목록에 남아요(이름에 ‘케어’가 들어가도 이 표에서 추가하면 추가메뉴). 각 행의 수량 ON/OFF로 견적 화면의 − 1 + 스테퍼를 켜고 끌 수 있습니다(기본: 1손·1개·개당이 이름에 든 항목만 ON)."
        list={orderedAddon} userId={user.id} onChange={load}
        orderCategory="addon" onMoved={() => setOrderTick((n) => n + 1)} qtyToggle
        group="addon" />

      <MenuTable title="추가 옵션 (보강·케어)" table="addon_menus"
        hint="하드젤·리페어·추가 오버레이·랩핑·길이보수·페디 딥케어처럼 보강·케어 항목입니다. 같은 addon_menus 테이블을 쓰며, 여기서 새로 추가한 항목은 이름과 상관없이 이 목록에 남습니다. 예전에 등록된 항목은 이름에 하드젤·리페어·오버레이·랩핑·보수·딥케어·각질·케어가 들어가면 이 목록에 모이고, 다른 이름이면 각 행의 ‘이동’ 버튼으로 옮길 수 있어요. 수량 ON/OFF는 추가메뉴와 같은 설정을 함께 씁니다."
        list={orderedCare} userId={user.id} onChange={load}
        orderCategory="care" onMoved={() => setOrderTick((n) => n + 1)} qtyToggle
        group="care" />

      {optionMenu && (
        <Modal title={`세부 옵션 · ${optionMenu.name}`} wide onClose={() => setOptionMenu(null)}>
          <div className="hint" style={{ marginBottom: 14 }}>
            이 메뉴를 고르면 견적 작성 화면에 아래 옵션 칩이 펼쳐집니다.
            추가/할인 금액을 넣으면 견적 합계에 함께 반영돼요.
            금액은 <b>3000</b>처럼 넣으면 더해지고, <b>-3000</b>처럼 마이너스로 넣으면 그만큼 깎여요.
            폰에서는 입력칸 옆 <b>±</b> 버튼으로 부호를 바꿀 수 있어요.
          </div>
          <table className="table">
            <thead>
              <tr><th>옵션 이름</th><th className="r">추가/할인 금액</th><th></th></tr>
            </thead>
            <tbody>
              {optionRows.length === 0 && (
                <tr><td colSpan={3} className="empty">등록된 세부 옵션이 없습니다.</td></tr>
              )}
              {optionRows.map((o) => (
                <tr key={o.id}>
                  <td>
                    <input className="input sm" style={{ width: "100%" }} value={o.label}
                      placeholder="예: 연하게"
                      onChange={(e) => patchOption(o.id, { label: e.target.value })} />
                  </td>
                  <td className="r">
                    <div className="price-input">
                      <input className="input sm r" type="text" inputMode="numeric"
                        placeholder="예: 3000 또는 -3000"
                        value={o.price}
                        onChange={(e) => patchOption(o.id, { price: e.target.value })}
                        onBlur={() => patchOption(o.id, { price: String(parsePrice(o.price)) })} />
                      <button type="button" className="btn sm sign-btn" onClick={() => flipSign(o)}
                        aria-label="마이너스/플러스 전환" title="마이너스 금액으로 바꾸기">±</button>
                    </div>
                    <div className="hint">{won(o.price)}</div>
                  </td>
                  <td className="r">
                    <button className="btn sm danger"
                      onClick={() => setOptionRows((rows) => rows.filter((x) => x.id !== o.id))}>
                      삭제
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
            <button className="btn" onClick={() => setOptionRows((rows) => [...rows, newBaseMenuOption()])}>
              + 옵션 추가
            </button>
          </div>
          <div className="hint" style={{ marginTop: 12 }}>
            세부 옵션은 이 브라우저에만 저장됩니다(DB 구조는 그대로). 같은 폰·같은 브라우저에서 견적을 낼 때 그대로 적용돼요.
          </div>
          <div className="modal-actions">
            <button className="btn" onClick={() => setOptionMenu(null)}>취소</button>
            <button className="btn primary" onClick={saveOptions}>저장</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
