import { type InputHTMLAttributes, useState } from 'react';

/**
 * A number input that keeps what is typed (QA D-5): cleared, it shows empty (its value is 0, which the checks reject), not
 * "0" in front of the next digits.
 */
export function Num({ value, onValue, ...rest }: { value: number; onValue: (x: number) => void } & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const [text, setText] = useState(String(value));
  return <input type="number" inputMode="decimal" {...rest} value={+text === value ? text : String(value)} onChange={(e) => { setText(e.target.value); onValue(+e.target.value); }} />;
}
