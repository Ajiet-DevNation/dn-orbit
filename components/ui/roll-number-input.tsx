import {
  FIELD_FRAME,
  FIELD_FRAME_SIDES,
  FIELD_TEXT,
} from "@/components/ui/8bit-input";
import { cn } from "@/lib/utils";

// First-year roll number with its department code locked: the prefix is
// rendered as fixed text derived from the chosen branch (lib/usn.ts
// departmentCodeFor), and only the roll/section suffix is editable. The
// parent stores the full canonical value (`IC-01-G`) — `value`/`onChange`
// here carry just the suffix (`01-G`), combined via withDepartmentPrefix.
export function RollNumberInput({
  id,
  code,
  value,
  onChange,
  placeholder,
  invalid,
  disabled,
  describedBy,
  autoCapitalize,
}: {
  id: string;
  /** Two-letter department code from the branch; rendered fixed as `IC-`. */
  code: string;
  value: string;
  onChange: (suffix: string) => void;
  placeholder?: string;
  invalid?: boolean;
  disabled?: boolean;
  describedBy?: string;
  autoCapitalize?: string;
}) {
  return (
    <div className={cn(FIELD_FRAME, "!p-0")}>
      <span
        aria-hidden="true"
        className={cn(
          FIELD_TEXT,
          "flex shrink-0 select-none items-center pl-3.5 pr-1 text-muted-foreground",
        )}
      >
        {code}-
      </span>
      <input
        id={id}
        type="text"
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        autoCapitalize={autoCapitalize}
        aria-invalid={invalid}
        aria-describedby={describedBy}
        aria-label={`Roll number and section. Department prefix ${code} is fixed.`}
        onChange={(e) => onChange(e.target.value)}
        className={cn(
          FIELD_TEXT,
          "h-11 min-w-0 flex-1 rounded-none border-none bg-transparent px-1 shadow-none ring-0 focus-visible:ring-0 disabled:opacity-60",
        )}
      />
      <div className={FIELD_FRAME_SIDES} aria-hidden="true" />
    </div>
  );
}
