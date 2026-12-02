import {
  CONTACT_NAME_MAX_LENGTH,
  CONTACT_NOTE_MAX_LENGTH,
  contactInputSchema,
  formErrors,
  type Contact,
  type ContactInput,
} from '@pf/shared'
import { useState, type FormEvent } from 'react'
import { FormAlert, SubmitButton, TextField } from '../../components/ui/form'
import { useToast } from '../../components/ui/toast-context'
import { describeFailure, type FieldErrors } from '../auth/submit'
import { debtsApi } from './api'
import { cardClass, dangerButton, secondaryButton, useDebts } from './debts-context'

/** /debts/people: who the debts and loans are with, and their WhatsApp for reminders. */
export function ContactsPage() {
  const { contacts, reload } = useDebts()
  const toast = useToast()
  const [editing, setEditing] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)

  async function remove(contact: Contact) {
    try {
      await debtsApi.deleteContact(contact.id)
      setEditing(null)
      reload()
      toast(`Borrada: ${contact.name}`)
    } catch (err) {
      toast(describeFailure(err).message)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-2xl">Personas</h2>
      <p className="text-sm text-muted-foreground">
        A quién le debes y quién te debe. Con su WhatsApp puedes recordarles un préstamo con un
        toque.
      </p>
      {contacts.length === 0 && !adding && (
        <p className="rounded-2xl border border-dashed border-border p-5 text-center text-muted-foreground">
          Todavía no tienes a nadie. Se añaden aquí o al anotar una deuda o un préstamo.
        </p>
      )}
      <ul className="flex flex-col gap-2">
        {contacts.map((contact) =>
          editing === contact.id ? (
            <li key={contact.id} className={cardClass}>
              <h3 className="text-lg font-bold">Editar {contact.name}</h3>
              <ContactForm
                contact={contact}
                submitLabel="Guardar cambios"
                onCancel={() => setEditing(null)}
                onSubmit={async (input) => {
                  await debtsApi.updateContact(contact.id, input)
                  setEditing(null)
                  reload()
                  toast('Cambios guardados')
                }}
              />
              <div className="border-t border-border pt-3">
                {contact.inUse ? (
                  <p className="text-sm text-muted-foreground">
                    Tiene deudas o préstamos anotados, así que no se puede borrar.
                  </p>
                ) : (
                  <button
                    type="button"
                    onClick={() => void remove(contact)}
                    className={dangerButton}
                  >
                    Borrar a {contact.name}
                  </button>
                )}
              </div>
            </li>
          ) : (
            <li key={contact.id}>
              <button
                type="button"
                onClick={() => {
                  setEditing(contact.id)
                  setAdding(false)
                }}
                aria-label={`Editar ${contact.name}`}
                className="flex w-full flex-col rounded-2xl border border-border bg-card px-4 py-3 text-left hover:bg-muted"
              >
                <span className="font-semibold">{contact.name}</span>
                <span className="text-sm text-muted-foreground">
                  {[contact.phone ?? 'Sin WhatsApp', contact.note].filter(Boolean).join(' · ')}
                </span>
              </button>
            </li>
          ),
        )}
      </ul>
      {adding ? (
        <section className={cardClass}>
          <h3 className="text-lg font-bold">Nueva persona</h3>
          <ContactForm
            submitLabel="Añadir"
            onCancel={() => setAdding(false)}
            onSubmit={async (input) => {
              await debtsApi.createContact(input)
              setAdding(false)
              reload()
              toast(`Añadida: ${input.name}`)
            }}
          />
        </section>
      ) : (
        <button
          type="button"
          onClick={() => {
            setAdding(true)
            setEditing(null)
          }}
          className="h-11 rounded-xl border border-dashed border-border font-semibold hover:bg-muted"
        >
          Añadir una persona
        </button>
      )}
    </div>
  )
}

function ContactForm({
  contact,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  contact?: Contact
  submitLabel: string
  onSubmit: (input: ContactInput) => Promise<void>
  onCancel: () => void
}) {
  const [name, setName] = useState(contact?.name ?? '')
  const [phone, setPhone] = useState(contact?.phone ?? '')
  const [note, setNote] = useState(contact?.note ?? '')
  const [errors, setErrors] = useState<FieldErrors>({})
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const input: ContactInput = { name: name.trim(), phone: phone.trim(), note: note.trim() }
    const invalid = formErrors(contactInputSchema, input)
    setErrors(invalid ?? {})
    setError(null)
    if (invalid) return
    setBusy(true)
    try {
      await onSubmit(input)
    } catch (err) {
      const failure = describeFailure(err)
      setErrors(failure.fields)
      setError(failure.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form noValidate onSubmit={(event) => void submit(event)} className="flex flex-col gap-4">
      <TextField
        label="Nombre"
        name="name"
        value={name}
        maxLength={CONTACT_NAME_MAX_LENGTH}
        autoComplete="off"
        onChange={(e) => setName(e.target.value)}
        errors={errors.name}
      />
      <TextField
        label="WhatsApp (opcional, con código del país)"
        name="phone"
        value={phone}
        inputMode="tel"
        autoComplete="off"
        placeholder="+593 99 123 4567"
        onChange={(e) => setPhone(e.target.value)}
        errors={errors.phone}
      />
      <TextField
        label="Nota (opcional)"
        name="note"
        value={note}
        maxLength={CONTACT_NOTE_MAX_LENGTH}
        autoComplete="off"
        onChange={(e) => setNote(e.target.value)}
        errors={errors.note}
      />
      {error && <FormAlert>{error}</FormAlert>}
      <div className="flex flex-wrap gap-2">
        <SubmitButton busy={busy} busyLabel="Guardando…">
          {submitLabel}
        </SubmitButton>
        <button type="button" onClick={onCancel} className={secondaryButton}>
          Cancelar
        </button>
      </div>
    </form>
  )
}
