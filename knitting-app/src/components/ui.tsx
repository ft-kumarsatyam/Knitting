import { type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';

// Allow-listed HTML with inline styles that read the host's --t-* variables (DESIGN_SPEC 3.1).
// Light-mode fallbacks only matter outside the CRM. Focus outlines are the browser's own and stay on.
export const color = {
  text: 'var(--t-font-color-primary, #333)',
  secondary: 'var(--t-font-color-secondary, #666)',
  tertiary: 'var(--t-font-color-tertiary, #818181)',
  light: 'var(--t-font-color-light, #b3b3b3)',
  line: 'var(--t-border-color-light, #f1f1f1)',
  outline: 'var(--t-border-color-medium, #ebebeb)',
  surface: 'var(--t-background-secondary, #fcfcfc)',
  page: 'var(--t-background-primary, #fff)',
  frame: 'var(--t-background-tertiary, #f1f1f1)',
  accent: 'var(--t-color-blue, #1961ed)',
  onAccent: 'var(--t-font-color-on-accent, #fff)',
  // Not the theme's accent or danger colours: as small text those fall under 4.5:1.
  link: 'var(--t-color-blue11, #1254c4)',
  danger: 'var(--t-tag-text-red, #c03a35)',
};

export const radius = 'var(--t-border-radius-md, 8px)';

export type Tone = 'gray' | 'green' | 'orange' | 'red' | 'yellow' | 'turquoise';

const TONE_FALLBACK: Record<Tone, [text: string, background: string]> = {
  gray: ['#666', '#f1f1f1'],
  green: ['#2e7d4f', '#e7f5ec'],
  orange: ['#c2570b', '#fdf1e6'],
  red: ['#c03a35', '#fbeceb'],
  yellow: ['#9a6b00', '#fdf7d6'],
  turquoise: ['#147a72', '#e3f6f3'],
};

export type StatusDisplay = { word: string; glyph: string; tone: Tone };

// Some theme tag colours are under 4.5:1 on their own background. Mixing in the page's text colour
// darkens them in light mode and lightens them in dark mode.
const tagText = (tone: Tone) => `color-mix(in srgb, var(--t-tag-text-${tone}, ${TONE_FALLBACK[tone][0]}) 75%, ${color.text})`;

// A ref that moves keyboard focus to its element when it is attached. Used where the control that
// had focus goes away. The CRM's sandbox forwards focus() to the page; autoFocus it drops.
export const focusNode = (node: { focus?: () => void } | null) => {
  node?.focus?.();
};

export const visuallyHidden: CSSProperties = {
  position: 'absolute',
  width: 1,
  height: 1,
  margin: -1,
  padding: 0,
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
  border: 0,
};

export const pageStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 24,
  boxSizing: 'border-box',
  width: '100%',
  maxWidth: 1040,
  padding: '24px 32px',
  color: color.text,
  fontFamily: 'var(--t-font-family, Inter, sans-serif)',
  fontSize: 13,
  lineHeight: '20px',
  overflowWrap: 'anywhere',
};

const ellipsis: CSSProperties = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };

export const PageHeader = ({ title, subtitle, takeFocus }: { title: string; subtitle: string; takeFocus?: boolean }) => (
  <header>
    <h1
      ref={takeFocus ? focusNode : undefined}
      tabIndex={takeFocus ? -1 : undefined}
      style={{ margin: 0, fontSize: 24, fontWeight: 600, lineHeight: '32px' }}
    >
      {title}
    </h1>
    <p style={{ margin: 0, color: color.tertiary }}>{subtitle}</p>
  </header>
);

export const Section = ({
  title,
  description,
  children,
  actions,
}: {
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
}) => (
  <section aria-label={title} style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
    <div>
      <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600, lineHeight: '24px', color: color.text }}>{title}</h2>
      {description && <p style={{ margin: 0, color: color.tertiary }}>{description}</p>}
    </div>
    {children}
    {actions && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>{actions}</div>}
  </section>
);

export const Note = ({ children, role }: { children: ReactNode; role?: 'status' | 'alert' }) => (
  <p role={role} style={{ margin: 0, lineHeight: '32px', color: color.tertiary }}>
    {children}
  </p>
);

export const Small = ({ children, style }: { children: ReactNode; style?: CSSProperties }) => (
  <p style={{ margin: 0, fontSize: 12, lineHeight: '16px', color: color.tertiary, ...style }}>{children}</p>
);

type ButtonVariant = 'accent' | 'default' | 'danger';

