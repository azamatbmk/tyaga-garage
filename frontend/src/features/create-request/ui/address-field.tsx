import { useEffect, useId, useState } from "react";
import { z } from "zod";
import { apiRequest } from "@/shared/api";
import { ui } from "@/shared/ui";
import styles from "./address-field.module.css";

const suggestions = z.object({ available: z.boolean(), addresses: z.array(z.string()) });

export function AddressField({
  value,
  onChange,
}: {
  value: string;
  onChange: (text: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<string[]>([]);
  const [unavailable, setUnavailable] = useState(false);
  const [focused, setFocused] = useState(false);
  const [active, setActive] = useState(-1);
  const id = useId();
  const matches = query.length >= 3 && value.trim() === query;
  const expanded = matches && focused && options.length > 0;
  function select(address: string) {
    onChange(address);
    setQuery("");
    setOptions([]);
    setActive(-1);
  }

  useEffect(() => {
    if (query.length < 3 || query !== value.trim()) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const response = await apiRequest("/api/addresses?text=" + encodeURIComponent(query), {
          signal: controller.signal,
        });
        const result = suggestions.parse(response);
        if (!controller.signal.aborted) {
          setOptions(result.addresses);
          setUnavailable(!result.available);
        }
      } catch {
        if (!controller.signal.aborted) setUnavailable(true);
      }
    }, 350);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, value]);

  return (
    <div>
      <label className={ui.formField}>
        Объект и адрес
        <input
          required
          maxLength={120}
          name="location"
          autoComplete="off"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={expanded}
          aria-controls={expanded ? id : undefined}
          aria-activedescendant={expanded && active >= 0 ? id + "-" + active : undefined}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            setActive(-1);
          }}
          onKeyDown={(event) => {
            if (!expanded) return;
            if (event.key === "Escape") {
              event.stopPropagation();
              setOptions([]);
              setActive(-1);
            } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              const count = options.length;
              setActive(
                event.key === "ArrowDown"
                  ? (active + 1) % count
                  : active <= 0
                    ? count - 1
                    : active - 1,
              );
            } else if (event.key === "Enter") {
              const address = options[active];
              if (address) {
                event.preventDefault();
                select(address);
              }
            }
          }}
          placeholder="Название объекта, улица или участок"
          value={value}
          onChange={(event) => {
            const text = event.target.value;
            onChange(text);
            setQuery(text.trim());
            setActive(-1);
            setOptions([]);
            setUnavailable(false);
          }}
        />
      </label>
      {expanded && (
        <ul className={styles.suggestions} id={id} role="listbox" aria-label="Адреса Яндекса">
          {options.map((address, index) => (
            <li
              key={address}
              id={id + "-" + index}
              role="option"
              aria-selected={index === active}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => select(address)}
            >
              {address}
            </li>
          ))}
        </ul>
      )}
      <small className={ui.muted} role="status">
        {unavailable && matches
          ? "Подсказки недоступны. Введите адрес вручную."
          : "Подсказки Яндекса от трёх символов или ручной ввод"}
      </small>
    </div>
  );
}
