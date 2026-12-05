import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { t as tr } from "../../lib/i18n";
import {
  resolveNote,
  type FinancialNote,
  type NoteTarget,
} from "../../lib/financial/notes";
import { useCommand } from "../../hooks/useRows";
import { ErrorMessage } from "./State";
export const NotesContext = createContext<{
  notes: FinancialNote[];
  month: string;
  ready: boolean;
  userId?: string;
  edit?: (target: NoteTarget) => void;
}>({ notes: [], month: "0001-01", ready: false });
export function useNotes() {
  const context = useContext(NotesContext);
  return {
    ...context,
    get: (target?: NoteTarget) =>
      target
        ? resolveNote(context.notes, target, target.month ?? context.month)
        : "",
  };
}
export function NotesField({
  target,
  disabled = false,
  initialValue,
}: {
  target?: NoteTarget;
  disabled?: boolean;
  initialValue?: string;
}) {
  const { get, ready } = useNotes();
  return (
    <label>
      {tr("notesOptional")}
      <textarea
        name="notes"
        aria-label={tr("notesOptional")}
        dir="auto"
        rows={3}
        maxLength={4000}
        defaultValue={initialValue ?? get(target)}
        disabled={disabled || !ready}
      />
      {!ready && <small>{tr("notesMigration")}</small>}
    </label>
  );
}
export function ItemNotes({
  entity,
  id,
  month,
  editable = true,
  allowEmpty = false,
}: NoteTarget & { editable?: boolean; allowEmpty?: boolean }) {
  const { get, ready, edit } = useNotes();
  const note = get({ entity, id, month });
  const [expanded, setExpanded] = useState(false);
  const [long, setLong] = useState(false);
  const paragraph = useRef<HTMLParagraphElement>(null);
  const noteId = useId();
  useEffect(() => {
    const el = paragraph.current;
    if (!el) {
      setLong(false);
      return;
    }
    const measure = () =>
      setLong(
        el.scrollHeight > parseFloat(getComputedStyle(el).lineHeight) * 2 + 2,
      );
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [note]);
  useEffect(() => setExpanded(false), [note]);
  if (!id || (!note && (!allowEmpty || !ready || !edit || !editable))) return null;
  return (
    <div className="item-notes">
      {note && (
        <p
          id={noteId}
          ref={paragraph}
          dir="auto"
          className={expanded ? "note-text expanded" : "note-text"}
        >
          {note}
        </p>
      )}
      {note && long && (
        <button
          type="button"
          className="note-action quiet"
          aria-expanded={expanded}
          aria-controls={noteId}
          onClick={() => setExpanded((v) => !v)}
        >
          {tr(expanded ? "notesCollapse" : "notesExpand")}
        </button>
      )}
      {ready && edit && editable && (
        <button
          type="button"
          className="note-action quiet"
          onClick={() => edit({ entity, id, month })}
        >
          {tr(note ? "notesEdit" : "notesAdd")}
        </button>
      )}
    </div>
  );
}
export function NotesEditor({
  target,
  onDone,
  onClose,
}: {
  target: NoteTarget;
  onDone: () => Promise<void>;
  onClose: () => void;
}) {
  const { month: currentMonth } = useNotes();
  const month = target.month ?? currentMonth;
  const dialog = useRef<HTMLDialogElement>(null);
  const command = useCommand("salary_command", async () => {
    await onDone();
    onClose();
  });
  useEffect(() => {
    dialog.current?.showModal();
    return () => dialog.current?.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="smart-dialog"
      aria-label={tr("notesEdit")}
      onCancel={(e) => {
        e.preventDefault();
        if (!command.busy) onClose();
      }}
    >
      <div className="section-head">
        <h2>{tr("notesEdit")}</h2>
        <button type="button" disabled={command.busy} onClick={onClose}>
          {tr("notesClose")}
        </button>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          void command.run("notes_set", {
            entity: target.entity,
            target_id: target.id,
            notes: String(f.get("notes") ?? ""),
            month: month + "-01",
            scope: String(f.get("scope") ?? "forward"),
          });
        }}
      >
        <fieldset disabled={command.busy}>
          <NotesField target={target} />
          {target.entity === "salary_rule" && (
            <label>
              {tr("notesScope")}
              <select name="scope" aria-label={tr("notesScope")}>
                <option value="month">{tr("notesMonth")}</option>
                <option value="forward">{tr("notesForward")}</option>
              </select>
            </label>
          )}
          {command.error && <ErrorMessage>{command.error}</ErrorMessage>}
          <button
            className="primary"
            disabled={command.busy || !navigator.onLine}
          >
            {tr("notesSave")}
          </button>
        </fieldset>
      </form>
    </dialog>
  );
}