export const Button = ({
  children,
  onClick,
  variant = 'default',
  disabled = false,
  small = false,
  ariaLabel,
  ariaDescribedBy,
  title,
  takeFocus = false,
}: {
  children: ReactNode;
  onClick: () => void;
  variant?: ButtonVariant;
  disabled?: boolean;
  small?: boolean;
  ariaLabel?: string;
  ariaDescribedBy?: string;
  title?: string;
  takeFocus?: boolean;
}) => {
  const isAccent = variant === 'accent';

  return (
    <button
      type="button"
      ref={takeFocus ? focusNode : undefined}
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel}
      aria-describedby={ariaDescribedBy}
      title={title}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 4,
        flexShrink: 0,
        height: small ? 24 : 32,
        padding: small ? '0 8px' : '0 12px',
        border: isAccent ? '1px solid transparent' : `1px solid ${color.outline}`,
        borderRadius: radius,
        background: isAccent ? color.accent : 'none',
        color: isAccent ? color.onAccent : variant === 'danger' ? color.danger : color.secondary,
        font: 'inherit',
        fontWeight: 500,
        whiteSpace: 'nowrap',
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.5 : 1,
      }}
    >
      {children}
    </button>
  );
};

export const StatusTag = ({ status }: { status: StatusDisplay }) => {
  const background = TONE_FALLBACK[status.tone][1];

  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 4,
        flexShrink: 0,
        height: 20,
        padding: '0 8px',
        borderRadius: 999,
        background: `var(--t-tag-background-${status.tone}, ${background})`,
        color: tagText(status.tone),
        fontSize: 12,
        fontWeight: 500,
        whiteSpace: 'nowrap',
      }}
    >
      <span aria-hidden="true">{status.glyph}</span>
      {status.word}
    </span>
  );
};

export const Callout = ({
  title,
  children,
  role,
  tone = 'neutral',
}: {
  title?: string;
  children?: ReactNode;
  role?: 'status' | 'alert';
  tone?: 'neutral' | 'warning';
}) => (
  <div
    role={role}
    style={{
      boxSizing: 'border-box',
      width: '100%',
      padding: '8px 12px',
      border: `1px solid ${tone === 'warning' ? `var(--t-tag-background-orange, ${TONE_FALLBACK.orange[1]})` : color.outline}`,
      borderRadius: radius,
      background: color.surface,
      color: color.secondary,
    }}
  >
    {title && (
      <strong style={{ fontWeight: 600, color: color.text }}>
        {tone === 'warning' && (
          <span aria-hidden="true" style={{ color: `var(--t-tag-text-orange, ${TONE_FALLBACK.orange[0]})` }}>
            {'⚠︎ '}
          </span>
        )}
        {title}
      </strong>
    )}
    {title && children ? ' ' : null}
    {children}
  </div>
);

