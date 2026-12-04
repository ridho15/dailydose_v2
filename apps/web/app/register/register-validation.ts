export type RegisterFieldName = 'displayName' | 'phone' | 'email' | 'password' | 'consent';

export type RegisterValues = {
  displayName: string;
  phone: string;
  email: string;
  password: string;
  consent: boolean;
};

export type RegisterErrors = Partial<Record<RegisterFieldName, string>>;

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;
const indonesianMobilePattern = /^\+628[1-9]\d{7,11}$/u;

export function normalizeRegistrationPhone(value: string): string {
  const compact = value.trim().replace(/[\s().-]/g, '');
  if (compact.startsWith('0')) return `+62${compact.slice(1)}`;
  if (compact.startsWith('62')) return `+${compact}`;
  return compact;
}

export function validateRegisterField(
  name: RegisterFieldName,
  values: RegisterValues,
): string | undefined {
  switch (name) {
    case 'displayName': {
      const displayName = values.displayName.trim();
      if (!displayName) return 'Masukkan nama lengkap Anda.';
      if (displayName.length > 160) return 'Nama lengkap maksimal 160 karakter.';
      return undefined;
    }
    case 'phone': {
      const raw = values.phone.trim();
      if (!raw) return 'Masukkan nomor WhatsApp Anda.';
      const normalized = normalizeRegistrationPhone(raw);
      if (!indonesianMobilePattern.test(normalized))
        return 'Masukkan nomor WhatsApp Indonesia yang valid, diawali 08 atau +62, misalnya 0812 3456 7890.';
      return undefined;
    }
    case 'email':
      if (!values.email.trim()) return 'Masukkan email Anda.';
      if (!emailPattern.test(values.email.trim())) return 'Masukkan alamat email yang valid.';
      if (values.email.trim().length > 254) return 'Email maksimal 254 karakter.';
      return undefined;
    case 'password':
      if (!values.password) return 'Buat password terlebih dahulu.';
      if (values.password.length < 8) return 'Password minimal 8 karakter.';
      if (values.password.length > 128) return 'Password maksimal 128 karakter.';
      return undefined;
    case 'consent':
      if (!values.consent)
        return 'Setujui Syarat & Ketentuan dan Kebijakan Privasi untuk melanjutkan.';
      return undefined;
  }
}

export function validateRegistration(values: RegisterValues): RegisterErrors {
  const fields: RegisterFieldName[] = [
    'displayName',
    'phone',
    'email',
    'password',
    'consent',
  ];
  return Object.fromEntries(
    fields.flatMap((field) => {
      const error = validateRegisterField(field, values);
      return error ? [[field, error]] : [];
    }),
  );
}

export function registrationRequestErrorMessage(
  status?: number,
  code?: string,
  details?: Array<{ field?: string; issue?: string }>,
): string {
  if (code === 'PHONE_ALREADY_REGISTERED') {
    return 'Nomor WhatsApp ini sudah terdaftar. Studio mungkin sudah membuatkan akun untuk Anda, jadi silakan langsung masuk.';
  }
  if (code === 'EMAIL_ALREADY_REGISTERED') {
    return 'Email ini sudah terdaftar. Silakan masuk, atau gunakan email lain.';
  }
  if (code === 'UPLOAD_REJECTED') {
    return 'Gunakan foto JPG, PNG, atau WEBP.';
  }
  if (status === 409) return 'Email atau nomor WhatsApp ini sudah dipakai.';
  if (status === 422) {
    // Pesan rinci dari server tidak dipakai: teks di sini menjadi kunci kamus (lihat lib/kamus/publik.ts).
    if (details?.[0]?.field === 'selfie') return 'Ambil selfie yang jelas untuk melanjutkan.';
    if (details?.[0]?.field === 'consent') return 'Setujui Syarat & Ketentuan dan Kebijakan Privasi untuk melanjutkan.';
    return 'Periksa kembali data Anda lalu coba lagi.';
  }
  return 'Akun Anda belum dapat dibuat saat ini. Silakan coba lagi.';
}
