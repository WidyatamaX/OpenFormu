# Matematika Formulasi dan Persamaan Nutrisi

Dokumen ini menjelaskan model Linear Programming (LP), konversi basis, persamaan nutrisi, serta mekanisme penyeimbang lunak yang dipakai mesin hitung OpenFormu di `src/solver/` dan `src/utils/`.

## Notasi

| Simbol                 | Arti                                             |
| ---------------------- | ------------------------------------------------ |
| $i = 1..n$             | indeks bahan pakan aktif                         |
| $k = 1..m$             | indeks kendala nutrien                           |
| $x_i$                  | proporsi bahan $i$ dalam ransum (`0` sampai `1`) |
| $c_i$                  | harga bahan $i$ per kg pada basis model aktif    |
| $a_{ki}$               | kandungan nutrien $k$ pada bahan $i$             |
| $b_k^{min}, b_k^{max}$ | batas bawah dan batas atas nutrien $k$           |
| $L_i, U_i$             | batas inklusi minimum dan maksimum bahan $i$     |

## Model Dasar Biaya Terendah (Least-Cost)

$$
\min_{x} \; Z = \sum_{i=1}^{n} c_i x_i
$$

dengan kendala:

$$
\sum_{i=1}^{n} x_i = 1
$$

$$
b_k^{min} \le \sum_{i=1}^{n} a_{ki} x_i \le b_k^{max} \quad \forall k
$$

$$
L_i \le x_i \le U_i, \quad 0 \le L_i \le U_i \le 1 \quad \forall i
$$

Kandungan nutrien campuran bersifat linear karena seluruh nilai dinyatakan per satuan massa (`%`, `kcal/kg`, `mg/kg`, atau `mEq/kg`).

## Kendala Rasio Nutrien

Rasio seperti Kalsium terhadap Fosfor ($r^{min} \le \frac{\sum a_{pi}x_i}{\sum a_{qi}x_i} \le r^{max}$) diubah ke bentuk linear berikut. Baris lantai penyebut keras $\sum_i a_{qi} x_i \ge 10^{-5}$ ikut dipasang agar solver terhindar dari pembagian `0/0`, pembalikan tanda pada penyebut negatif, dan bentrok toleransi numerik $10^{-6}$:

$$
\sum_i (a_{pi} - r^{min} a_{qi}) x_i \ge 0, \qquad \sum_i (a_{pi} - r^{max} a_{qi}) x_i \le 0, \qquad \sum_i a_{qi} x_i \ge 10^{-5}
$$

## Konversi Basis As-Fed dan Bahan Kering (BK)

Jika formulasi dikerjakan pada basis Bahan Kering (_Dry Matter_), kandungan nutrien dan harga bahan dikonversi lebih dulu dari nilai segar (_As-Fed_) memakai kadar bahan kering ($BK$):

$$
a^{DM} = a^{AF} \cdot \frac{100}{BK}, \qquad c^{DM} = c^{AF} \cdot \frac{100}{BK}
$$

Setelah fraksi berbasis BK ($x_i$) ditemukan, proporsi timbang fisik As-Fed dan biaya batch fisik dihitung kembali agar dimensinya cocok dengan berat karung di gudang:

$$
x_i^{AF} = \frac{x_i / BK_i}{\sum_j x_j / BK_j}, \qquad c_{\text{mix}}^{AF} = \sum_i x_i^{AF} c_i^{AF}, \qquad \text{batchTotalCost} = c_{\text{mix}}^{AF} \cdot B_{\text{batch}}
$$

Saat pengguna memindahkan basis di antarmuka, target kebutuhan ternak ikut dikonversi lewat `convertRequirementToBasis` ([basis.ts](../src/utils/basis.ts)). Bila `config.activeBasis` tidak cocok dengan `requirement.basis`, pra-pemeriksaan menandainya dengan kode `BASIS_MISMATCH`.

## Kelayakan (Infeasibility) dan Toleransi Batas

Model dinyatakan tidak layak (_infeasible_) jika tidak ada vektor $x$ yang memenuhi semua kendala aktif. Sebelum dikirim ke HiGHS, `precheck` memeriksa syarat perlu paling dasar:

- $\max_i a_{ki} \ge b_k^{min}$ dan $\min_i a_{ki} \le b_k^{max}$ pada himpunan bahan aktif
- $\sum_i L_i \le 1 \le \sum_i U_i$

