"use client";

import {
  Children, createContext, useContext, useId, useOptimistic, useState, useTransition, type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import {
  closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors,
  type CollisionDetection, type KeyboardCoordinateGetter, type UniqueIdentifier,
} from "@dnd-kit/core";
import { arrayMove, SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { moveDestination } from "@/lib/move";

type Id = UniqueIdentifier;
type RowProps = { id: Id; children: ReactNode; className: string };
type Controls = {
  labels: Map<Id, string>;
  pending: boolean;
  select: (id: Id) => void;
};
const Ranking = createContext<Controls | null>(null);

// The same rows can be shown on read-only lists, without registering sensors.
export function SortableRow(props: RowProps) {
  const ranking = useContext(Ranking);
  if (!ranking?.labels.has(props.id)) return <li className={props.className}>{props.children}</li>;
  return <MovableRow {...props} ranking={ranking} />;
}

function MovableRow({ id, children, className, ranking }: RowProps & { ranking: Controls }) {
  const { setNodeRef, transform, transition, isDragging, attributes, listeners, setActivatorNodeRef } = useSortable({ id });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`${className} ${isDragging ? "relative z-10 bg-(--surface-2) shadow-xl ring-2 ring-(--accent-soft)" : ""}`}
    >
      <button
        type="button"
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        aria-disabled={ranking.pending}
        onClick={() => { if (!ranking.pending) ranking.select(id); }}
        aria-label={`Move ${ranking.labels.get(id)}`}
        aria-haspopup="dialog"
        title="Drag to reorder or click to choose a position"
        className="-mx-1.5 grid h-11 w-8 shrink-0 cursor-grab touch-none place-items-center rounded-lg text-neutral-400 select-none hover:bg-white/5 hover:text-foreground focus-visible:outline-(--accent-soft) active:cursor-grabbing aria-disabled:cursor-wait sm:mx-0"
      >
        <svg aria-hidden="true" width="16" height="20" viewBox="0 0 16 20" fill="currentColor">
          <circle cx="5" cy="4" r="1.6" /><circle cx="11" cy="4" r="1.6" />
          <circle cx="5" cy="10" r="1.6" /><circle cx="11" cy="10" r="1.6" />
          <circle cx="5" cy="16" r="1.6" /><circle cx="11" cy="16" r="1.6" />
        </svg>
      </button>
      {children}
    </li>
  );
}

