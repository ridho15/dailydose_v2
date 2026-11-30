import { tr } from './bahasa';
import { KAMUS } from './kamus';

/**
 * `tr()` khusus label hasil peta kode: hanya menerjemahkan teks yang memang kunci kamus. Label yang
 * kebetulan sama dengan terjemahan Inggris kunci lain (mis. "Owner") tetap apa adanya, tidak
 * "dikembalikan" ke kunci Indonesianya.
 */
export const trLabel = (teks: string): string => (teks in KAMUS ? tr(teks) : teks);