Ketika mode _Toleransi Target_ (relaksasi elastik $\ell_1$) menyala, berlaku beberapa pengaman keras:

- Kendala berprioritas `P1` dan batas atas antinutrisi, toksin, atau batas fisik (`tannin`, `liquid_fat`, `ash`, `moisture`, `aflatoxin`, `mycotoxin`, `mimosin`, `hcn`) dikunci pada `0%` kelonggaran.
- Untuk batas atas non-ANF berprioritas `P2` sampai `P5`, kelonggaran maksimum dibatasi secara global hingga `+2,5%` (dan kembali ketat `0%` saat Mode No Toleransi dipilih).
- Khusus Serat Kasar (`cf`), kelebihan di atas batas atas tetap dibatasi plafon keras $\sum a_{\text{cf},i} x_i \le 1{,}15 \cdot b_{\text{cf}}^{max}$. Bila target tidak mungkin dicapai di bawah ambang tersebut, hasil tetap ditolak sebagai `infeasible`.

## Contoh Verifikasi Manual (2 Bahan)

Misalkan hanya ada dua bahan: Jagung (PK `8,5%`, harga `Rp5.500/kg`) dan Bungkil Kedelai / SBM (PK `44%`, harga `Rp8.200/kg`), dengan target PK tepat `20%`:

$$
8{,}5 x_1 + 44 x_2 = 20,\quad x_1 + x_2 = 1 \Rightarrow x_2 = \frac{11{,}5}{35{,}5} \approx 0{,}3239,\quad x_1 \approx 0{,}6761
$$

Biaya campuran menjadi $5.500 \cdot 0{,}6761 + 8.200 \cdot 0{,}3239 \approx \text{Rp6.374/kg}$. Contoh ini dipakai sebagai acuan uji unit pada `tests/solver-highs.test.ts`.

## Mode Target Tunggal (Pendekatan 1 Angka)

Pada `targetInputMode = "single"`, tiap nutrien aktif dipetakan ke satu angka sasaran $T_k$ lewat `resolveSingleTargetValue`. Solver meminimalkan deviasi $\ell_1$ ($\sum a_{ki} x_i - d_k^+ + d_k^- = T_k$) sambil menjaga kecukupan minimum.

Untuk Serat Kasar (`cf`/SK) pada mode Target Tunggal, solver menerapkan pita serat internal sesuai kelompok ternak (unggas maupun ruminansia) sehingga kandungan serat tidak tertekan terlalu rendah maupun melebar sampai merusak pemenuhan Kalsium dan Fosfor. Jika batas tetap tidak tercapai dalam rentang wajar, status dilaporkan transparan sebagai `near_feasible` atau `infeasible` ([parseResult.ts](../src/solver/parseResult.ts)).

## Penyeimbang Lunak Rubber Band

Pada formulasi _least-cost_ murni, bahan murah kadang mendorong kelebihan protein (misalnya PK naik ke `24%` padahal batas bawah `17%`) atau menjatuhkan serat kasar terlalu jauh dari batas maksimal. Untuk menahan kecenderungan itu tanpa memperketat batas keras, [rubberBand.ts](../src/solver/rubberBand.ts) menambahkan penalti deviasi linear 2-tahap konveks ($0 \le d_k^{(1)} \le \Delta_k$, $d_k^{(2)} \ge 0$, kemiringan $s_1 = 0{,}35 < s_2 = 1{,}10$) pada Mode 1 sampai Mode 4:

$$
\text{Sisi atas (Over):} \quad \sum_{i} a_{ki} x_i - d_{k,\text{over}}^{(1)} - d_{k,\text{over}}^{(2)} \le b_k^{\text{soft,max}}
$$

$$
\text{Sisi bawah (Under, khusus serat max-only):} \quad \sum_{i} a_{ki} x_i + d_{k,\text{under}}^{(1)} + d_{k,\text{under}}^{(2)} \ge b_k^{\text{soft,min}}
$$

Deviasi tiap nutrien dinormalisasi terhadap target acuannya ($r_k = \max(|b_k^{\text{ref}}|, 10^{-3})$, atau lantai `50` untuk `deb`/`dcad`), lalu dikalikan jangkar harga median tertimbang kapasitas inklusi ($P_{\text{anchor}}$). Pendekatan median tertimbang membuat penalti tidak goyah oleh harga premix atau asam amino yang mahal dan tetap konsisten lintas mata uang.

