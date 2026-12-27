import { useEffect, useMemo, useRef, useState } from "react";
import type { AppState, Cell } from "./types";
import { CompletionCelebration } from "./components/CompletionCelebration";
import { defaultState } from "./lib/defaultState";
import { loadState, saveState } from "./lib/storage";
import {
  breakthrough,
  cellPushPath,
  decayCells,
  moveCellsAlongPath,
  randomProgressCells,
  reshuffleCells,
} from "./lib/grid";
import {
  closeWindow,
  minimizeWindow,
  setAlwaysOnTop,
  setClickThrough,
  setWindowSize,
  startDragging,
  watchSelectiveClickThrough,
} from "./lib/window";

const dateKey = (date = new Date()) => date.toISOString().slice(0, 10);
const compactGridSize = 18;
const islandWindowWidth = 250;
const settingsWindowWidth = 560;
const islandWindowHeight = 350;
const settingsWindowHeight = 520;

export default function App() {
  const [state, setState] = useState<AppState>(defaultState);
  const [ready, setReady] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [selected, setSelected] = useState<Cell | null>(null);
  const [detailNote, setDetailNote] = useState("");
  const [entryNote, setEntryNote] = useState("");
  const [celebrationBurst, setCelebrationBurst] = useState(0);
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [dragTargetIndex, setDragTargetIndex] = useState<number | null>(null);
  const [dragPoint, setDragPoint] = useState<{ x: number; y: number } | null>(
    null,
  );
  const [dragAppearance, setDragAppearance] = useState("");
  const dragIndexRef = useRef<number | null>(null);
  const dragTargetIndexRef = useRef<number | null>(null);
  const cellPointerRef = useRef({ x: 0, y: 0 });
  const longPressTimerRef = useRef<number | null>(null);
  const toolbarPointerRef = useRef<{
    pointerId: number;
    x: number;
    y: number;
    onButton: boolean;
    dragging: boolean;
    buttonBounds: DOMRect;
  } | null>(null);
  const suppressToolbarClickRef = useRef(false);
  const suppressCellClickRef = useRef(false);
  const previousCellCountRef = useRef<number | null>(null);

  useEffect(() => {
    loadState().then((loaded) => {
      const size = Math.min(compactGridSize, loaded.size);
      setState({
        ...loaded,
        size,
        cells: loaded.cells.filter((cell) => cell.index < size * size),
      });
      setReady(true);
    });
  }, []);

  useEffect(() => {
    if (ready) void saveState(state);
  }, [ready, state]);

  useEffect(() => {
    if (ready) void setAlwaysOnTop(state.window.alwaysOnTop);
  }, [ready, state.window.alwaysOnTop]);

  useEffect(() => {
    if (!ready || !state.window.clickThrough) {
      void setClickThrough(false);
      return;
    }

    return watchSelectiveClickThrough();
  }, [ready, state.window.clickThrough]);

  const total = state.size * state.size;
  const litCellCount = state.cells.filter((cell) => !cell.pending).length;
  const path = useMemo(
    () => new Set(breakthrough(state.size, state.cells)),
    [state.size, state.cells],
  );

  useEffect(() => {
    if (!ready) return;

    const previousCount = previousCellCountRef.current;
    if (previousCount !== null && previousCount < total && litCellCount >= total) {
      setCelebrationBurst((burst) => burst + 1);
    }

    previousCellCountRef.current = litCellCount;
  }, [litCellCount, ready, total]);

  const addProgress = () => {
    if (state.cells.length >= total) return;

    const at = new Date().toISOString();
    const cells = randomProgressCells(
      state.size,
      state.cells,
      Math.min(state.settings.cellsPerEntry, total - state.cells.length),
      (index) => ({
        index,
        litAt: at,
        note: entryNote.trim(),
        pending: state.settings.delayedLighting,
      }),
    );
    const today = dateKey();
    const day = state.days[today] ?? { count: 0, amount: 0, entries: [] };

    const nextCells = state.settings.decay
      ? decayCells(
          [...state.cells, ...cells],
          new Date(at),
          state.settings.decayThreshold,
        )
      : [...state.cells, ...cells];

    setState({
      ...state,
      cells: nextCells,
      days: {
        ...state.days,
        [today]: {
          count: day.count + 1,
          amount: day.amount + 1,
          entries: [...day.entries, { at, note: entryNote.trim(), amount: 1 }],
        },
      },
    });
    setEntryNote("");
  };

  const patchSettings = (patch: Partial<AppState["settings"]>) => {
    setState({ ...state, settings: { ...state.settings, ...patch } });
  };

  const patchWindow = async (patch: Partial<AppState["window"]>) => {
    setState({ ...state, window: { ...state.window, ...patch } });

    if (typeof patch.alwaysOnTop === "boolean") {
      await setAlwaysOnTop(patch.alwaysOnTop);
    }
    if (typeof patch.clickThrough === "boolean") {
      await setClickThrough(patch.clickThrough);
    }
  };

  const openSettings = () => {
    setSettingsOpen(true);
    void setWindowSize(settingsWindowWidth, settingsWindowHeight);
  };

  const closeSettings = () => {
    setSettingsOpen(false);
    void setWindowSize(islandWindowWidth, islandWindowHeight);
  };

  const toggleSettings = () => {
    if (settingsOpen) {
      closeSettings();
      return;
    }

    openSettings();
  };

  const clearLongPressTimer = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const finishCellDrag = () => {
    clearLongPressTimer();

    const sourceIndex = dragIndexRef.current;
    const targetIndex = dragTargetIndexRef.current;
    if (
      sourceIndex !== null &&
      targetIndex !== null &&
      sourceIndex !== targetIndex
    ) {
      setState((current) => ({
        ...current,
        cells: moveCellsAlongPath(
          current.cells,
          cellPushPath(current.size, sourceIndex, targetIndex),
        ),
      }));
    }

    dragIndexRef.current = null;
    dragTargetIndexRef.current = null;
    setDraggedIndex(null);
    setDragTargetIndex(null);
    setDragPoint(null);
    setDragAppearance("");
  };

  const beginCellPress = (
    event: React.PointerEvent<HTMLButtonElement>,
    index: number,
    cell: Cell | undefined,
  ) => {
    if (event.button !== 0 || !cell) return;

    clearLongPressTimer();
    event.currentTarget.setPointerCapture(event.pointerId);
    cellPointerRef.current = { x: event.clientX, y: event.clientY };
    longPressTimerRef.current = window.setTimeout(() => {
      suppressCellClickRef.current = true;
      dragIndexRef.current = index;
      dragTargetIndexRef.current = index;
      setDraggedIndex(index);
      setDragTargetIndex(index);
      setDragPoint(cellPointerRef.current);
      setDragAppearance(
        `${cell.pending ? "pending" : "on"} ${path.has(index) ? "path" : ""}`,
      );
    }, 180);
  };

  const moveDraggedCell = (event: React.PointerEvent<HTMLButtonElement>) => {
    cellPointerRef.current = { x: event.clientX, y: event.clientY };
    if (dragIndexRef.current === null) return;

    setDragPoint(cellPointerRef.current);

    const target = document
      .elementFromPoint(event.clientX, event.clientY)
      ?.closest<HTMLElement>("[data-cell-index]");
    const targetIndex = Number(target?.dataset.cellIndex);

    if (!Number.isInteger(targetIndex)) return;

    dragTargetIndexRef.current = targetIndex;
    setDragTargetIndex(targetIndex);
  };

  const getCellShiftStyle = (index: number) => {
    if (draggedIndex === null || dragTargetIndex === null) return undefined;

    const path = cellPushPath(state.size, draggedIndex, dragTargetIndex);
    const pathPosition = path.indexOf(index);
    if (pathPosition < 1) return undefined;

    const destinationIndex = path[pathPosition - 1];

    const cellPitch = 9;
    const sourceRow = Math.floor(index / state.size);
    const sourceColumn = index % state.size;
    const destinationRow = Math.floor(destinationIndex / state.size);
    const destinationColumn = destinationIndex % state.size;
    const shiftColumns = destinationColumn - sourceColumn;
    const shiftRows = destinationRow - sourceRow;
    const cellCenterX = sourceColumn * cellPitch + 4;
    const cellCenterY = sourceRow * cellPitch + 4;
    const destinationCenterX = destinationColumn * cellPitch + 4;
    const destinationCenterY = destinationRow * cellPitch + 4;
    const grid = document.querySelector<HTMLElement>(".contribution-grid");
    const bounds = grid?.getBoundingClientRect();
    const pointerX = dragPoint && bounds ? dragPoint.x - bounds.left : cellCenterX;
    const pointerY = dragPoint && bounds ? dragPoint.y - bounds.top : cellCenterY;
    const isCurrentCollision = pathPosition === path.length - 1;
    const travelX = cellCenterX - destinationCenterX;
    const travelY = cellCenterY - destinationCenterY;
    const travelLengthSquared = travelX * travelX + travelY * travelY;
    const pointerTravelX = pointerX - destinationCenterX;
    const pointerTravelY = pointerY - destinationCenterY;
    const rawProgress =
      travelLengthSquared === 0
        ? 1
        : (pointerTravelX * travelX + pointerTravelY * travelY) /
          travelLengthSquared;
    const collisionProgress = isCurrentCollision
      ? Math.max(0, Math.min(1, rawProgress))
      : 1;
    const pressure = isCurrentCollision
      ? Math.sin(collisionProgress * Math.PI)
      : 0;
    const squeezeX = 1 - pressure * 0.42;
    const squeezeY = 1 + pressure * 0.3;
    const collisionAngle = Math.atan2(
      cellCenterY - pointerY,
      cellCenterX - pointerX,
    );

    return {
      "--shift-x": `${shiftColumns * cellPitch * collisionProgress}px`,
      "--shift-y": `${shiftRows * cellPitch * collisionProgress}px`,
      "--squeeze-x": squeezeX.toFixed(3),
      "--squeeze-y": squeezeY.toFixed(3),
      "--soft-radius": `${3 + pressure * 3}px`,
      "--collision-angle": `${collisionAngle}rad`,
    } as React.CSSProperties;
  };

  const resetProgress = () => {
    const confirmed = window.confirm("清空全部记录并重新开始？此操作无法撤销。");
    if (!confirmed) return;

    setSelected(null);
    setEntryNote("");
    setState((current) => ({
      ...current,
      cells: [],
      days: {},
      streak: 0,
    }));
  };

  const beginToolbarDrag = (event: React.PointerEvent<HTMLElement>) => {
    if (event.button !== 0) return;

    const target = event.target as HTMLElement;
    const button = target.closest<HTMLButtonElement>("button");
    if (!button) {
      void startDragging();
      return;
    }

    button.setPointerCapture(event.pointerId);
    toolbarPointerRef.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      onButton: true,
      dragging: false,
      buttonBounds: button.getBoundingClientRect(),
    };
  };

  const moveToolbarDrag = (event: React.PointerEvent<HTMLElement>) => {
    const pointer = toolbarPointerRef.current;
    if (!pointer || pointer.pointerId !== event.pointerId || pointer.dragging) {
      return;
    }

    const { buttonBounds } = pointer;
    const outsideButton =
      event.clientX < buttonBounds.left ||
      event.clientX > buttonBounds.right ||
      event.clientY < buttonBounds.top ||
      event.clientY > buttonBounds.bottom;
    if (!outsideButton) return;

    pointer.dragging = true;
    suppressToolbarClickRef.current = pointer.onButton;
    void startDragging();
  };

  const finishToolbarDrag = () => {
    toolbarPointerRef.current = null;
  };

  const handleToolbarClick = (event: React.MouseEvent<HTMLElement>) => {
    if (!suppressToolbarClickRef.current) return;

    suppressToolbarClickRef.current = false;
    event.preventDefault();
    event.stopPropagation();
  };

  if (!ready) return <main className="loading" aria-label="正在加载" />;

  return (
    <div className={`shell ${settingsOpen ? "settings-open" : ""}`}>
      <div className="desktop-layout">
        <div className="island-content">
          <header
            className="island-toolbar"
            data-tauri-drag-region
            onPointerDown={beginToolbarDrag}
            onPointerMove={moveToolbarDrag}
            onPointerUp={finishToolbarDrag}
            onPointerCancel={finishToolbarDrag}
            onClickCapture={handleToolbarClick}
          >
            <span className="toolbar-spacer" data-tauri-drag-region />
            <div className="window-actions">
              <button
                className="window-button window-button-add"
                onClick={addProgress}
                disabled={state.cells.length >= total}
                aria-label="记录一次投入"
                title="记录一次投入"
              >
                <span aria-hidden="true">+</span>
              </button>
              <button
                className="window-button"
                onClick={() => void minimizeWindow()}
                aria-label="最小化"
                title="最小化"
              >
                <span aria-hidden="true">−</span>
              </button>
              <button
                className="window-button"
                onClick={toggleSettings}
                aria-label="设置"
                title="设置"
                aria-expanded={settingsOpen}
              >
                <span aria-hidden="true">⚙</span>
              </button>
              <button
                className="window-button window-button-close"
                onClick={() => void closeWindow()}
                aria-label="关闭"
                title="关闭"
              >
                <span aria-hidden="true">×</span>
              </button>
            </div>
          </header>

          <main className="island-main">
            <CompletionCelebration burst={celebrationBurst} />
            {dragPoint && (
              <span
                className={`cell-drag-ghost ${dragAppearance}`}
                style={{ left: dragPoint.x, top: dragPoint.y }}
                aria-hidden="true"
              />
            )}
            <div
              className={`contribution-grid ${draggedIndex !== null ? "is-dragging-cell" : ""}`}
              style={{ "--n": state.size } as React.CSSProperties}
              aria-label="贡献格子"
            >
              {Array.from({ length: total }, (_, index) => {
                const cell = state.cells.find((item) => item.index === index);
                const shiftStyle = getCellShiftStyle(index);

                return (
                  <button
                    key={index}
                    data-cell-index={index}
                    className={`contribution-cell ${cell && !cell.pending ? "on" : ""} ${cell?.pending ? "pending" : ""} ${path.has(index) ? "path" : ""} ${draggedIndex === index ? "is-drag-slot" : ""} ${shiftStyle ? "is-shifting" : ""}`}
                    style={shiftStyle}
                    onPointerDown={(event) => beginCellPress(event, index, cell)}
                    onPointerMove={moveDraggedCell}
                    onPointerUp={finishCellDrag}
                    onPointerCancel={finishCellDrag}
                    onClick={() => {
                      if (suppressCellClickRef.current) {
                        suppressCellClickRef.current = false;
                        return;
                      }

                      if (
                        !cell ||
                        cell.pending ||
                        !state.settings.showCellDetails
                      ) {
                        return;
                      }

                      setSelected(cell);
                      setDetailNote(cell.note);
                    }}
                    aria-label={cell ? "查看贡献记录" : "未点亮格子"}
                  />
                );
              })}
            </div>
          </main>
        </div>

        {settingsOpen && (
          <aside
            className="settings-panel"
            aria-label="设置"
            data-click-through-hit
          >
            <header
              className="settings-toolbar"
              data-tauri-drag-region
              onPointerDown={(event) => {
                const target = event.target as HTMLElement;
                if (
                  event.button === 0 &&
                  !target.closest("button, input, select, textarea")
                ) {
                  void startDragging();
                }
              }}
            >
              <span className="settings-drag-handle" data-tauri-drag-region />
              <h2>设置</h2>
              <button
                className="window-button window-button-close"
                onClick={closeSettings}
                aria-label="关闭设置"
                title="关闭设置"
              >
                <span aria-hidden="true">×</span>
              </button>
            </header>

            <div className="settings-scroll">
              <label>
                目标名称
                <input
                  value={state.goal}
                  onChange={(event) =>
                    setState({ ...state, goal: event.target.value })
                  }
                />
              </label>

              <label>
                本次备注
                <input
                  value={entryNote}
                  maxLength={120}
                  onChange={(event) => setEntryNote(event.target.value)}
                  placeholder="可选"
                />
              </label>

              <button
                className="primary"
                onClick={addProgress}
                disabled={state.cells.length >= total}
              >
                记录一次投入
              </button>

              <label>
                网格尺寸
                <input
                  type="number"
                  min="1"
                  max={compactGridSize}
                  value={state.size}
                  onChange={(event) =>
                    setState({
                      ...state,
                      size: Math.max(
                        1,
                        Math.min(compactGridSize, Number(event.target.value) || 1),
                      ),
                      cells: [],
                    })
                  }
                />
              </label>

              <label>
                每次点亮格数
                <input
                  type="number"
                  min="1"
                  max="100"
                  value={state.settings.cellsPerEntry}
                  onChange={(event) =>
                    patchSettings({
                      cellsPerEntry: Math.max(
                        1,
                        Math.min(100, Number(event.target.value) || 1),
                      ),
                    })
                  }
                />
              </label>

              <label>
                贡献颜色
                <input
                  type="color"
                  value={state.settings.color}
                  onChange={(event) => patchSettings({ color: event.target.value })}
                />
              </label>

              <label>
                记录单位
                <select
                  value={state.settings.unit}
                  onChange={(event) =>
                    patchSettings({
                      unit: event.target.value as "minutes" | "times",
                    })
                  }
                >
                  <option value="times">次数</option>
                  <option value="minutes">分钟</option>
                </select>
              </label>

              <label className="settings-check">
                <input
                  type="checkbox"
                  checked={state.settings.showCellDetails}
                  onChange={(event) =>
                    patchSettings({ showCellDetails: event.target.checked })
                  }
                />
                显示格子备注
              </label>

              <label className="settings-check">
                <input
                  type="checkbox"
                  checked={state.settings.showNoteSummary}
                  onChange={(event) =>
                    patchSettings({ showNoteSummary: event.target.checked })
                  }
                />
                显示备注摘要
              </label>

              <label className="settings-check">
                <input
                  type="checkbox"
                  checked={state.settings.delayedLighting}
                  onChange={(event) =>
                    patchSettings({ delayedLighting: event.target.checked })
                  }
                />
                延迟到次日点亮
              </label>

              <label className="settings-check">
                <input
                  type="checkbox"
                  checked={state.settings.decay}
                  onChange={(event) =>
                    patchSettings({ decay: event.target.checked })
                  }
                />
                启用随机衰减
              </label>

              <label>
                衰减周期
                <input
                  type="number"
                  min="1"
                  max="365"
                  value={state.settings.decayThreshold}
                  onChange={(event) =>
                    patchSettings({
                      decayThreshold: Math.max(
                        1,
                        Math.min(365, Number(event.target.value) || 1),
                      ),
                    })
                  }
                />
              </label>

              <label className="settings-check">
                <input
                  type="checkbox"
                  checked={state.window.alwaysOnTop}
                  onChange={(event) =>
                    void patchWindow({ alwaysOnTop: event.target.checked })
                  }
                />
                始终置顶
              </label>

              <label className="settings-check">
                <input
                  type="checkbox"
                  checked={state.window.clickThrough}
                  onChange={(event) =>
                    void patchWindow({ clickThrough: event.target.checked })
                  }
                />
                透明区域穿透
              </label>

              <button
                className="secondary"
                onClick={() =>
                  setState({
                    ...state,
                    cells: reshuffleCells(state.size, state.cells),
                  })
                }
              >
                重新洗牌
              </button>

              <button className="danger" onClick={resetProgress}>
                清空并重新开始
              </button>
            </div>
          </aside>
        )}
      </div>

      {selected && (
        <div className="overlay" onClick={() => setSelected(null)}>
          <article
            className="detail"
            onClick={(event) => event.stopPropagation()}
          >
            <button
              className="close"
              onClick={() => setSelected(null)}
              aria-label="关闭记录"
            >
              ×
            </button>
            <textarea
              value={detailNote}
              onChange={(event) => setDetailNote(event.target.value)}
              placeholder="为这次贡献留下备注"
              aria-label="贡献备注"
            />
            <button
              className="primary"
              onClick={() => {
                setState({
                  ...state,
                  cells: state.cells.map((cell) =>
                    cell.index === selected.index
                      ? { ...cell, note: detailNote.trim() }
                      : cell,
                  ),
                });
                setSelected(null);
              }}
            >
              保存备注
            </button>
          </article>
        </div>
      )}

    </div>
  );
}
