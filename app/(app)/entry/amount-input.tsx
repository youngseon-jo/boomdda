"use client";

export function AmountInput({ className, name = "amount", initialAmount, initialText, allowNegative = false, required = true, label }: {
  className: string;
  name?: string;
  initialAmount?: number | null;
  initialText?: string;
  allowNegative?: boolean;
  required?: boolean;
  label?: string;
}) {
  return (
    <input
      name={name}
      type="text"
      inputMode="numeric"
      required={required}
      aria-label={label}
      defaultValue={initialText ?? initialAmount?.toLocaleString("ko-KR")}
      pattern={required ? `${allowNegative ? "-?" : ""}[1-9][0-9]{0,2}(,[0-9]{3}){0,2}` : undefined}
      title={allowNegative ? "0원 이외의 원 단위 금액을 입력해 주세요." : "1원부터 999,999,999원까지 입력해 주세요."}
      className={className}
      onChange={({ currentTarget: input }) => {
        const value = input.value;
        if (!(allowNegative ? /^-?[0-9,]*$/ : /^[0-9,]*$/).test(value)) return;
        const sign = value.startsWith("-") ? "-" : "";
        const cursor = input.selectionStart ?? value.length;
        const digitsAfterCursor = value.slice(cursor).replace(/[^0-9]/g, "").length;
        const digits = value.slice(sign.length).replaceAll(",", "").replace(/^0+(?=\d)/, "");
        const formatted = sign + digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
        if (formatted === value) return;

        input.value = formatted;
        let nextCursor = formatted.length;
        let remaining = digitsAfterCursor;
        while (nextCursor > 0 && remaining > 0) {
          nextCursor--;
          if (formatted[nextCursor] !== ",") remaining--;
        }
        if (formatted[nextCursor - 1] === ",") nextCursor--;
        input.setSelectionRange(nextCursor, nextCursor);
      }}
      onKeyDown={({ key, currentTarget: input }) => {
        const cursor = input.selectionStart;
        if (key === "Delete" && cursor !== null && cursor === input.selectionEnd && input.value[cursor] === ",") {
          input.setSelectionRange(cursor + 1, cursor + 1);
        }
      }}
    />
  );
}
