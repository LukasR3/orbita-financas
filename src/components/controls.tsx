"use client";
import {
  useEffect,
  useLayoutEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { monthEnd, monthShift, todayISO, type Category } from "@/lib/finance";

function useDismiss(
  open: boolean,
  close: () => void,
  ref: React.RefObject<HTMLDivElement | null>,
) {
  useEffect(() => {
    if (!open) return;
    const handler = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) close();
    };
    document.addEventListener("pointerdown", handler);
    return () => document.removeEventListener("pointerdown", handler);
  }, [open, close, ref]);
}
function useFloating(
  open: boolean,
  ref: React.RefObject<HTMLDivElement | null>,
) {
  useLayoutEffect(() => {
    if (!open) return;
    const anchor = ref.current,
      popup = anchor?.querySelector<HTMLElement>(
        ".select-options,.calendar-popover",
      );
    if (!anchor || !popup) return;
    const bounds = anchor.getBoundingClientRect(),
      dialog = (
        anchor.closest("dialog") ??
        (innerWidth > 850 ? anchor.closest(".csv-table-wrap") : null)
      )?.getBoundingClientRect();
    const top = dialog ? Math.max(12, dialog.top + 16) : 12,
      bottom = dialog
        ? Math.min(innerHeight - 12, dialog.bottom - 16)
        : innerHeight - 12;
    const below = bottom - bounds.bottom - 8,
      above = bounds.top - top - 8;
    const desired = popup.classList.contains("select-options")
      ? Math.min(235, popup.scrollHeight)
      : popup.scrollHeight;
    const up = below < desired && above > below;
    popup.style.top = up ? "auto" : "calc(100% + 7px)";
    popup.style.bottom = up ? "calc(100% + 7px)" : "auto";
    popup.style.maxHeight =
      Math.min(desired, Math.max(100, up ? above : below)) + "px";
    if (bounds.left + popup.offsetWidth > innerWidth - 12) {
      popup.style.left = "auto";
      popup.style.right = "0";
    }
    const selected = popup.querySelector<HTMLButtonElement>(
      '[aria-selected="true"]',
    );
    if (selected) {
      selected.focus({ preventScroll: true });
      popup.scrollTop = selected.offsetTop - popup.clientHeight / 2;
    }
  }, [open, ref]);
}
export function Badge({ name, color }: { name: string; color: string }) {
  return (
    <span
      className="category-badge"
      style={{ "--badge-color": color } as CSSProperties}
    >
      <i />
      {name}
    </span>
  );
}
type Option = { value: string; label: string; color?: string };
export function Select({
  label,
  name,
  options,
  value,
  defaultValue,
  onChange,
}: {
  label: string;
  name?: string;
  options: Option[];
  value?: string;
  defaultValue?: string;
  onChange?: (v: string) => void;
}) {
  const [internal, setInternal] = useState(
      defaultValue ?? options[0]?.value ?? "",
    ),
    [open, setOpen] = useState(false);
  const current = value ?? internal,
    selected = options.find((o) => o.value === current),
    ref = useRef<HTMLDivElement>(null),
    trigger = useRef<HTMLButtonElement>(null),
    id = useId();
  useDismiss(open, () => setOpen(false), ref);
  useFloating(open, ref);
  function choose(v: string) {
    setInternal(v);
    onChange?.(v);
    setOpen(false);
    trigger.current?.focus();
  }
  function focusOption(index: number) {
    const items =
      ref.current?.querySelectorAll<HTMLButtonElement>('[role="option"]');
    if (items?.length) items[(index + items.length) % items.length].focus();
  }
  return (
    <div
      className="custom-select"
      ref={ref}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.preventDefault();
          e.stopPropagation();
          setOpen(false);
          trigger.current?.focus();
        }
      }}
    >
      {name && <input type="hidden" name={name} value={current} />}
      <button
        ref={trigger}
        type="button"
        role="combobox"
        aria-label={label}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={open ? id : undefined}
        className="select-trigger"
        onClick={() => setOpen(!open)}
        onKeyDown={(e) => {
          if (["ArrowDown", "ArrowUp"].includes(e.key)) {
            e.preventDefault();
            if (!open) setOpen(true);
            if (open)
              focusOption(
                Math.max(
                  0,
                  options.findIndex((o) => o.value === current),
                ),
              );
          }
        }}
      >
        {selected?.color ? (
          <Badge name={selected.label} color={selected.color} />
        ) : (
          <span>{selected?.label ?? "Selecionar"}</span>
        )}
        <svg
          viewBox="0 0 20 20"
          width="16"
          height="16"
          fill="none"
          stroke="currentColor"
          aria-hidden="true"
        >
          <path d="m5 8 5 5 5-5" />
        </svg>
      </button>
      {open && (
        <div
          id={id}
          role="listbox"
          aria-label={label}
          className="select-options"
        >
          {options.map((o, i) => (
            <button
              type="button"
              role="option"
              aria-selected={o.value === current}
              key={o.value}
              onClick={() => choose(o.value)}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault();
                  focusOption(i + (e.key === "ArrowDown" ? 1 : -1));
                }
                if (e.key === "Home" || e.key === "End") {
                  e.preventDefault();
                  focusOption(e.key === "Home" ? 0 : options.length - 1);
                }
              }}
            >
              {o.color ? <Badge name={o.label} color={o.color} /> : o.label}
              {o.value === current && <span aria-hidden="true">✓</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
const months = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];
export function Calendar({
  label,
  name,
  mode = "date",
  value,
  defaultValue,
  onChange,
}: {
  label: string;
  name?: string;
  mode?: "date" | "month";
  value?: string;
  defaultValue?: string;
  onChange?: (v: string) => void;
}) {
  const [internal, setInternal] = useState(defaultValue ?? todayISO()),
    [open, setOpen] = useState(false),
    [view, setView] = useState(
      (value ?? defaultValue ?? todayISO()).slice(0, 7),
    );
  const current = value ?? internal,
    ref = useRef<HTMLDivElement>(null),
    trigger = useRef<HTMLButtonElement>(null),
    id = useId(),
    year = Number(view.slice(0, 4)),
    month = Number(view.slice(5, 7));
  useDismiss(open, () => setOpen(false), ref);
  useFloating(open, ref);
  function choose(v: string) {
    setInternal(v);
    onChange?.(v);
    setOpen(false);
    trigger.current?.focus();
  }
  const title =
    mode === "month"
      ? months[Number(current.slice(5, 7)) - 1] + " de " + current.slice(0, 4)
      : current.split("-").reverse().join("/");
  return (
    <div
      className="custom-calendar"
      ref={ref}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.preventDefault();
          e.stopPropagation();
          setOpen(false);
          trigger.current?.focus();
        }
      }}
    >
      {name && <input type="hidden" name={name} value={current} />}
      <button
        type="button"
        ref={trigger}
        className="calendar-trigger"
        aria-label={label + ": " + title}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => {
          setView(current.slice(0, 7));
          setOpen(!open);
        }}
      >
        <span>{title}</span>
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          aria-hidden="true"
        >
          <path d="M5 5h14v16H5zM8 3v5M16 3v5M5 11h14" />
        </svg>
      </button>
      {open && (
        <div
          className="calendar-popover"
          id={id}
          role="group"
          aria-label={label}
        >
          <div className="calendar-heading">
            <button
              type="button"
              aria-label={mode === "month" ? "Ano anterior" : "Mês anterior"}
              disabled={mode === "month" ? year <= 2000 : view <= "2000-01"}
              onClick={() =>
                setView(monthShift(view, mode === "month" ? -12 : -1))
              }
            >
              ‹
            </button>
            <strong>
              {mode === "month" ? year : months[month - 1] + " " + year}
            </strong>
            <button
              type="button"
              aria-label={mode === "month" ? "Próximo ano" : "Próximo mês"}
              disabled={mode === "month" ? year >= 2099 : view >= "2099-12"}
              onClick={() =>
                setView(monthShift(view, mode === "month" ? 12 : 1))
              }
            >
              ›
            </button>
          </div>
          {mode === "month" ? (
            <div className="month-grid">
              {months.map((m, i) => {
                const v = year + "-" + String(i + 1).padStart(2, "0");
                return (
                  <button
                    type="button"
                    key={m}
                    aria-label={m + " de " + year}
                    aria-pressed={current === v}
                    onClick={() => choose(v)}
                  >
                    {m.slice(0, 3)}
                  </button>
                );
              })}
            </div>
          ) : (
            <>
              <div className="week-grid" aria-hidden="true">
                {["D", "S", "T", "Q", "Q", "S", "S"].map((d, i) => (
                  <span key={i}>{d}</span>
                ))}
              </div>
              <div className="day-grid">
                {Array.from(
                  { length: new Date(year, month - 1, 1).getDay() },
                  (_, i) => (
                    <span key={"blank" + i} />
                  ),
                )}
                {Array.from(
                  { length: Number(monthEnd(view).slice(8)) },
                  (_, i) => {
                    const v = view + "-" + String(i + 1).padStart(2, "0");
                    return (
                      <button
                        type="button"
                        key={v}
                        aria-label={v.split("-").reverse().join("/")}
                        aria-pressed={current === v}
                        onClick={() => choose(v)}
                      >
                        {i + 1}
                      </button>
                    );
                  },
                )}
              </div>
            </>
          )}
          <button
            className="calendar-today"
            type="button"
            onClick={() =>
              choose(mode === "month" ? todayISO().slice(0, 7) : todayISO())
            }
          >
            {mode === "month" ? "Este mês" : "Hoje"}
          </button>
        </div>
      )}
    </div>
  );
}
const palette = [
  "#c19cf3",
  "#84d7ba",
  "#efa0b8",
  "#e6b97c",
  "#91bff2",
  "#e1a2ef",
  "#b8d887",
  "#f1a37f",
];
export function CategoryPicker({
  options,
  defaultValue,
  onCreate,
  onEdit,
  onDelete,
}: {
  options: Category[];
  defaultValue: string;
  onCreate: (category: Category) => Promise<boolean>;
  onEdit: (from: string, category: Category) => Promise<boolean>;
  onDelete: (name: string) => Promise<boolean>;
}) {
  const [value, setValue] = useState(defaultValue),
    [mode, setMode] = useState<"create" | "edit" | null>(null),
    [deletePending, setDeletePending] = useState(false),
    [name, setName] = useState(""),
    [color, setColor] = useState(palette[options.length % palette.length]),
    [error, setError] = useState(""),
    [saving, setSaving] = useState(false);
  const selected = options.find((option) => option.name === value);
  function begin(next: "create" | "edit") {
    setMode(next);
    setDeletePending(false);
    setError("");
    setName(next === "edit" ? value : "");
    setColor(
      next === "edit"
        ? (selected?.color ?? palette[0])
        : palette[options.length % palette.length],
    );
  }
  return (
    <div className="category-field">
      <span className="field-label">Categoria</span>
      <div className="category-select-row">
        <Select
          name="category"
          label="Categoria"
          options={options.map((c) => ({
            value: c.name,
            label: c.name,
            color: c.color,
          }))}
          value={value}
          onChange={(next) => {
            setValue(next);
            setMode(null);
            setDeletePending(false);
          }}
        />
        <button
          type="button"
          className="create-category-button"
          onClick={() => (mode === "create" ? setMode(null) : begin("create"))}
          aria-expanded={mode === "create"}
        >
          + Nova
        </button>
      </div>
      <div className="category-manage-actions">
        <button type="button" onClick={() => begin("edit")}>
          Editar categoria
        </button>
        <button
          type="button"
          disabled={value === "Outros"}
          onClick={() => {
            setMode(null);
            setDeletePending(true);
          }}
        >
          Excluir categoria
        </button>
      </div>
      {deletePending && (
        <div className="category-editor" role="group" aria-label="Confirmar exclusão de categoria">
          <p>
            Excluir <strong>{value}</strong>? Os lançamentos que usam esta categoria
            passarão para <strong>Outros</strong> em todos os meses.
          </p>
          {error && <p role="alert" className="error">{error}</p>}
          <div className="category-editor-actions">
            <button type="button" onClick={() => setDeletePending(false)}>Manter categoria</button>
            <button
              type="button"
              disabled={saving}
              onClick={async () => {
                setSaving(true);
                setError("");
                try {
                  if (await onDelete(value)) {
                    setValue("Outros");
                    setDeletePending(false);
                  }
                } catch (e) {
                  setError(e instanceof Error ? e.message : "Não foi possível excluir a categoria.");
                } finally {
                  setSaving(false);
                }
              }}
            >
              Confirmar exclusão
            </button>
          </div>
        </div>
      )}
      {mode && (
        <div className="category-editor">
          <label>
            Nome da categoria
            <input
              value={name}
              maxLength={40}
              readOnly={mode === "edit" && value === "Outros"}
              placeholder="Ex.: Pets"
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <span className="field-label">Cor do badge</span>
          <div className="color-options">
            {palette.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={"Cor " + c}
                aria-pressed={color === c}
                style={{ background: c }}
                onClick={() => setColor(c)}
              />
            ))}
            <label className="hex-color">
              Personalizada
              <input
                aria-label="Cor personalizada hexadecimal"
                value={color}
                onChange={(e) => setColor(e.target.value)}
                maxLength={7}
              />
            </label>
          </div>
          {/^#[\da-f]{6}$/i.test(color) && (
            <Badge name={name.trim() || "Sua categoria"} color={color} />
          )}
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <div className="category-editor-actions">
            <button type="button" onClick={() => setMode(null)}>
              Cancelar
            </button>
            <button
              type="button"
              className="primary"
              disabled={saving}
              onClick={async () => {
                if (!name.trim()) {
                  setError("Informe o nome da categoria.");
                  return;
                }
                if (options.some((c) =>
                  c.name !== (mode === "edit" ? value : "") &&
                  c.name.toLocaleLowerCase("pt-BR") === name.trim().toLocaleLowerCase("pt-BR"),
                )) {
                  setError("Já existe uma categoria com esse nome.");
                  return;
                }
                if (!/^#[\da-f]{6}$/i.test(color)) {
                  setError("Use uma cor hexadecimal, como #c19cf3.");
                  return;
                }
                setError("");
                setSaving(true);
                try {
                  const result = mode === "edit"
                    ? await onEdit(value, { name: name.trim(), color })
                    : await onCreate({ name: name.trim(), color });
                  if (result) {
                    setValue(name.trim());
                    setMode(null);
                    setName("");
                  }
                } catch (e) {
                  setError(e instanceof Error ? e.message : "Não foi possível salvar a categoria.");
                } finally {
                  setSaving(false);
                }
              }}
            >
              {mode === "edit" ? "Salvar categoria" : "Criar categoria"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
