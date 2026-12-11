# depless analyze: tasarım

Tarih: 2026-12-11
Durum: onaylandı, uygulama planı bekliyor

## Amaç

`npx depless analyze` bir Node projesinin her bağımlılığı için şunları raporlar: kodda gerçekte ne kullanıldığı, paketin getirdiği transitive yük, tedarik zinciri riski ve paketin kaldırılıp kaldırılamayacağı ya da koda alınıp alınamayacağı (inline). Model kullanmaz, token harcamaz, hesap gerektirmez.

Bu, depless'in giriş kapısıdır. Sonraki aşamalar (`record`, `gate`: ajanın yazdığı inline kodu kayıtlı davranışa karşı doğrulamak) bu spec'in kapsamı dışındadır.

## Kapsam

Dahil:
- Tek paketli JS/TS projeleri (npm, pnpm, yarn, bun; kurulu `node_modules` üzerinden).
- `dependencies` ve `devDependencies`, ayrı raporlanır.
- Terminal tablosu ve `--json` çıktısı.
- npm registry'den risk sinyalleri; `--offline` ile kapatılabilir.

Hariç (v1):
- Monorepo / workspaces.
- Python ve diğer ekosistemler.
- `@types/*` paketleri (sadece tip içerirler, çalışma zamanı etkileri yok).

## Dağıtım

- TypeScript ile yazılır, npm'de `depless` adıyla yayınlanır, `npx depless analyze` ile çalışır.
- Tek çalışma zamanı bağımlılığı: `oxc-parser`.
- Argümanlar `node:util` `parseArgs`, renkler `node:util` `styleText` ile.

## Mimari

```
src/
  cli.ts       argümanları okur, akışı yönetir
  scan.ts      kaynak dosyaları parse eder → paket başına kullanım
  deps.ts      package.json + node_modules → transitive ağaç, boyut, install script'leri
  registry.ts  npm registry → bakımcı sayısı, son yayın, deprecated
  score.ts     kolaylık puanı ve öneri
  report.ts    terminal tablosu veya --json
```

Akış: `cli` → `scan` ve `deps` paralel → `registry` (`--offline` verilmediyse) → `score` → `report`.

### scan

