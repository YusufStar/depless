# depless analyze: tasarım

Tarih: 2026-12-11
Durum: onaylandı; prototip sonrası güncellendi (aşağıda "Prototipten sonra değişenler")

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
  score.ts     kolaylık puanı, öneri, "adı geçiyor mu" kontrolü
  analyze.ts   hepsini birleştirir → satırlar ve özet
  report.ts    terminal tablosu
```

Akış: `cli` → `analyze` (`scan`, `deps`, `registry` (`--offline` verilmediyse), `score`) → `report` veya JSON.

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
- `bin` adları: REMOVE kontrolü için toplanır.

### registry

- `<registry>/<ad>` (scoped adlarda `/` → `%2F`), eşzamanlılık sınırı 8, istek başına 10 sn zaman aşımı.
- Adres: `npm_config_registry` ortam değişkeni varsa o (npx bunu `.npmrc`'den doldurur), yoksa `https://registry.npmjs.org/`.
- Okunanlar: `maintainers` sayısı, kurulu sürümün yayın tarihi (`time[<sürüm>]`), kurulu sürümün `deprecated` alanı.
- Paket başına istek hatası: o paketin risk sütunu `?`, analiz devam eder.

### score

Öneri (ilk eşleşen kural uygulanır):

1. **KEEP**: kurulu başka bir paket bunu `peerDependencies`'inde listeliyor (react, vue, typescript gibi).
2. Kodda hiç import edilmiyorsa:
   - adı (ya da `bin` adlarından biri, ya da eslint/babel kısa adı) projede geçiyorsa → **KEEP** (import yerine adıyla kullanılan araç veya eklenti)
   - dev bağımlılığıysa → **REVIEW** (dev araçları çoğu zaman gizli kurallarla yüklenir, "kullanılmıyor" iddiası yanlış pozitif riski taşır)
   - değilse → **REMOVE**
3. **KEEP**: paket veya transitive ağacındaki herhangi bir paket native.
4. **REVIEW**: kullanım belirsiz.
5. Kolaylık puanına göre: **INLINE** (≥ 70), **REVIEW** (40–69), **KEEP** (< 40).

