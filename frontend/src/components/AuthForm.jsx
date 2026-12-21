import { useRef, useState } from 'react';
import { authErrorMessage } from '../api/auth.js';
import { registrationPasswordHint, validateAuthForm } from '../validation/auth.js';

function FormField({ name, label, error, hint, type = 'text', autoComplete, placeholder }) {
  const [revealed, setRevealed] = useState(false);
  const password = type === 'password';
  const details = [hint && `${name}-hint`, error && `${name}-error`].filter(Boolean).join(' ');

  return (
    <div className="form-field">
      <label htmlFor={name}>{label}</label>
      <div className="input-wrap">
        <input
          id={name}
          name={name}
          type={revealed ? 'text' : type}
          autoComplete={autoComplete}
          inputMode={type === 'email' ? 'email' : undefined}
          autoCapitalize="none"
          spellCheck={false}
          placeholder={placeholder}
          required
          aria-invalid={error ? true : undefined}
          aria-describedby={details || undefined}
          className={password ? 'form-input with-toggle' : 'form-input'}
        />
        {password && (
          <button
            type="button"
            className="password-toggle"
            aria-controls={name}
            aria-label={revealed ? `${label} alanını gizle` : `${label} alanını göster`}
            onClick={() => setRevealed(!revealed)}
          >
            {revealed ? 'Gizle' : 'Göster'}
          </button>
        )}
      </div>
      {hint && <p id={`${name}-hint`} className="field-hint">{hint}</p>}
      {error && <p id={`${name}-error`} className="field-error">{error}</p>}
    </div>
  );
}

export function AuthForm({ mode, onSubmit }) {
  const registration = mode === 'register';
  const submitting = useRef(false);
  const [pending, setPending] = useState(false);
  const [errors, setErrors] = useState({});
  const [failure, setFailure] = useState('');

  function clearFieldError(event) {
    const name = event.target.name;
    if (errors[name]) {
      setErrors((previous) => ({ ...previous, [name]: undefined }));
    }
    if (failure) setFailure('');
  }

  async function submit(event) {
    event.preventDefault();
    if (submitting.current) return;

    const form = event.currentTarget;
    const { data, errors: nextErrors } = validateAuthForm(
      Object.fromEntries(new FormData(form)),
      registration,
    );

    setErrors(nextErrors);
    setFailure('');
    const firstInvalid = Object.keys(nextErrors)[0];
    if (firstInvalid) {
      requestAnimationFrame(() => form.elements.namedItem(firstInvalid)?.focus());
      return;
    }

    submitting.current = true;
    setPending(true);
    try {
      await onSubmit(data);
    } catch (error) {
      setFailure(authErrorMessage(error, mode));
    } finally {
      submitting.current = false;
      setPending(false);
    }
  }

  const submitLabel = registration ? 'Öğrenci hesabı oluştur' : 'Giriş yap';
  const pendingLabel = registration ? 'Hesap oluşturuluyor…' : 'Giriş yapılıyor…';

  return (
    <form method="post" noValidate onSubmit={submit} onChange={clearFieldError} className="auth-form">
      {registration && (
        <FormField name="fullName" label="Ad ve soyad" autoComplete="name"
          placeholder="Adınız ve soyadınız" error={errors.fullName} />
      )}
      <FormField name="email" label="E-posta adresi" type="email" autoComplete="email"
        placeholder="ornek@universite.edu.tr" error={errors.email} />
      <FormField name="password" label="Parola" type="password"
        autoComplete={registration ? 'new-password' : 'current-password'}
        hint={registration ? registrationPasswordHint : undefined} error={errors.password} />
      {registration && (
        <FormField name="passwordConfirmation" label="Parola tekrarı" type="password"
          autoComplete="new-password" error={errors.passwordConfirmation} />
      )}
      {failure && <p className="feedback feedback-error" role="alert">{failure}</p>}
      <button type="submit" className="button button-primary auth-submit"
        disabled={pending} aria-busy={pending}>
        {pending ? pendingLabel : submitLabel}<span aria-hidden="true">→</span>
      </button>
    </form>
  );
}
