import styles from "./ui.module.css";

type Option<T extends string> = { value: T; label: string };

export function SelectField<T extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: readonly Option<T>[];
}) {
  return (
    <label className={styles.formField}>
      {label}
      <select
        value={value}
        aria-label={label}
        disabled={options.length === 0}
        onChange={(event) => {
          const selected = options.find((option) => option.value === event.target.value);
          if (selected) onChange(selected.value);
        }}
      >
        {options.length === 0 && <option value="">Нет доступных вариантов</option>}
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}
