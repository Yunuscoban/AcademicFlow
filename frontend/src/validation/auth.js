const maxPasswordBytes = 72;
const minRegistrationPasswordLength = 12;
const encoder = new TextEncoder();
// In Unicode mode a valid surrogate pair is one code point, so this finds lone surrogates.
const loneSurrogate = /[\uD800-\uDFFF]/u;

// Keep email and Unicode limits aligned with the auth API's input contract.
const emailPattern = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

export const registrationPasswordHint =
  `En az ${minRegistrationPasswordLength} karakter kullanın. Harfleri, rakamları ve simgeleri bir arada kullanmanız önerilir.`;

export function validateAuthForm(values, registration) {
  const email = (values.email ?? '').trim().toLowerCase();
  const password = values.password ?? '';
  const errors = {};
  const data = {};

  if (registration) {
    const fullName = (values.fullName ?? '').trim();
    if (!fullName || loneSurrogate.test(fullName) || [...fullName].length > 120 || /\p{Cc}/u.test(fullName)) {
      errors.fullName = 'Ad ve soyadınızı 1–120 karakterle girin.';
    }
    data.fullName = fullName;
  }

  if (email.length > 254 || email.indexOf('@') > 64 || !emailPattern.test(email)) {
    errors.email = 'Geçerli bir e-posta adresi girin.';
  }
  data.email = email;

  if (registration && /[\r\n]/.test(password)) {
    errors.password = 'Yeni parolanız satır sonu içeremez.';
  } else if (loneSurrogate.test(password)) {
    errors.password = 'Parolanızda geçersiz bir karakter var.';
  } else if (encoder.encode(password).length > maxPasswordBytes) {
    errors.password = 'Bu parola çok uzun. Daha kısa bir parola deneyin.';
  } else if (registration && [...password].length < minRegistrationPasswordLength) {
    errors.password = 'En az 12 karakterli bir parola girin.';
  } else if (!password) {
    errors.password = 'Parolanızı girin.';
  }
  data.password = password;

  if (registration && (!values.passwordConfirmation || values.passwordConfirmation !== password)) {
    errors.passwordConfirmation = 'Parolanızı aynı şekilde tekrar girin.';
  }

  return { data, errors };
}
