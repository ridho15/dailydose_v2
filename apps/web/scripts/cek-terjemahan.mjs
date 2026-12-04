#!/usr/bin/env node
/**
 * Pemindai teks tampilan yang belum dibungkus t()/tr() (lihat app/lib/bahasa.tsx).
 *
 *   node scripts/cek-terjemahan.mjs                 ringkasan per berkas (yang masih ada teks mentah)
 *   node scripts/cek-terjemahan.mjs --detail a b    baris-baris teks mentah di berkas/folder a, b
 *   node scripts/cek-terjemahan.mjs --ketat         keluar dengan kode 1 bila masih ada temuan
 *
 * Yang dilaporkan: teks JSX mentah, atribut teks (aria-label, placeholder, title, alt, label, ...)
 * berisi string, dan string di dalam ekspresi JSX ({'...'}, {a ? 'X' : 'Y'}) yang tidak berada di
 * dalam t()/tr(). Tambahkan komentar `i18n-abaikan` di baris yang sengaja tidak diterjemahkan
 * (nama merek, kode, contoh format).
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ts = require('typescript');

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../app');
const args = process.argv.slice(2);
const detail = args.includes('--detail');
const ketat = args.includes('--ketat');
const sasaran = args.filter((a) => !a.startsWith('--')).map((a) => path.resolve(process.cwd(), a));

const ATRIBUT_TEKS = new Set([
  'aria-label', 'aria-description', 'aria-valuetext', 'aria-roledescription', 'placeholder', 'title', 'alt',
  'label', 'description', 'loadingLabel', 'emptyMessage', 'eyebrow', 'ariaLabel', 'helperText', 'hint',
  'confirmLabel', 'cancelLabel', 'subtitle', 'heading', 'caption', 'impact', 'scope', 'actionLabel',
  'emptyTitle', 'emptyDescription', 'tooltip', 'message', 'shortLabel', 'detail', 'note',
]);
const PEMBUNGKUS = new Set(['t', 'tr', 'terjemahkan']);
// Teks tanpa huruf, atau hanya merek/singkatan yang sama di semua bahasa.
const ABAIKAN_TEKS = /^(?:[\s\d.,:;·•\-–—|/\\()[\]{}+×*%#@&!?“”"'’`→←↗↓↑…]*|Daily Dose(?: Pilates)?|WhatsApp|Google|Instagram|TikTok|QRIS|BCA|KlikBCA|QR|PDF|CSV|Excel|OK|WIB|Rp|ID|EN|中文|Super Owner|HR Group|DD|SKU|PIN|OTP|KTP|NIK|URL|API|ID:?)$/u;

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.tsx$/.test(e.name) && !/\.test\.tsx$/.test(e.name)) out.push(p);
  }
  return out;
}

const adaHuruf = (s) => /\p{L}{2,}/u.test(s) && !ABAIKAN_TEKS.test(s.trim());

function dalamPembungkus(node) {
  for (let n = node.parent; n; n = n.parent) {
    if (ts.isCallExpression(n)) {
      const nama = ts.isIdentifier(n.expression) ? n.expression.text : ts.isPropertyAccessExpression(n.expression) ? n.expression.name.text : '';
      if (PEMBUNGKUS.has(nama)) return true;
    }
    if (ts.isJsxAttribute(n) || ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n) || ts.isSourceFile(n)) return false;
  }
  return false;
}

function namaAtribut(attr) {
  return attr.name.getText();
}

function periksa(file) {
  const teks = fs.readFileSync(file, 'utf8');
  const sf = ts.createSourceFile(file, teks, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const baris = teks.split('\n');
  const temuan = [];
  const catat = (node, isi) => {
    const { line } = sf.getLineAndCharacterOfPosition(node.getStart());
    if (/i18n-abaikan/.test(baris[line] ?? '') || /i18n-abaikan/.test(baris[line - 1] ?? '')) return;
    temuan.push({ line: line + 1, isi: isi.trim().replace(/\s+/g, ' ').slice(0, 110) });
  };
  const kunjungi = (node) => {
    if (ts.isJsxText(node)) {
      if (adaHuruf(node.text)) catat(node, node.text);
    } else if (ts.isJsxAttribute(node) && node.initializer) {
      const nama = namaAtribut(node);
      if (ATRIBUT_TEKS.has(nama)) {
        const init = node.initializer;
        if (ts.isStringLiteral(init) && adaHuruf(init.text)) catat(node, `${nama}="${init.text}"`);
      }
      if (nama === 'className' || nama === 'href' || nama === 'key' || nama === 'id' || nama.startsWith('data-')) return;
    } else if (
      (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) &&
      adaHuruf(node.text) &&
      /\s|^[A-Z]/.test(node.text)
    ) {
      // String di dalam ekspresi JSX anak (bukan atribut non-teks), mis. {ok ? 'Tersimpan' : 'Gagal'}.
      let n = node.parent;
      let dalamJsx = false;
      for (; n; n = n.parent) {
        if (ts.isJsxAttribute(n)) {
          dalamJsx = ATRIBUT_TEKS.has(namaAtribut(n));
          break;
        }
        if (ts.isJsxExpression(n)) {
          dalamJsx = ts.isJsxElement(n.parent) || ts.isJsxFragment(n.parent);
          break;
        }
        if (ts.isBinaryExpression(n) && /=|!/.test(n.operatorToken.getText())) break;
        if (ts.isCallExpression(n) || ts.isFunctionLike(n) || ts.isSourceFile(n)) break;
      }
      if (dalamJsx && !dalamPembungkus(node)) catat(node, `'${node.text}'`);
    }
    ts.forEachChild(node, kunjungi);
  };
  kunjungi(sf);
  return temuan;
}

const berkas = walk(ROOT).filter((f) => !sasaran.length || sasaran.some((s) => f === s || f.startsWith(s + path.sep)));
let total = 0;
const ringkas = [];
for (const f of berkas) {
  const t = periksa(f);
  if (!t.length) continue;
  total += t.length;
  ringkas.push([path.relative(ROOT, f), t]);
}
ringkas.sort((a, b) => b[1].length - a[1].length);
for (const [f, t] of ringkas) {
  console.log(`${String(t.length).padStart(4)}  ${f}`);
  if (detail) for (const x of t) console.log(`        ${x.line}: ${x.isi}`);
}
console.log(`\n${total} teks belum diterjemahkan di ${ringkas.length} dari ${berkas.length} berkas.`);
if (ketat && total) process.exit(1);
