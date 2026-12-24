import { TextField } from "./text-field";

interface FindFieldProps {
  /** What is found, such as "Find an event". */
  label: string;
  /** What can be typed. */
  placeholder: string;
  value: string;
  onChange: (typed: string) => void;
}

/** Narrows a list on the page while the planner types. */
export function FindField({ label, placeholder, value, onChange }: FindFieldProps) {
  return (
    <div className="w-[22rem] max-w-full max-narrow:w-full">
      <TextField
        type="search"
        label={label}
        hideLabel
        placeholder={placeholder}
        autoComplete="off"
        className="placeholder:text-pencil placeholder:opacity-100"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}