- Dosyalar: git deposuysa `git ls-files` (`.gitignore`'a uyar), değilse dizin gezilir. `node_modules` ve `dist` hariç tutulur. Uzantılar: `.js .ts .jsx .tsx .mjs .cjs`.
- Her dosya `oxc-parser` ile parse edilir.
- Yakalananlar:
  - `import { a, b } from 'p'`: export `a`, `b`
  - `import p from 'p'`: export `default`
  - `import * as p from 'p'` + `p.x`: export `x`
  - `const { x } = require('p')`: export `x`; `require('p')` değişkene atanıp `.x` ile erişilirse `x`
  - `import('p')`: dinamik import; erişilen alanlar çıkarılamıyorsa belirsiz
  - `import type` / `export type`: sayılmaz
- Alt yol: `p/sub` → paket `p`, export `sub`. Scoped paketler: `@s/p/sub` → paket `@s/p`.
- Node yerleşikleri (`fs`, `node:path` vb.) atlanır.
- Namespace veya require ile alınan nesneye dinamik erişim (`p[key]`) ya da nesnenin bütün olarak başka bir yere aktarılması: paket **belirsiz** olarak işaretlenir.
- Parse edilemeyen dosya atlanır ve sayılır.
- Çıktı: `Map<paket, { exports: Set<string>, ambiguous: boolean, files: Set<string> }>`.

### deps

- Kök `package.json`'dan `dependencies` ve `devDependencies` okunur.
- Her paket için `node_modules/<ad>` çözülür, `realpath` ile symlink'ler (pnpm) açılır.
- Transitive küme: paketin `dependencies` + `optionalDependencies` alanları, her paketin kendi konumundan Node çözümleme kuralıyla (yukarı doğru `node_modules` araması) özyinelemeli gezilir. Gerçek yollar bir kümede tutulur, aynı paket iki kez sayılmaz.
- Boyut: transitive kümedeki paket dizinlerinin toplam disk boyutu. Paketin kendi boyutu ayrıca tutulur.
- Install script'i: transitive kümedeki herhangi bir pakette `preinstall`, `install` veya `postinstall` script'i varsa `script` bayrağı.
- Native: pakette `binding.gyp`, `gypfile: true` veya herhangi bir `.node` dosyası varsa native.
- Ekosistem paketi: kurulu herhangi bir paketin `peerDependencies`'inde bu paket listeleniyorsa.
- `bin` adları: KALDIR kontrolü için toplanır.

### registry

- `https://registry.npmjs.org/<ad>` (scoped adlar URL-encode edilir), eşzamanlılık sınırı 8.
- Okunanlar: `maintainers` sayısı, kurulu sürümün yayın tarihi (`time[<sürüm>]`), kurulu sürümün `deprecated` alanı.
- Paket başına istek hatası: o paketin risk sütunu `?`, analiz devam eder.

### score

Öneri (ilk eşleşen kural uygulanır):

1. **KALDIR**: paket adı şunların hiçbirinde geçmiyor:
   - scan sonucunda (hiç import yok)
   - `package.json` `scripts` metninde (paket adı veya `bin` adlarından biri)
   - kök dizindeki config dosyalarında (düz metin araması: `*.config.*`, `.*rc`, `.*rc.json`, `tsconfig*.json`, `babel.config.*`)
2. **TUT**: native modül veya ekosistem paketi.
3. Kolaylık puanına göre: **INLINE** (puan ≥ 70), **İNCELE** (40 ≤ puan < 70, veya belirsiz kullanım), **TUT** (puan < 40).

Kural 1'de import yok ama ad script'te veya config'te geçiyorsa (örn. `typescript`, eslint eklentileri), paket kural 2–3'e devam eder. Kullanılan export sayısı 0 olarak değerlendirilir.

Kolaylık puanı (0–100):
- Başlangıç 100.
- İlk export hariç, kullanılan her export için −8.
- Paketin kendi boyutu (transitive hariç) her başlayan 100 KB için −10.
- Belirsiz kullanımda puan en fazla 50.
- 0'ın altına düşmez.

Bu kaba bir sezgisel kuraldır. Kodda `ponytail:` notuyla işaretlenir ve gerçek projelerde denendikçe ayarlanır.

Risk bayrakları puana katılmaz, ayrı sütunda gösterilir: `script`, `1-bakımcı`, `eski` (kurulu sürüm 2 yıldan eski), `deprecated`, registry hatasında `?`.

### report

Sıralama: KALDIR, INLINE, İNCELE, TUT. Her grup kendi içinde transitive paket sayısına göre büyükten küçüğe.

Terminal:

```
paket            öneri    kullanım               transitive  boyut    risk
moment           KALDIR   -                      0           4.2 MB
lodash           INLINE   4 (map, pick, …)       0           1.4 MB
axios            İNCELE   1 (default)            9           2.1 MB   1-bakımcı
left-pad         INLINE   1 (default)            0           12 KB    deprecated
react            TUT      3 (useState, …)        2           310 KB

7/31 bağımlılık kaldırılabilir veya inline edilebilir
→ 214 transitive paket, 38 MB daha az.
```

Özet satırındaki transitive sayısı ve boyut, KALDIR ve INLINE paketlerinin transitive kümelerinin birleşimidir, eksi kalan paketlerin de kullandığı ortak paketler. Bu yüzden toplam sadece gerçekten ağaçtan çıkacak paketleri sayar.

`--json`: paket başına bir nesne (`name`, `dev`, `verdict`, `score`, `exports`, `ambiguous`, `transitiveCount`, `size`, `ownSize`, `risk[]`) ve bir `summary` nesnesi.

Dev bağımlılıkları tabloda ad yanında `(dev)` ile işaretlenir.

## CLI

```
depless analyze [dizin]          varsayılan: .
  --json                         makine okunur çıktı
  --offline                      registry sorgusu yok
  --fail-on <remove|inline|none> varsayılan: inline
  --verbose                      parse edilemeyen dosyaları listeler
```

Çıkış kodları:
- 0: başarılı, `--fail-on` eşiği aşılmadı.
- 1: `--fail-on inline` iken KALDIR veya INLINE öneren paket var; `--fail-on remove` iken KALDIR öneren paket var.
- 2: kullanım hatası (`package.json` yok, `node_modules` kurulu değil → "önce npm install çalıştır").

## Hatalar

- `package.json` yok veya `node_modules` yok: açıklayıcı mesaj, çıkış 2.
- Bağımlılık `package.json`'da var ama `node_modules`'ta yok: satırda boyut `?`, risk `kurulu-değil`, öneri puan kurallarına göre (kendi boyutu 0 sayılır).
- Parse edilemeyen dosya: atlanır, sonda "N dosya parse edilemedi" uyarısı; `--verbose` listeler.
- Registry hatası: sadece o paketin risk sütunu `?`.

## Test

- `test/fixture/`: küçük bir proje, `node_modules`'u repoda (gerçek kurulum değil, elle yazılmış `package.json`'lar):
  - kullanılmayan paket → KALDIR
  - 2 export'u kullanılan küçük paket → INLINE
  - namespace + dinamik erişimle kullanılan paket → İNCELE
  - başka bir paketin peer'i olan paket → TUT
  - sadece `package.json` script'inde `bin` adıyla geçen dev paketi → KALDIR değil
  - `.node` dosyası içeren paket → TUT
  - postinstall script'i olan transitive bağımlılık → `script` bayrağı
- `test/analyze.test.ts` (`node:test`): fixture üzerinde `--json --offline` çalıştırır, her paketin önerisini ve bayraklarını beklenenle karşılaştırır.

## Kabul kriteri

- Fixture testi geçer.
- 3 popüler açık kaynak projede çalıştırılır. KALDIR önerilerinin hepsi elle doğrulanır, yanlış pozitif yoktur. Sonuçlar README'nin Results tablosuna girer.
