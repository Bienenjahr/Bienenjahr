// Fasst Datenbank und Serverfunktionen zu Dateien zusammen, die man im Supabase-Dashboard einfügen kann: node scripts/einrichtung.mjs
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
const dir = 'supabase/migrations'
writeFileSync('einrichtung/1-datenbank.sql', '-- Automatisch erzeugt aus supabase/migrations. Einmal in einem leeren Projekt im SQL-Editor ausführen.\nbegin;\n'
  + readdirSync(dir).filter((f) => f.endsWith('.sql')).sort().map((f) => `\n-- ===== ${f}\n${readFileSync(`${dir}/${f}`, 'utf8')}`).join('\n') + '\ncommit;\n')
const { buildSync } = createRequire(process.env.TOOLS ?? import.meta.url)('esbuild')
for (const [i, name] of ['notify', 'admin-members', 'reminders'].entries()) {
  buildSync({ entryPoints: [`supabase/functions/${name}/index.ts`], bundle: true, format: 'esm', target: 'esnext', charset: 'utf8', external: ['npm:*'], outfile: `einrichtung/${i + 2}-funktion-${name}.ts`,
    banner: { js: `// Automatisch erzeugt aus supabase/functions/${name}. Name der Funktion in Supabase: ${name}` } })
}