const endSentence = (text: string) => (/[.!?)]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`);

export const ErrorMessage = ({ message, onRetry }: { message: string; onRetry?: () => void }) => (
  <div role="alert" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
    <p style={{ margin: 0, color: color.secondary }}>{endSentence(message)}</p>
    {onRetry && <Button onClick={onRetry}>Try again</Button>}
  </div>
);

export const SkeletonRows = ({ rows = 3, label }: { rows?: number; label: string }) => (
  <div role="status" aria-label={label} style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
    {Array.from({ length: rows }, (_unused, at) => (
      <div key={at} style={{ display: 'flex', alignItems: 'center', gap: 12, height: 40, borderBottom: `1px solid ${color.line}` }}>
        <span style={{ width: `${36 - at * 6}%`, height: 10, borderRadius: 4, background: color.frame }} />
        <span style={{ width: 64, height: 10, borderRadius: 4, background: color.frame, marginLeft: 'auto' }} />
      </div>
    ))}
  </div>
);

export const List = ({ children, label }: { children: ReactNode; label?: string }) => (
  <ul aria-label={label} style={{ margin: 0, padding: 0, listStyle: 'none', borderTop: `1px solid ${color.line}` }}>
    {children}
  </ul>
);

// One row of a list inside a page section: main line, then quieter lines. Wraps instead of scrolling sideways.
export const ListRow = ({
  title,
  status,
  action,
  children,
  selected = false,
}: {
  title: ReactNode;
  status?: ReactNode;
  action?: ReactNode;
  children?: ReactNode;
  selected?: boolean;
}) => (
  <li
    style={{
      display: 'flex',
      flexWrap: 'wrap',
      alignItems: 'center',
      columnGap: 12,
      rowGap: 4,
      padding: '8px 4px',
      borderBottom: `1px solid ${color.line}`,
      background: selected ? 'var(--t-accent-quaternary, transparent)' : undefined,
    }}
  >
    <div style={{ flex: '1 1 240px', minWidth: 0 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, rowGap: 4 }}>
        <div style={{ minWidth: 0, fontWeight: 500 }}>{title}</div>
        {status}
      </div>
      {children}
    </div>
    {action && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>{action}</div>}
  </li>
);

export const Meta = ({ parts, title }: { parts: (ReactNode | undefined | false | null)[]; title?: string }) => {
  const shown = parts.filter((part) => part !== undefined && part !== false && part !== null && part !== '');

  if (shown.length === 0) return null;

  return (
    <p title={title} style={{ margin: 0, fontSize: 12, lineHeight: '18px', color: color.tertiary }}>
      {shown.map((part, at) => (
        <span key={at}>
          {at > 0 && <span aria-hidden="true">{' · '}</span>}
          {at > 0 && <span style={visuallyHidden}>, </span>}
          {part}
        </span>
      ))}
    </p>
  );
};

export const OneLine = ({ text }: { text: string }) => (
  <p title={text} style={{ margin: 0, fontSize: 12, lineHeight: '18px', color: color.secondary, ...ellipsis }}>
    {text}
  </p>
);

export const ExternalLink = ({ href, children, label }: { href: string; children: ReactNode; label?: string }) => (
  <a
    href={href}
    target="_blank"
    rel="noopener noreferrer"
    aria-label={label ? `${label} (opens in a new tab)` : undefined}
    style={{ color: color.secondary, textDecoration: 'underline', textUnderlineOffset: 2 }}
  >
    {children}
    <span aria-hidden="true"> ↗</span>
  </a>
);

export const TextButton = ({ children, onClick, ariaLabel }: { children: ReactNode; onClick: () => void; ariaLabel?: string }) => (
  <button
    type="button"
    onClick={onClick}
    aria-label={ariaLabel}
    style={{
      padding: 0,
      border: 0,
      background: 'none',
      color: color.text,
      font: 'inherit',
      fontWeight: 500,
      textAlign: 'left',
      textDecoration: 'underline',
      textDecorationColor: color.outline,
      textUnderlineOffset: 3,
      cursor: 'pointer',
    }}
  >
    {children}
  </button>
);

const controlStyle: CSSProperties = {
  boxSizing: 'border-box',
  width: '100%',
  minHeight: 32,
  padding: '0 8px',
  border: `1px solid ${color.outline}`,
  borderRadius: radius,
  background: color.page,
  color: color.text,
  font: 'inherit',
};

export const Field = ({
  id,
  label,
  description,
  error,
  children,
}: {
  id: string;
  label: string;
  description?: string;
  error?: string;
  children: ReactNode;
}) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
    <label htmlFor={id} style={{ fontSize: 12, fontWeight: 500, color: color.secondary }}>
      {label}
    </label>
    {children}
    {description && (
      <span id={`${id}-description`} style={{ fontSize: 12, lineHeight: '16px', color: color.tertiary }}>
        {description}
      </span>
    )}
    {error && (
      <span id={`${id}-error`} style={{ fontSize: 12, lineHeight: '16px', color: color.danger }}>
        <span aria-hidden="true">{'✕ '}</span>
        {error}
      </span>
    )}
  </div>
);

const describedBy = (id: string, description?: string, error?: string) =>
  [description && `${id}-description`, error && `${id}-error`].filter(Boolean).join(' ') || undefined;

export const TextInput = ({
  id,
  value,
  onChange,
  placeholder,
  type = 'text',
  description,
  error,
  autoFocus,
  inputMode,
  takeFocus,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  type?: 'text' | 'url' | 'email' | 'number';
  description?: string;
  error?: string;
  autoFocus?: boolean;
  inputMode?: 'numeric';
  takeFocus?: boolean;
}) => (
  <input
    ref={takeFocus ? focusNode : undefined}
    id={id}
    type={type}
    value={value}
    placeholder={placeholder}
    autoFocus={autoFocus}
    inputMode={inputMode}
    aria-invalid={error ? true : undefined}
    aria-describedby={describedBy(id, description, error)}
    onChange={(event) => onChange(event.target.value)}
    style={{ ...controlStyle, borderColor: error ? color.danger : color.outline }}
  />
);

export const TextArea = ({
  id,
  value,
  onChange,
  placeholder,
  rows = 3,
  description,
  error,
  monospace = false,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  rows?: number;
  description?: string;
  error?: string;
  monospace?: boolean;
}) => (
  <textarea
    id={id}
    value={value}
    rows={rows}
    placeholder={placeholder}
    aria-invalid={error ? true : undefined}
    aria-describedby={describedBy(id, description, error)}
    onChange={(event) => onChange(event.target.value)}
    style={{
      ...controlStyle,
      padding: '6px 8px',
      resize: 'vertical',
      borderColor: error ? color.danger : color.outline,
      fontFamily: monospace ? 'var(--t-code-font-family, ui-monospace, monospace)' : 'inherit',
      fontSize: monospace ? 12 : 13,
    }}
  />
);

export const SelectInput = <TValue extends string>({
  id,
  value,
  options,
  onChange,
  description,
  ariaLabel,
}: {
  id: string;
  value: TValue;
  options: readonly { value: TValue; label: string }[];
  onChange: (value: TValue) => void;
  description?: string;
  ariaLabel?: string;
}) => (
  <select
    id={id}
    value={value}
    aria-label={ariaLabel}
    aria-describedby={describedBy(id, description)}
    onChange={(event) => onChange(event.target.value as TValue)}
    style={controlStyle}
  >
    {options.map((option) => (
      <option key={option.value} value={option.value}>
        {option.label}
      </option>
    ))}
  </select>
);

export const Checkbox = ({
  id,
  label,
  checked,
  onChange,
  disabled = false,
  hideLabel = false,
}: {
  id: string;
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  hideLabel?: boolean;
}) => (
  <label
    htmlFor={id}
    style={{
      display: 'inline-flex',
      alignItems: 'center',
      gap: 8,
      minHeight: 32,
      color: disabled ? color.light : color.secondary,
      cursor: disabled ? 'not-allowed' : 'pointer',
    }}
  >
    <input
      id={id}
      type="checkbox"
      checked={checked}
      disabled={disabled}
      onChange={(event) => onChange(event.target.checked)}
      style={{ width: 16, height: 16, margin: 0, accentColor: color.accent }}
    />
    <span style={hideLabel ? visuallyHidden : undefined}>{label}</span>
  </label>
);

type TextFieldProps = Parameters<typeof TextInput>[0] & { label: string };

export const TextField = ({ label, ...input }: TextFieldProps) => (
  <Field id={input.id} label={label} description={input.description} error={input.error}>
    <TextInput {...input} />
  </Field>
);

type TextAreaFieldProps = Parameters<typeof TextArea>[0] & { label: string };

export const TextAreaField = ({ label, ...input }: TextAreaFieldProps) => (
  <Field id={input.id} label={label} description={input.description} error={input.error}>
    <TextArea {...input} />
  </Field>
);

export const SelectField = <TValue extends string>({
  label,
  ...input
}: {
  id: string;
  label: string;
  value: TValue;
  options: readonly { value: TValue; label: string }[];
  onChange: (value: TValue) => void;
  description?: string;
}) => (
  <Field id={input.id} label={label} description={input.description}>
    <SelectInput {...input} />
  </Field>
);

export const ReadOnlyField = ({ id, label, value }: { id: string; label: string; value: string }) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
    <span id={`${id}-label`} style={{ fontSize: 12, fontWeight: 500, color: color.secondary }}>
      {label}
    </span>
    <p aria-labelledby={`${id}-label`} style={{ margin: 0, lineHeight: '32px' }}>
      {value}
    </p>
  </div>
);

export const FieldGroup = ({ legend, children }: { legend: string; children: ReactNode }) => (
  <fieldset style={{ margin: 0, padding: 0, border: 0, minWidth: 0 }}>
    <legend style={{ padding: 0, marginBottom: 4, fontSize: 12, fontWeight: 500, color: color.secondary }}>{legend}</legend>
    <div style={{ display: 'flex', flexWrap: 'wrap', columnGap: 16 }}>{children}</div>
  </fieldset>
);

export const FormGrid = ({ children }: { children: ReactNode }) => (
  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>{children}</div>
);

export const Footer = ({ children, note }: { children: ReactNode; note?: ReactNode }) => (
  <div
    style={{
      display: 'flex',
      flexWrap: 'wrap',
      alignItems: 'center',
      justifyContent: 'flex-end',
      gap: 8,
      paddingTop: 12,
      borderTop: `1px solid ${color.line}`,
    }}
  >
    {note && <div style={{ flex: '1 1 240px', minWidth: 0, fontSize: 12, color: color.tertiary }}>{note}</div>}
    {children}
  </div>
);

// Mod+Enter runs the step's main action (DESIGN.md side panel footer). Forms are not used: a submit could reload the host page.
export const onModEnter = (action: () => void) => (event: KeyboardEvent) => {
  if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) action();
};

export const MOD_ENTER_HINT = 'Ctrl+Enter or ⌘+Enter';
