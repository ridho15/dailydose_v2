import * as fs from 'node:fs';
import * as path from 'node:path';
import * as ts from 'typescript';
import { defaultEmailCopy, type EmailTemplateKey } from '@dailydose/notification-core';
import { EMAIL_TEMPLATE_REGISTRY, TEMPLATE_REGISTRY, kunciKamusTemplate } from '../notifications/notification-template.registry';
import { KAMUS_SERVER } from './kamus-server';

const SRC = path.resolve(__dirname, '..');
const variabel = (teks: string) => [...teks.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

function walk(dir: string, out: string[] = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts')) out.push(full);
  }
  return out;
}

/** Nilai literal string (termasuk 'a' + 'b'); null bila bukan literal. */
function literal(node: ts.Node): string | null {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (ts.isParenthesizedExpression(node)) return literal(node.expression);
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const kiri = literal(node.left);
    const kanan = literal(node.right);
    return kiri !== null && kanan !== null ? kiri + kanan : null;
  }
  return null;
}

/** Semua templat literal yang dipakai kode lewat teks('...') dan terjemahkanServer(bahasa, '...'). */
function templatDiKode(): Array<{ file: string; teks: string }> {
  const hasil: Array<{ file: string; teks: string }> = [];
  for (const file of walk(SRC)) {
    const isi = fs.readFileSync(file, 'utf8');
    if (!/\bteks\(|terjemahkanServer\(/.test(isi)) continue;
    const sumber = ts.createSourceFile(file, isi, ts.ScriptTarget.ES2022, true);
    const kunjungi = (node: ts.Node) => {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
        const nama = node.expression.text;
        const arg = nama === 'teks' ? node.arguments[0] : nama === 'terjemahkanServer' ? node.arguments[1] : undefined;
        const nilai = arg ? literal(arg) : null;
        if (nilai !== null) hasil.push({ file: path.relative(SRC, file), teks: nilai });
      }
      ts.forEachChild(node, kunjungi);
    };
    kunjungi(sumber);
  }
  return hasil;
}

describe('Kamus pesan server', () => {
  it('setiap entri punya en dan zh dengan {variabel} yang sama persis', () => {
    const salah: string[] = [];
    for (const [id, { en, zh }] of Object.entries(KAMUS_SERVER)) {
      if (!en?.trim() || !zh?.trim()) salah.push(`kosong: ${id}`);
      if (JSON.stringify(variabel(en)) !== JSON.stringify(variabel(id))) salah.push(`en beda variabel: ${id}`);
      if (JSON.stringify(variabel(zh)) !== JSON.stringify(variabel(id))) salah.push(`zh beda variabel: ${id}`);
    }
    expect(salah).toEqual([]);
  });

  it('setiap teks("...") dan terjemahkanServer(b, "...") di kode punya entri kamus', () => {
    const dipakai = templatDiKode();
    expect(dipakai.length).toBeGreaterThan(60);
    expect(dipakai.filter((d) => !KAMUS_SERVER[d.teks]).map((d) => `${d.file}: ${d.teks}`)).toEqual([]);
  });

  it('template WhatsApp bawaan dan teks email yang dikirim sudah diterjemahkan', () => {
    for (const key of Object.keys(TEMPLATE_REGISTRY)) expect(KAMUS_SERVER[kunciKamusTemplate(key)]).toBeDefined();
    for (const key of Object.keys(EMAIL_TEMPLATE_REGISTRY)) {
      const { subject, intro } = defaultEmailCopy(key as EmailTemplateKey);
      expect(KAMUS_SERVER[subject]).toBeDefined();
      expect(KAMUS_SERVER[intro]).toBeDefined();
    }
  });
});
