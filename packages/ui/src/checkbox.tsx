import * as React from "react";
import { Checkbox as RadixCheckbox } from "radix-ui";

type CheckboxProps = {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  ariaLabel?: string;
  className?: string;
  disabled?: boolean;
};

export const Checkbox: React.FC<CheckboxProps> = ({
  checked,
  onCheckedChange,
  ariaLabel,
  className,
  disabled,
}) => {
  return (
    <RadixCheckbox.Root
      checked={checked}
      onCheckedChange={(val) => onCheckedChange(Boolean(val))}
      aria-label={ariaLabel}
      disabled={disabled}
      className={`flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded-sm border border-black/30 focus:outline-none focus-visible:ring-4 focus-visible:ring-teal-500/30 disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:border-teal-500 data-[state=checked]:bg-teal-500 dark:border-white/30 ${
        className ?? ""
      }`}
    >
      <RadixCheckbox.Indicator>
        <svg
          width="12"
          height="12"
          viewBox="0 0 12 12"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <path
            d="M3 6.5L5 8.5L9 4.5"
            stroke="white"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </RadixCheckbox.Indicator>
    </RadixCheckbox.Root>
  );
};
