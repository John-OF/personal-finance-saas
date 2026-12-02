import type { InputHTMLAttributes, ReactNode } from 'react'
import { selectClass } from './styles'

export function AuthCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4 rounded border border-border bg-card p-5">
      <h2 className="text-lg font-medium">{title}</h2>
      {children}
    </section>
  )
}

interface TextFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string
  name: string
  errors?: string[] | undefined
}

/** Labelled input that shows its validation messages and links them for screen readers. */
export function TextField({ label, name, errors, ...input }: TextFieldProps) {
  const errorId = `${name}-error`
  const invalid = Boolean(errors?.length)
  return (
    <label className="flex flex-col gap-1 text-sm">
      {label}
      <input
        name={name}
        aria-invalid={invalid}
        aria-describedby={invalid ? errorId : undefined}
        className="rounded border border-input bg-card px-3 py-2 text-base aria-invalid:border-destructive"
        {...input}
      />
      {invalid && (
        <span id={errorId} className="text-destructive">
          {errors?.[0]}
        </span>
      )}
    </label>
  )
}

/** Labelled select that shows its validation messages, like TextField. */
export function SelectField({
  label,
  name,
  value,
  onChange,
  errors,
  children,
}: {
  label: string
  name: string
  value: string
  onChange: (value: string) => void
  errors?: string[] | undefined
  children: ReactNode
}) {
  const invalid = Boolean(errors?.length)
  return (
    <label className="flex min-w-0 flex-col gap-1 text-sm">
      {label}
      <select
        name={name}
        value={value}
        aria-invalid={invalid}
        aria-describedby={invalid ? `${name}-error` : undefined}
        onChange={(e) => onChange(e.target.value)}
        className={selectClass}
      >
        {children}
      </select>
      {invalid && (
        <span id={`${name}-error`} className="text-destructive">
          {errors?.[0]}
        </span>
      )}
    </label>
  )
}

export function SubmitButton({
  busy,
  disabled,
  children,
  busyLabel,
}: {
  busy: boolean
  disabled?: boolean
  children: ReactNode
  busyLabel: string
}) {
  return (
    <button
      type="submit"
      disabled={busy || disabled}
      className="rounded bg-primary px-4 py-2 text-primary-foreground hover:opacity-90 disabled:opacity-50"
    >
      {busy ? busyLabel : children}
    </button>
  )
}

export function FormAlert({
  children,
  tone = 'error',
}: {
  children: ReactNode
  tone?: 'error' | 'info'
}) {
  return (
    <p
      role={tone === 'error' ? 'alert' : 'status'}
      className={tone === 'error' ? 'text-sm text-destructive' : 'text-sm text-success'}
    >
      {children}
    </p>
  )
}