export function SortableRanking<T extends Id>({ ids, labels, ties, children, className, onMove, total = ids.length }: {
  ids: T[];
  labels: string[];
  ties: number[];
  // Untied playlists can also move to positions beyond the rendered page.
  total?: number;
  children: ReactNode;
  className: string;
  onMove: (id: T, toIndex: number) => Promise<{ error?: string }>;
}) {
  const id = useId();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [order, setOrder] = useOptimistic(ids);
  const [error, setError] = useState("");
  const [selected, select] = useState<Id | null>(null);
  const index = new Map<Id, number>(ids.map((key, i) => [key, i]));
  const names = new Map<Id, string>(ids.map((key, i) => [key, labels[i]]));
  const from = selected === null ? undefined : index.get(selected);

  // Use the same destination for the gap preview, keyboard, and saved move.
  const collision: CollisionDetection = (args) => {
    const [nearest] = closestCenter(args);
    if (!nearest) return [];
    const start = index.get(args.active.id)!;
    const end = moveDestination(ties, start, index.get(nearest.id)!);
    return [{ id: ids[end] }];
  };
  const coordinates: KeyboardCoordinateGetter = (event, { active, context }) => {
    const { collisionRect, droppableRects, over } = context;
    if (!collisionRect || !over || !["ArrowUp", "ArrowDown"].includes(event.code)) return;
    event.preventDefault();
    const start = index.get(active)!;
    const current = index.get(over.id)!;
    const step = event.code === "ArrowUp" ? -1 : 1;
    let next = current + step;
    // Stepping back over a tied group should cross it in one keystroke.
    if (current !== start) {
      while (next !== start && ties[next] === ties[current]) next += step;
    }
    if (next < 0 || next >= ids.length) return;
    const end = ties[next] === ties[start] && current !== start ? start : moveDestination(ties, start, next);
    const rect = droppableRects.get(ids[end]);
    if (rect) return { x: rect.left, y: rect.top + (rect.height - collisionRect.height) / 2 };
  };
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: coordinates,
      keyboardCodes: { start: ["Space"], cancel: ["Escape", "Tab"], end: ["Space", "Enter"] },
    }),
  );

  function move(startIndex: number, end: number) {
    select(null);
    if (pending || startIndex === end) return;
    setError("");
    start(async () => {
      if (end < ids.length) setOrder(arrayMove(ids, startIndex, end));
      try {
        const result = await onMove(ids[startIndex], end);
        if (!result.error) return;
        setError(result.error);
      } catch {
        setError("Couldn’t save the new order. Check your connection and try again.");
      }
      router.refresh();
    });
  }

  if (ids.length < 2) return <ol className={className}>{children}</ol>;
  const rows = Children.toArray(children);
  return (
    <div>
      <p role="status" className="mb-2 text-xs text-neutral-400">
        {pending ? "Saving order…" : "Drag to reorder or tap a handle to choose a position."}
      </p>
      {error && <p role="alert" className="sticky top-1/3 z-10 mb-2 rounded-lg bg-(--surface-2) p-3 text-sm text-(--accent-soft)">{error}</p>}
      <DndContext
        id={id}
        sensors={sensors}
        modifiers={[({ transform }) => ({ ...transform, x: 0 })]}
        collisionDetection={collision}
        accessibility={{
          screenReaderInstructions: {
            draggable: "Press Enter to choose a position, or Space to pick up. Move with up or down, then Space to drop or Escape to cancel.",
          },
          announcements: {
            onDragStart: ({ active }) => `Picked up ${names.get(active.id)} at position ${index.get(active.id)! + 1}.`,
            onDragOver: ({ over }) => over ? `Position ${index.get(over.id)! + 1} of ${ids.length}.` : undefined,
            onDragEnd: ({ over }) => over ? `Dropped at position ${index.get(over.id)! + 1}.` : "Move canceled.",
            onDragCancel: () => "Move canceled.",
          },
        }}
        onDragStart={() => setError("")}
        onDragEnd={({ active, over }) => {
          if (over) move(index.get(active.id)!, index.get(over.id)!);
        }}
      >
        <Ranking.Provider value={{ labels: names, pending, select }}>
          <SortableContext items={order} strategy={verticalListSortingStrategy} disabled={pending}>
            <ol className={className} aria-busy={pending}>
              {order.map(key => rows[index.get(key)!])}
            </ol>
          </SortableContext>
        </Ranking.Provider>
      </DndContext>
      {from !== undefined && (
        <dialog
          ref={openDialog}
          data-song-dialog
          aria-labelledby={id + "-position"}
          onClose={() => select(null)}
          className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-(--border) bg-(--surface) p-5 text-foreground backdrop:bg-black/75"
        >
          <form onSubmit={event => {
            event.preventDefault();
            const position = Number(new FormData(event.currentTarget).get("position"));
            move(from, moveDestination(ties, from, position - 1));
          }}>
            <h2 id={id + "-position"} className="font-semibold wrap-anywhere">Move {labels[from]}</h2>
            <label className="mt-4 block text-sm text-neutral-300">
              Position (1–{total})
              <input name="position" type="number" inputMode="numeric" required min={1} max={total}
                defaultValue={from + 1} onFocus={event => event.target.select()}
                className="mt-1 h-11 w-full rounded-lg border border-(--border) bg-background px-3 text-base text-foreground" />
            </label>
            {ties.some((rank, i) => rank === ties[i - 1]) && (
              <p className="mt-2 text-xs text-neutral-400">Moving an item breaks its tie. Other tied items stay together.</p>
            )}
            <div className="mt-5 flex justify-end gap-2 text-sm font-semibold">
              <button type="button" onClick={() => select(null)} className="min-h-11 px-4">Cancel</button>
              <button type="submit" className="min-h-11 rounded-lg bg-(--accent) px-5 text-white">Move</button>
            </div>
          </form>
        </dialog>
      )}
    </div>
  );
}

function openDialog(element: HTMLDialogElement | null) {
  if (element && !element.open) element.showModal();
}