Profil domain dibedakan menurut sifat fisiologis nutrien:

- Energi (`ME`, `TDN`): buffer atas ketat `+4%` (bobot `1,25x`).
- Mineral makro (`Ca` `+8%`, `P`/`AvP` `+10%`, bobot `1,45x`).
- Protein dan asam amino: buffer atas `+10%` sampai `+12%`, tanpa tarikan bawah.
- Serat (`CF`, `NDF`, `ADF`): buffer atas `+12%`; tarikan bawah aktif pada batas _max-only_ untuk ruminansia (`75%`, bobot `1,15x`) dan unggas petelur/itik/puyuh (`55%`, bobot `0,55x`), tetapi dimatikan untuk broiler agar ransum starter rendah serat tidak dipaksa memakai bahan pengisi berserat.
- Kadar air, abu, tanin, lemak cair mixer, ANF, serta batas atas negatif seperti `dcad` close-up dairy `[-150, -50]` mEq/kg dikecualikan dari penalti Rubber Band.

Biaya yang ditampilkan ke pengguna (`costPerKg`, `costPerKgAsFed`, `batchTotalCost`) selalu dihitung murni dari $\sum x_i c_i$. Nilai `rubberBandPenalty` disimpan terpisah dalam satuan ekuivalen `Rp/kg`, sementara biaya acuan tanpa Rubber Band dilaporkan lewat `pureCostPerKg`.

## Persamaan Nutrisi dan Kalkulator Sapi Dinamis

Seluruh persamaan nutrisi di [equations.ts](../src/utils/equations.ts) dijalankan pada basis Bahan Kering dengan batas bawah $\ge 0$:

- **Protein Tercerna Hijauan/Silase** (Knight & Harris, 1966; Hartadi dkk., 1980 Tabel 10): $\text{DP}\% = \max(0,\, 0{,}908 \cdot \text{CP}\% - 3{,}77)$.
- **Digestible Energy** (Crampton dkk., 1957; Swift, 1957): $\text{DE}_{\text{sapi/domba}}(\text{Mcal/kg}) = 0{,}04409 \cdot \text{TDN}\%$.
- **Metabolizable Energy Ruminansia**: $\text{ME}_{\text{regresi}} = \max(0,\, -0{,}45 + 1{,}01 \cdot \text{DE})$ (Moe & Tyrrell, 1976 / Hartadi Tabel 12) dan $\text{ME}_{0,82} = 0{,}82 \cdot \text{DE}$ sebagai masukan polinomial Garrett (1977).
- **Net Energy Sapi Potong** (Garrett, 1977):
  - $\text{NE}_m = \max(0,\, 1{,}115 - 0{,}8971\text{ME} + 0{,}6507\text{ME}^2 - 0{,}1028\text{ME}^3 + 0{,}005725\text{ME}^4)$
  - $\text{NE}_g = \max(0,\, 3{,}178\text{ME} - 0{,}8646\text{ME}^2 + 0{,}1275\text{ME}^3 - 0{,}006787\text{ME}^4 - 3{,}325)$
- **Net Energy Laktasi** (Moe & Tyrrell, 1976): $\text{NE}_l(\text{Mcal/kg}) = \max(0,\, -0{,}12 + 0{,}0245 \cdot \text{TDN}\%)$.
- **ME Babi** (Asplund & Harris, 1969): $\text{ME}(\text{kcal/kg}) = \max(0,\, (0{,}96 - 0{,}00202 \cdot \text{CP}\%) \cdot \text{DE})$.
- **4% Fat-Corrected Milk** (NRC, 1988 Tabel 6-1; Kearl, 1982 Tabel 15): $\text{FCM}(4\%) = 0{,}4 \cdot \text{Susu} + 0{,}15 \cdot \text{Susu} \cdot \text{Lemak}\%$.
- **Keseimbangan Elektrolit**: $\text{dEB} = \frac{\text{Na}}{23{,}0} + \frac{\text{K}}{39{,}1} - \frac{\text{Cl}}{35{,}5}$ dan $\text{DCAD} = \text{dEB} - \frac{2 \cdot \text{S}}{32{,}1}$ (`mEq/kg` dari konsentrasi `mg/kg`).
- **Proksimat BETN**: $\text{BETN} = 100 - (\text{Air} + \text{Abu} + \text{PK} + \text{LK} + \text{SK})$, bernilai `0` untuk mineral atau asam amino murni.

