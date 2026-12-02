import type { Contact } from '@pf/shared'
import { useState, type ReactNode } from 'react'
import { TextField } from '../../components/ui/form'
import { useToast } from '../../components/ui/toast-context'
import { describeFailure, type FieldErrors } from '../auth/submit'
import { debtsApi } from './api'
import { secondaryButton, selectClass } from './debts-context'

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

const NEW = 'new'

/**
 * Picks someone from the list, or adds a new person on the spot (name and, optionally, a phone
 * with its country code for WhatsApp reminders).
 */
export function ContactPicker({
  label,
  value,
  contacts,
  onChange,
  onCreated,
  noneLabel,
  errors,
}: {
  label: string
  value: string
  contacts: readonly Contact[]
  onChange: (contactId: string) => void
  /** Called with the new person, already chosen; reload the list there. */
  onCreated: (contact: Contact) => void
  /** Offers "nobody" with this text; without it someone must be chosen. */
  noneLabel?: string
  errors?: string[] | undefined
}) {
  const toast = useToast()
  const [adding, setAdding] = useState(contacts.length === 0 && !noneLabel)
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [busy, setBusy] = useState(false)

  async function add() {
    setBusy(true)
    try {
      const contact = await debtsApi.createContact({ name: name.trim(), phone: phone.trim() })
      setAdding(false)
      setName('')
      setPhone('')
      setFieldErrors({})
      onCreated(contact)
      onChange(contact.id)
      toast(`Añadida: ${contact.name}`)
    } catch (err) {
      const failure = describeFailure(err)
      setFieldErrors(
        Object.keys(failure.fields).length > 0 ? failure.fields : { name: [failure.message] },
      )
    } finally {
      setBusy(false)
    }
  }

  if (adding) {
    return (
      <fieldset className="flex flex-col gap-3 rounded-xl border border-dashed border-border p-3">
        <legend className="px-1 text-sm">{label}: persona nueva</legend>
        <TextField
          label="Nombre"
          name="contactName"
          value={name}
          maxLength={60}
          autoComplete="off"
          onChange={(e) => setName(e.target.value)}
          errors={fieldErrors.name ?? errors}
        />
        <TextField
          label="WhatsApp (opcional, con código del país)"
          name="contactPhone"
          value={phone}
          inputMode="tel"
          autoComplete="off"
          placeholder="+593 99 123 4567"
          onChange={(e) => setPhone(e.target.value)}
          errors={fieldErrors.phone}
        />
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy || name.trim() === ''}
            onClick={() => void add()}
            className={secondaryButton}
          >
            {busy ? 'Añadiendo…' : 'Añadir persona'}
          </button>
          {(contacts.length > 0 || noneLabel) && (
            <button type="button" onClick={() => setAdding(false)} className={secondaryButton}>
              Elegir de la lista
            </button>
          )}
        </div>
      </fieldset>
    )
  }

  return (
    <SelectField
      label={label}
      name="contactId"
      value={value}
      errors={errors}
      onChange={(next) => (next === NEW ? setAdding(true) : onChange(next))}
    >
      {noneLabel ? <option value="">{noneLabel}</option> : <option value="">Elige</option>}
      {contacts.map(({ id, name: contactName }) => (
        <option key={id} value={id}>
          {contactName}
        </option>
      ))}
      <option value={NEW}>+ Persona nueva…</option>
    </SelectField>
  )
}
