import { useEffect, useState } from "react";
import { ClockPlus, LogOut, Search } from "lucide-react";
import type { AdminSeat, AdminSeats } from "../lib/management";
import { CAPACITY, EXTENSION_MINUTES, MAX_VISIT_MINUTES, VIP_SEATS } from "../lib/room";
import { api } from "./admin-api";
import { Modal } from "./receipts";
import { duration, pad, timeText } from "./time";

const nameOf = (s: AdminSeat) => s.nickname ?? "사용자 " + s.number;
const modeOf = (s: AdminSeat) => (s.resting ? "휴식 중" : "공부 중");
type Action = { target: AdminSeat; release: boolean };

function SeatDialog({
  action,
  stale,
  close,
  refresh,
  feedback,
}: {
  action: Action;
  stale: boolean;
  close: () => void;
  refresh: () => void;
  feedback: (message: string) => void;
}) {
  const { target, release } = action;
  const { seat, visit, endsAt, startedAt } = target;
  const [minutes, choose] = useState<number>(EXTENSION_MINUTES[0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const title = release ? "좌석 해제" : "시간 연장";
  async function confirm() {
    setBusy(true);
    setError("");
    try {
      await api("seats", release ? "DELETE" : "PATCH", {
        seat,
        visit,
        expectedEndsAt: endsAt,
        minutes: release ? undefined : minutes,
      });
      close();
      feedback(`${pad(seat)}번 좌석을 ${release ? "해제" : duration(minutes) + " 연장"}했습니다.`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      refresh();
    }
  }
  return (
    <Modal
      label={title}
      kind="admin-dialog"
      close={() => {
        if (!busy) close();
      }}
    >
      <h2>
        {pad(seat)}번 좌석 {release ? "해제" : "시간 연장"}
      </h2>
      <div className="manage-form">
        <div className="admin-question">
          <b>
            {nameOf(target)} · #{target.userId}
          </b>
          <p>
            {timeText(startedAt)} 입실 · {timeText(endsAt, startedAt)} 퇴실 예정
          </p>
        </div>
        {release ? (
          <p>
            지금 퇴실 처리하고 좌석을 비웁니다. 지금까지의 공부 기록과 스터디 티켓은 유지되며, 해제는 되돌릴
            수 없습니다.
          </p>
        ) : (
          <>
            <div className="seat-options" role="group" aria-label="추가 시간">
              {EXTENSION_MINUTES.map((m) => (
                <button
                  className="admin-button"
                  key={m}
                  aria-pressed={minutes === m}
                  disabled={busy || target.minutes + m > MAX_VISIT_MINUTES}
                  onClick={() => choose(m)}
                >
                  +{duration(m)}
                </button>
              ))}
            </div>
            <p aria-live="polite">
              연장 후 퇴실 <b>{timeText(endsAt + minutes * 60000, startedAt)}</b> · 입실 후 최대{" "}
              {duration(MAX_VISIT_MINUTES)}
            </p>
          </>
        )}
        {stale ? (
          <div role="alert">이용 정보가 변경됐어요. 목록에서 다시 선택해 주세요.</div>
        ) : (
          error && <div role="alert">{error}</div>
        )}
        <div className="dialog-actions">
          <button className="admin-button" disabled={busy} onClick={close}>
            취소
          </button>
          <button
            className={"admin-button " + (release ? "danger" : "solid")}
            disabled={busy || stale}
            onClick={confirm}
          >
            {busy ? "처리 중…" : release ? "좌석 해제" : duration(minutes) + " 연장하기"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function SeatManager({
  data,
  refresh,
  feedback,
}: {
  data: AdminSeats;
  refresh: () => void;
  feedback: (message: string) => void;
}) {
  const [query, search] = useState("");
  const [filter, select] = useState("이용 중");
  const [action, edit] = useState<Action>();
  const { now, occupied } = data;
  // The public feed only invalidates the private list. The admin page also polls on disconnect.
  useEffect(() => {
    const url = new URL("/api/ws?public=1", location.origin);
    url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
    let socket: WebSocket;
    let retry: number | undefined;
    let pending: number | undefined;
    function connect() {
      socket = new WebSocket(url);
      socket.onmessage = ({ data }) => {
        if (JSON.parse(data).type !== "room" || pending !== undefined) return;
        pending = window.setTimeout(() => {
          pending = undefined;
          refresh();
        }, 250);
      };
      socket.onclose = () => {
        retry = window.setTimeout(connect, 5000);
      };
    }
    connect();
    return () => {
      socket.onmessage = socket.onclose = null;
      socket.close();
      clearTimeout(retry);
      clearTimeout(pending);
    };
  }, [refresh]);

  const soon = (s: AdminSeat) => s.endsAt - now <= 10 * 60000;
  const groups = [
    { label: "이용 중", rows: occupied },
    { label: "공부 중", rows: occupied.filter((s) => !s.resting) },
    { label: "휴식 중", rows: occupied.filter((s) => s.resting) },
    { label: "종료 임박", rows: occupied.filter(soon) },
  ];
  const q = query.trim().toLowerCase();
  const rows = groups
    .find((g) => g.label === filter)!
    .rows.filter((s) =>
      /^\d{1,2}번$/.test(q)
        ? s.seat === Number(q.slice(0, -1))
        : (/^\d{1,2}$/.test(q) && s.seat === Number(q)) ||
          s.number === q ||
          s.nickname?.toLowerCase().includes(q) ||
          !q,
    );
  return (
    <>
      <section className="admin-card seat-board">
        <div className="card-top">
          <h2>좌석 현황</h2>
          <small>
            이용 가능 <b>{CAPACITY - occupied.length}</b> / {CAPACITY}석
          </small>
        </div>
        <div className="seat-legend">
          <small>이용 가능</small>
          <small>공부 중</small>
          <small>휴식 중</small>
        </div>
        <div className="admin-seats">
          {Array.from({ length: CAPACITY }, (_, i) => {
            const seat = i + 1;
            const s = occupied.find((item) => item.seat === seat);
            return (
              <button
                key={seat}
                disabled={!s}
                className={s ? (s.resting ? "rest" : "study") : ""}
                aria-label={pad(seat) + "번 " + (s ? modeOf(s) : "이용 가능")}
                aria-pressed={q === pad(seat) + "번"}
                onClick={() => {
                  select("이용 중");
                  search(q === pad(seat) + "번" ? "" : pad(seat) + "번");
                }}
              >
                {pad(seat)}
                {VIP_SEATS.includes(seat) && <sup>VIP</sup>}
              </button>
            );
          })}
        </div>
      </section>
      <section className="admin-card seat-list">
        <div className="admin-tools">
          <div className="seat-options">
            {groups.map(({ label, rows }) => (
              <button
                key={label}
                className="admin-button"
                aria-pressed={filter === label}
                onClick={() => {
                  select(label);
                  if (/^\d{1,2}번$/.test(q)) search("");
                }}
              >
                {label} {rows.length}
              </button>
            ))}
          </div>
          <label>
            <Search size={17} />
            <input
              type="search"
              className="manage-input"
              aria-label="좌석 검색"
              placeholder="좌석 번호, 닉네임, 사용자 번호"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
          </label>
        </div>
        <small>종료 임박은 퇴실까지 10분 이하인 좌석입니다.</small>
        <div className="admin-grid">
          <table>
            <thead>
              <tr>
                {["좌석", "이용자", "상태", "입실 → 퇴실 예정", "남은 시간", "관리"].map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => (
                <tr key={s.visit}>
                  <td data-label="좌석">
                    <b>{pad(s.seat)}번</b>
                  </td>
                  <td>
                    <div>
                      <b>{nameOf(s)}</b> <small>#{s.userId}</small>
                      {s.status && <small className="seat-message">{s.status}</small>}
                    </div>
                  </td>
                  <td data-label="상태">
                    <span className={"admin-status " + (s.resting ? "pending" : "done")}>{modeOf(s)}</span>
                  </td>
                  <td data-label="이용 시간">
                    {timeText(s.startedAt)} → {timeText(s.endsAt, s.startedAt)}
                  </td>
                  <td data-label="남은 시간">
                    <b className={soon(s) ? "ending" : ""}>{duration(Math.ceil((s.endsAt - now) / 60000))}</b>
                  </td>
                  <td>
                    <div className="row-actions">
                      <button
                        disabled={s.minutes + EXTENSION_MINUTES[0] > MAX_VISIT_MINUTES}
                        onClick={() => edit({ target: s, release: false })}
                      >
                        <ClockPlus size={15} />
                        시간 연장
                      </button>
                      <button className="remove" onClick={() => edit({ target: s, release: true })}>
                        <LogOut size={15} />
                        좌석 해제
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length && (
            <div className="admin-empty">
              {occupied.length ? "조건에 맞는 좌석이 없습니다." : "현재 이용 중인 좌석이 없습니다."}
            </div>
          )}
        </div>
      </section>
      {action && (
        <SeatDialog
          action={action}
          close={() => edit(undefined)}
          refresh={refresh}
          feedback={(message) => {
            if (action.release && q === pad(action.target.seat) + "번") search("");
            feedback(message);
          }}
          stale={!occupied.some((s) => s.visit === action.target.visit && s.endsAt === action.target.endsAt)}
        />
      )}
    </>
  );
}