Pada [cattle-requirements.ts](../src/utils/cattle-requirements.ts), kebutuhan Sapi Potong dihitung melalui interpolasi dan ekstrapolasi bilinear Kearl (1982) Tabel 14 (rentang bobot `150-600 kg`, dengan koreksi salah cetak tabel asli pada `BW=300, ADG=1.10`). Sapi Perah mendukung standar Kearl (1982) maupun NRC (1988). Selain energi, protein, dan mineral, kalkulator otomatis menurunkan batas Lemak Kasar (`1,5-6,5%` BK sapi potong; `2,0-6,5%` BK laktasi) dan Serat Kasar (`13-31%` BK) mengikuti kepadatan energi TDN dan fase fisiologis.

## Modul Analisis dan Optimasi Lanjutan

Semua modul lanjutan dijalankan langsung di Web Worker HiGHS WASM tanpa layanan luar:

| Modul                                 | Berkas                                                                                       | Ringkasan Metode                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Minimal IIS dan Prioritas `P1`-`P5`   | [iis.ts](../src/solver/iis.ts)                                                               | Chinneck Deletion Filter mengisolasi himpunan terkecil kendala nutrien, rasio, grup, dan inklusi yang memicu konflik. Skala `P1` (keras) sampai `P5` (paling lunak) memboboti relaksasi elastik dan Mode 5 Chebyshev ($\min D + 10^{-5}\sum c_j x_j$).                                                                                      |
| Sensitivitas Ekonomi dan Tangga Harga | [criticalStepping.ts](../src/solver/criticalStepping.ts)                                     | Mengekstrak _shadow price_ (termasuk nilai terarah $\pm\delta$ saat basis degenerat), _opportunity cost_ bahan `0%`, rentang validitas RHS, rentang harga aman, serta kurva tangga _Buy/No-Buy_ pada _pass_ ekonomi biaya murni.                                                                                                            |
| Objektif Fraksional Biaya/Nutrien     | [solveFormulation.ts](../src/solver/solveFormulation.ts)                                     | Iterasi parametrik Dinkelbach untuk $\min \frac{\sum c_j x_j}{\sum e_j x_j}$ dengan lantai penyebut `1e-4` dan penjaga `FRACTIONAL_DENOMINATOR_ZERO`.                                                                                                                                                                                       |
| Formulasi Stokastik SLP               | [stochastic.ts](../src/solver/stochastic.ts)                                                 | Linearisasi Munford iteratif terhadap varians bahan dan kebutuhan ($\sqrt{\sum (\sigma_{ij} x_j)^2 + \sigma_{b_i}^2 + 10^{-12}}$) memakai kuantil Gaussian $\Phi^{-1}(p)$ atau batas Cantelli $\sqrt{p / (1 - p)}$ dengan redaman $\alpha$.                                                                                                 |
| Multi-Enzim dan Evaluator Rumen       | [enzymes.ts](../src/solver/enzymes.ts), [rumenEvaluator.ts](../src/solver/rumenEvaluator.ts) | Uplift fitase, xilanase, dan protease dibatasi retensi termal, pool substrat (`phytateP` / `substrateNutrientId`), dan plafon sub-aditif $\psi$. Untuk ruminansia, evaluator pasca-solve menghitung `peuNDF240`, estimasi DMI, laju alir `kp`, sintesis protein mikroba (`MCP`), prediksi metana (`eCH4`), dan risiko asidosis.             |
| Saran Bahan Terverifikasi Solver      | [ingredientAdvisor.ts](../src/solver/ingredientAdvisor.ts)                                   | Menilai kandidat non-aktif yang sesuai spesies (memblokir protein hewani untuk ruminansia dan mengecualikan `dl-methionine` dari saran umum), memberi bobot ketersediaan lokal Indonesia, lalu menguji kandidat lewat dua tahap solve HiGHS agar rekomendasi benar-benar masuk (`> 0%`) tanpa memperburuk kelayakan atau melonjakkan biaya. |
