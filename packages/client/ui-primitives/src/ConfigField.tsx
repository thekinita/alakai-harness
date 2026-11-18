/** Controlled configuration input shared by generated and custom forms. */
import { useId } from 'react'
import clsx from 'clsx'
import { Button } from './Button.tsx'
import { Input } from './Input.tsx'
import inputCss from './Input.module.css'
import { Tag } from './Tag.tsx'
import css from './ConfigField.module.css'
import fieldCss from './settings-form/fields.module.css'

/** Field state and localized controls supplied by the owning form. */
export interface ConfigFieldProps {
  /** Display label from the owning plugin. */
  label: string
  /** Editable text; secret fields accept only the prospective replacement. */
  value: string
  /** Hide the input text and disable browser password autofill. */
  secret: boolean
  /** Finite choices; an empty list uses a text control. */
  choices: readonly string[]
  /** Whether the field is currently read-only. */
  disabled: boolean
  /** Whether the field has a user override. */
  overridden: boolean
  /** Whether the draft fails validation. */
  invalid: boolean
  /** Localized explanation shown when the field is valid. */
  hint?: string
  /** Localized reset, inherited-value choice, validation, and optional override status. */
  labels: { reset: string; inherited: string; invalid: string; overridden?: string }
  /** Stage a new text value. */
  onChange: (value: string) => void
  /** Stage removal of the user override. */
  onReset: () => void
}

/** Render a field without owning its schema, draft, or persistence.
 * @param props Controlled field state and actions.
 * @returns A labelled input with reset and validation feedback.
 */
export function ConfigField(props: ConfigFieldProps) {
  const id = useId()
  const message = props.invalid ? props.labels.invalid : props.hint
  const messageId = `${id}-message`
  const attributes = { id, disabled: props.disabled, 'aria-invalid': props.invalid, 'aria-describedby': message ? messageId : undefined }
  return <div className={fieldCss.field}>
    <div className={fieldCss.head}>
      <label className={fieldCss.label} htmlFor={id}>{props.label}</label>
      {props.overridden ? (
        <div className={fieldCss.badges}>
          {props.labels.overridden === undefined ? null : <Tag tone="neutral">{props.labels.overridden}</Tag>}
          <Button size="sm" disabled={props.disabled} onClick={props.onReset}>{props.labels.reset}</Button>
        </div>
      ) : null}
    </div>
    {props.secret
      ? <Input {...attributes} type="password" autoComplete="new-password" value={props.value}
        onChange={(event) => { props.onChange(event.target.value) }} />
      : props.choices.length > 0
        ? (
          <select {...attributes} className={inputCss.control} value={props.value} onChange={(event) => {
            if (event.currentTarget.value === '') props.onReset()
            else props.onChange(event.currentTarget.value)
          }}>
            <option value="">{props.labels.inherited}</option>
            {props.choices.map(choice => <option key={choice} value={choice}>{choice}</option>)}
          </select>
        )
        : <textarea {...attributes} className={clsx(inputCss.control, css.textarea)} value={props.value}
          rows={Math.min(8, Math.max(1, props.value.split('\n').length))} onChange={(event) => { props.onChange(event.target.value) }} />}
    {message ? <p className={props.invalid ? fieldCss.invalid : fieldCss.hint} id={messageId}
      role={props.invalid ? 'status' : undefined}>{message}</p> : null}
  </div>
}
