"use client";

import * as React from "react";

import { cn } from "@/lib/utils";

export interface OtpInputHandle {
  focus: () => void;
}

interface OtpInputProps {
  value: string;
  onChange: (value: string) => void;
  /** Number of digits. Defaults to 6. */
  length?: number;
  /** DOM id for the underlying input (labels point at this). */
  id?: string;
  disabled?: boolean;
  invalid?: boolean;
  autoFocus?: boolean;
  /** Space-separated ids of hint/error text. */
  describedBy?: string;
  className?: string;
}

/**
 * Six-digit verification code input.
 *
 * A single real input sits transparently over the styled digit slots, so
 * paste, one-time-code autofill, backspace, selection and mobile keyboards
 * all behave natively. The slots are purely visual and show the active
 * position with a caret + focus ring.
 */
const OtpInput = React.forwardRef<OtpInputHandle, OtpInputProps>(
  (
    {
      value,
      onChange,
      length = 6,
      id = "otp",
      disabled = false,
      invalid = false,
      autoFocus = false,
      describedBy,
      className,
    },
    ref
  ) => {
    const inputRef = React.useRef<HTMLInputElement>(null);

    React.useImperativeHandle(
      ref,
      () => ({
        focus: () => {
          inputRef.current?.focus();
          inputRef.current?.select();
        },
      }),
      []
    );

    const digits = Array.from(
      { length },
      (_, index) => value[index] ?? ""
    );
    const activeIndex = Math.min(value.length, length - 1);

    return (
      <div className={cn("group relative", className)}>
        <input
          ref={inputRef}
          id={id}
          type="text"
          value={value}
          onChange={(event) =>
            onChange(
              event.target.value.replace(/\D/g, "").slice(0, length)
            )
          }
          autoFocus={autoFocus}
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]*"
          maxLength={length}
          enterKeyHint="done"
          disabled={disabled}
          required
          aria-label={`${length}-digit verification code`}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          className="absolute inset-0 z-10 h-full w-full cursor-text rounded-md bg-transparent text-transparent caret-transparent opacity-0 disabled:cursor-not-allowed"
        />

        <div
          aria-hidden="true"
          className="grid gap-1.5 sm:gap-2.5"
          style={{
            gridTemplateColumns: `repeat(${length}, minmax(0, 1fr))`,
          }}
        >
          {digits.map((digit, index) => {
            const isActive = index === activeIndex;

            return (
              <div
                key={index}
                className={cn(
                  "flex h-12 items-center justify-center rounded-md border bg-background text-xl font-semibold tabular-nums transition-all duration-150 sm:h-14 sm:text-2xl",
                  digit
                    ? "border-input text-foreground"
                    : "border-input text-muted-foreground",
                  isActive &&
                    (invalid ? "border-destructive" : "border-ring"),
                  isActive &&
                    !invalid &&
                    "group-focus-within:ring-2 group-focus-within:ring-ring/30",
                  isActive &&
                    invalid &&
                    "group-focus-within:ring-2 group-focus-within:ring-destructive/20",
                  invalid && !isActive && "border-destructive/60",
                  disabled && "opacity-50"
                )}
              >
                {digit ||
                  (isActive ? (
                    <span className="h-5 w-0.5 rounded-full bg-primary opacity-0 transition-opacity motion-safe:animate-pulse group-focus-within:opacity-100 sm:h-6" />
                  ) : null)}
              </div>
            );
          })}
        </div>
      </div>
    );
  }
);

OtpInput.displayName = "OtpInput";

export { OtpInput };
