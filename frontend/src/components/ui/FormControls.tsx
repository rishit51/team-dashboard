import {
  forwardRef,
  useId,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import './ui.css';

export interface FormFieldProps {
  label: string;
  htmlFor?: string;
  hint?: string;
  error?: string;
  helpText?: string;
  children: ReactNode;
}

export function FormField({ label, htmlFor, hint, error, helpText, children }: FormFieldProps) {
  return (
    <div className="ui-field">
      <div className="ui-label">
        <label htmlFor={htmlFor}>{label}</label>
        {hint ? <span className="ui-label-hint">{hint}</span> : null}
      </div>
      {children}
      {error ? (
        <div className="ui-field-error" role="alert">
          {error}
        </div>
      ) : helpText ? (
        <div className="ui-field-help">{helpText}</div>
      ) : null}
    </div>
  );
}

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  hasError?: boolean;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { hasError = false, className = '', ...rest },
  ref,
) {
  const classes = ['ui-input', hasError ? 'ui-input--error' : '', className].filter(Boolean).join(' ');
  return <input ref={ref} className={classes} aria-invalid={hasError || undefined} {...rest} />;
});

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  hasError?: boolean;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { hasError = false, className = '', ...rest },
  ref,
) {
  const classes = ['ui-textarea', hasError ? 'ui-textarea--error' : '', className]
    .filter(Boolean)
    .join(' ');
  return <textarea ref={ref} className={classes} aria-invalid={hasError || undefined} {...rest} />;
});

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  hasError?: boolean;
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { hasError = false, className = '', children, ...rest },
  ref,
) {
  const classes = ['ui-select', hasError ? 'ui-select--error' : '', className]
    .filter(Boolean)
    .join(' ');
  return (
    <select ref={ref} className={classes} aria-invalid={hasError || undefined} {...rest}>
      {children}
    </select>
  );
});

export function useFieldIds(prefix: string) {
  const uid = useId();
  return {
    inputId: `${prefix}-${uid}`,
  };
}
