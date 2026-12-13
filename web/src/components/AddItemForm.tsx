import { useId, useRef, useState, type FormEvent } from "react";
import { ApiError, messageFrom } from "../api/errors";
import type { Item } from "../api/types";
import { brand, capitalize } from "../brand";
import { checkTitle, TITLE_MAX } from "../validation";

export function AddItemForm({
  onAdd,
  onAdded,
  onUnauthorized,
}: {
  onAdd: (title: string) => Promise<Item>;
  onAdded: (item: Item) => void;
  onUnauthorized: () => void;
}) {
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState("");
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const check = checkTitle(value);
  const length = check.value.length;
  const fieldError = touched && !check.ok ? check.message : null;
  const error = fieldError ?? serverError;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setTouched(true);
    setServerError(null);
    if (!check.ok) {
      inputRef.current?.focus();
      return;
    }
    setBusy(true);
    try {
      const item = await onAdd(check.value);
      setValue("");
      setTouched(false);
      onAdded(item);
    } catch (err) {
      if (err instanceof ApiError && err.isUnauthorized) onUnauthorized();
      setServerError(messageFrom(err));
    } finally {
      setBusy(false);
      inputRef.current?.focus();
    }
  }

  return (
    <form className="card add-form" onSubmit={submit} noValidate aria-busy={busy}>
      <label htmlFor={`${id}-title`} className="field-label">
        New {brand.itemSingular}
      </label>
      <div className="field-row">
        <input
          ref={inputRef}
          id={`${id}-title`}
          name="title"
          className="input"
          type="text"
          autoComplete="off"
          placeholder={`Give your ${brand.itemSingular} a title`}
          value={value}
          aria-invalid={error ? true : undefined}
          aria-describedby={`${id}-hint${error ? ` ${id}-error` : ""}`}
          onChange={(e) => {
            setValue(e.target.value);
            setServerError(null);
            // Clearing the field on purpose resets validation until the next submit.
            if (e.target.value === "") setTouched(false);
          }}
          onBlur={() => value.length > 0 && setTouched(true)}
          readOnly={busy}
        />
        <button type="submit" className="btn" disabled={busy}>
          {busy ? "Adding…" : `Add ${brand.itemSingular}`}
        </button>
      </div>
      <div className="field-foot">
        <span id={`${id}-hint`} className="hint">
          1–{TITLE_MAX} characters. Leading and trailing spaces are ignored.
        </span>
        <span
          className={`counter${length > TITLE_MAX ? " over" : length > TITLE_MAX - 20 ? " near" : ""}`}
          aria-hidden="true"
        >
          {length}/{TITLE_MAX}
        </span>
      </div>
      {error ? (
        <p id={`${id}-error`} className="field-error" role="alert">
          {capitalize(error)}
        </p>
      ) : null}
    </form>
  );
}