"Projede geçiyor" kontrolü: ad, şu metnin içinde tam paket veya komut adı olarak aranır (öncesinde `[\w@.-]`, sonrasında `[\w-]` olmayan bir karakter ya da satır başı/sonu):
- parse edilen bütün kaynak dosyalar (örn. knex config'inde `client: 'pg'`),
- parse edilmeyen ama metin olarak okunan dosyalar: `.vue .svelte .astro .mdx .html .css .scss .sass .less`,
- kök config dosyaları: `*.config.*`, `.*rc`, `.*rc.{json,js,cjs,mjs,yaml,yml}`, `tsconfig*.json`, `babel.config.json`,
- `package.json`, bağımlılık listeleri çıkarılmış hâliyle (scripts, `prettier`, `eslintConfig` gibi alanlar kalır).

Kısa adlar: `eslint-plugin-x`, `eslint-config-x`, `babel-plugin-x`, `babel-preset-x` için `x`; `@s/eslint-plugin` için `@s`; `@s/eslint-plugin-x` için `@s/x`.

Kolaylık puanı (0–100):
- Başlangıç 100.
- İlk export hariç, kullanılan her export için −8.
- Paketin kendi boyutu her başlayan 100 KB için −10, en fazla −40.
- Her transitive paket için −3, en fazla −30.
- Belirsiz kullanımda en fazla 50.
- 0'ın altına düşmez.

Bu kaba bir sezgisel kuraldır. Kodda `ponytail:` notuyla işaretlenir ve gerçek projelerde denendikçe ayarlanır. Bu haliyle INLINE çoğunlukla küçük, az export'u kullanılan "mikro bağımlılıklara" düşer. lodash gibi büyük paketler REVIEW olur.

Risk bayrakları puana katılmaz, ayrı sütunda gösterilir: `install-script`, `1-maintainer`, `stale` (kurulu sürüm 2 yıldan eski), `deprecated`, `not-installed`, registry hatasında `?`.

### report

Sıralama: REMOVE, INLINE, REVIEW, KEEP. Her grup kendi içinde transitive paket sayısına göre büyükten küçüğe.

Çıktı İngilizcedir (hedef kitle global npm kullanıcıları). json-server üzerinde prototipten gerçek çıktı (kısaltılmış):

```
package             verdict  usage                   transitive  size     risk
@tinyhttp/logger    REMOVE   -                       3           697 KB
sirv                INLINE   1 (default)             3           66 KB    1-maintainer
chalk               INLINE   1 (default)             0           43 KB    1-maintainer
@tinyhttp/app       REVIEW   1 (App)                 19          444 KB
typescript (dev)    KEEP     -                       0           22.5 MB

14/21 dependencies can be removed or inlined
→ 27 fewer packages, 1.8 MB less.
```

Özet satırındaki paket sayısı ve boyut: REMOVE ve INLINE paketlerinin kendileri ve transitive kümelerinin birleşimi, eksi kalan paketlerin de kullandığı ortak paketler. Bu yüzden sadece gerçekten ağaçtan çıkacak paketleri sayar.

`--json`: `{ "packages": [...], "summary": {...} }`. Paket nesnesi: `name`, `dev`, `verdict` (`remove|inline|review|keep`), `score`, `exports`, `ambiguous`, `transitiveCount`, `size` (kendisi + transitive), `ownSize`, `risk[]`. Özet: `total`, `removable`, `freedPackages`, `freedBytes`, `unparsed`.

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
- 1: `--fail-on inline` iken REMOVE veya INLINE öneren paket var; `--fail-on remove` iken REMOVE öneren paket var.
- 2: kullanım hatası (`package.json` yok, `node_modules` kurulu değil → "önce npm install çalıştır").

## Hatalar

- `package.json` yok veya `node_modules` yok: açıklayıcı mesaj, çıkış 2.
- Bağımlılık `package.json`'da var ama `node_modules`'ta yok: boyut 0, risk `not-installed`, öneri kurallara göre (kendi boyutu 0 sayılır).
- Parse edilemeyen dosya: atlanır, sonda "N dosya parse edilemedi" uyarısı; `--verbose` listeler.
- Registry hatası: sadece o paketin risk sütunu `?`.

## Test

- `test/fixture/`: `test/make-fixture.sh` ile üretilen ve repoya commit'lenen küçük bir proje. `node_modules`'u gerçek kurulum değil, elle yazılmış `package.json`'lar:
  - kullanılmayan paket → REMOVE
  - 2 export'u kullanılan küçük paket → INLINE
  - namespace + dinamik erişimle kullanılan paket → REVIEW
  - başka bir paketin peer'i olan paket → KEEP
  - sadece `package.json` script'inde `bin` adıyla geçen dev paketi → KEEP
  - kullanılmayan, adı hiçbir yerde geçmeyen dev paketi → REVIEW
  - sadece kaynakta string olarak geçen paket → KEEP
  - sadece `.vue` dosyasında import edilen paket → KEEP
  - `.node` dosyası içeren paket → KEEP
  - postinstall script'i olan transitive bağımlılık → `install-script` bayrağı
  - kurulu olmayan paket → `not-installed`
  - `@types/*` → raporda yok
  - parse edilemeyen dosya → `unparsed: 1`
- `test/scan.test.ts` (`node:test`): import/require/namespace kalıpları.
- `test/analyze.test.ts` (`node:test`): CLI'ı fixture üzerinde `--json --offline` ile çalıştırır, her paketin önerisini, bayraklarını, özeti, tabloyu ve çıkış kodlarını kontrol eder; `parseRegistryDoc`'u sahte bir dokümanla test eder.

## Prototipten sonra değişenler

Plan yazılmadan önce kod scratchpad'de prototiplendi ve json-server üzerinde denendi. Onaylanan tasarımdan farklar:

- Çıktı İngilizce: REMOVE / INLINE / REVIEW / KEEP.
- Peer kontrolü "kullanılmıyor" kontrolünden önce (react-dom, typescript gibi framework'ün yüklediği paketler REMOVE çıkmasın).
- Kullanılmayan dev bağımlılıkları REMOVE değil REVIEW.
- Import edilmeyip sadece adı geçen paketler puanlanmaz, KEEP olur.
- Native kontrolü bütün transitive ağaca yayıldı (oxc-parser gibi binding'i alt pakette olanlar).
- "Adı geçiyor" kontrolü kaynak dosyaları, template/stil dosyalarını ve `package.json`'u da kapsıyor; kelime sınırıyla aranıyor; eslint/babel kısa adları destekleniyor.
- Puan: boyut cezası en fazla −40, transitive cezası eklendi (−3/paket, en fazla −30).
- Orkestrasyon `analyze.ts`'e alındı, `cli.ts` sadece argümanlar ve çıkış kodu.

## Kabul kriteri

- Fixture testi geçer.
- 3 popüler açık kaynak projede çalıştırılır. REMOVE önerilerinin hepsi elle doğrulanır, yanlış pozitif yoktur. Sonuçlar README'nin Results tablosuna girer.
