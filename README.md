# WatchParty

Dostların harada olmasından asılı olmayaraq eyni filmi eyni saniyədə izlədiyi otaq. Otaq açırsan, linki göndərirsən, hamı zala daxil olur və film hamıda eyni anda oynayır. Səsli və görüntülü söhbət, mesajlar, reaksiyalar və sorğular da elə orada olur.

## Funksiyalar

### Birlikdə izləmək
- Mənbələr: YouTube, Vimeo, Twitch, SoundCloud, birbaşa video linkləri (MP4, WebM), HLS axınları (`.m3u8`), ekran paylaşımı, həmçinin genişlənmə ilə Netflix və istənilən sayt (aşağıda). Kompüterdəki fayl üçün hər kəs eyni filmin öz nüsxəsini seçir; fayl ölçüsü fərqlidirsə tətbiq xəbərdarlıq edir.
- Sinxron: hər oyunçu serverin saatına bağlıdır. Kiçik fərqi sürəti bir az dəyişərək hiss etdirmədən bağlayır, böyük fərqdə lazım olan nöqtəyə keçir.
- İrəli-geri çəkəndə hamı yeni nöqtədə dayanır, hər oyunçu yükləyib hazır olanda film hamıda eyni anda yenidən başlayır (ən çox 6 saniyə gözləyir).
- "Hamını gözlə": kiminsə interneti ilişəndə otaq onu gözləyir (ən çox 20 saniyə), sonra hamı birlikdə davam edir.
- Geri sayımla başlatmaq (3, 5, 10 saniyə).
- Altyazı (`.srt`, `.vtt`): hamı üçün və ya yalnız özün üçün; ölçüsü və gecikməsi tənzimlənir.
- Bluetooth qulaqlıqda səs gecikirsə, səs gecikməsi düzəlişi.
- Kino rejimi, tam ekran, şəkil içində şəkil, "ekran işığı" (filmin rəngi zala yayılır).
- Video oynadıla bilməyəndə (ölü link, giriş qadağası) bunu dərhal göstərir: "Yenidən cəhd et" və "Başqa video".

### Zal
- Hər kəs ekranın altındakı sırada öz rəngli yerində oturur; boş yerə klikləmək dəvət pəncərəsini açır.
- Səsli və görüntülü söhbət (WebRTC). Danışanı tanıyır, dostun danışanda film səsi avtomatik azalır. Hər adamın səsi ayrıca tənzimlənir, hamını birdən susdurmaq olar.
- 8 reaksiya: göndərənin yerindən yuxarı qalxır. Uçan mesajlar ekranın üstündən keçir.
- Anlar: filmin vacib anını qeydlə yadda saxlamaq. Zaman xəttində anlar və reaksiyaların sıxlıq xətti görünür.
- Otaq statistikası və ən çox reaksiya alan an; ora bir kliklə keçmək olur.

### Söhbət
- Cavab vermək, redaktə etmək, silmək, sancmaq, mesaja reaksiya, `@ad` ilə müraciət.
- Mesajdakı film vaxtı (məsələn `12:34`) klik olunan linkə çevrilir; hər mesajın yanında filmin hansı anında yazıldığı görünür.
- Video linki kart kimi açılır: "Növbəyə əlavə et" və "İndi oynat".
- Əmrlər: `/poll`, `/roll`, `/me`, `/skip`, `/moment`, `/countdown`.
- Yavaş rejim, "yazır..." göstəricisi, brauzer bildirişləri.

### Növbə və sorğular
- Növbə: səsvermə ilə sıralama, sürüşdürərək yerini dəyişmək (host və köməkçilər), qarışdırmaq, tarixçə, YouTube playlistini idxal etmək, YouTube axtarışı (`YOUTUBE_API_KEY` lazımdır).
- Sorğular: bir və ya bir neçə seçimli, nəticələr canlı yenilənir.

### Otaq və rollar
- Ana səhifədə görünən açıq otaq və ya yalnız linki olanlar üçün otaq, parol, otağı yeni gələnlərə bağlamaq, maksimum izləyici sayı.
- Host, köməkçi host və izləyici. İcazələr: pleyeri, növbəni və söhbəti kim idarə edir.
- Otaqdan çıxarmaq, qadağan etmək, hostluğu ötürmək.
- QR kodlu dəvət bileti və paylaşma düyməsi.

### Digər
- Dillər: Azərbaycan, ingilis, türk, rus.
- Telefona tətbiq kimi quraşdırıla bilir (PWA).
- Bağlantı qopanda avtomatik yenidən qoşulur; eyni yer başqa tabda açılanda "Burada davam et" təklif edir.
- Klaviatura qısayolları (aşağıda).

## Netflix və başqa saytlar

Netflix filmi başqa sayta yerləşdirməyə icazə vermir, ona görə hər kəs filmi öz hesabında, öz tabında açır. Tabları WatchParty genişlənməsi birləşdirir (kompüterdə: Chrome, Edge, Brave, Opera).

- Otağa Netflix linki atılır, ən yaxşısı pleyerdəki `netflix.com/watch/…` ünvanıdır. Ekranda "Netflix-də aç" düyməsi çıxır və film otağın yanındakı tabda açılır.
- Oynatma, fasilə və irəli çəkmə hamıda eyni anda olur. Bunu filmin öz tabında da etmək olar; pleyeri idarə etməyə icazəsi olmayanın etdiyini otaq geri qaytarır.
- Növbəti seriyaya keçəndə otaq hamını ora aparır. Mesajlar və reaksiyalar filmin üstündə görünür.
- Başqa saytlar da eyni cür işləyir: istənilən səhifənin linkini otağa at. Netflix-dən başqa saytda genişlənmə ilk dəfə icazə istəyir: filmin tabında WatchParty ikonuna klikləyib "Bu tabı qoş" basmaq kifayətdir (və ya bir dəfəlik "Bütün saytlarda icazə ver").

Quraşdırmaq: saytda "Netflix ilə izlə" səhifəsini (`/extension`) aç, ZIP-i yüklə, qovluğa çıxart, `chrome://extensions` səhifəsində "Developer mode"-u yandır və "Load unpacked" ilə həmin qovluğu seç.

- ZIP-i backend yükləmə anında hazırlayır və manifestə yalnız faylın yükləndiyi ünvanı (üstəgəl `localhost`) yazır, ona görə genişlənmə başqa saytlarla danışmır. Sayta öz domenini qoşsan, genişlənməni yeni ünvandan yenidən yükləmək lazımdır.
- Genişlənmənin kodu `extension/` qovluğundadır. Dəyişiklikdən sonra `extension/manifest.json`-da `version`-u artır: sayt köhnə versiyanı görəndə yenisini yükləməyi təklif edir. Quraşdırılmış genişlənmə özü yenilənmir; yeni ZIP-i yükləyib köhnə qovluğu əvəz etmək və genişlənmələr səhifəsində yeniləmə düyməsini basmaq lazımdır.
- Lokal yoxlamaq üçün `extension/` qovluğunu birbaşa "Load unpacked" ilə yükləmək olar: o, `localhost`-da işləyir.

## İşə salmaq

Node.js 22 və ya daha yeni versiya lazımdır.

```bash
cd backend && npm install && npm run dev     # http://localhost:4000
cd frontend && npm install && npm run dev    # http://localhost:5173
```

Brauzerdə http://localhost:5173 ünvanını aç. Vite `/api` və `/socket.io` sorğularını backend-ə özü ötürür, əlavə ayar lazım deyil.

Eyni Wi-Fi şəbəkəsindəki telefondan yoxlamaq üçün frontend-i `npm run dev -- --host` ilə işə sal. Mikrofon və kamera yalnız HTTPS ünvanda və ya `localhost`-da işləyir, ona görə telefonda səsli söhbəti yoxlamaq üçün HTTPS lazımdır.

### Production

Hər şey bir portdan verilir:

```bash
cd frontend && npm run build
cd ../backend && npm run build
```

`backend/.env` faylına `STATIC_DIR=../frontend/dist` yaz və backend-i `npm start` ilə işə sal. Tətbiq http://localhost:4000 ünvanında açılacaq.

## Ayarlar

`backend/.env` (nümunə: `backend/.env.example`):

| Dəyişən | Nə üçündür | Susmaya görə |
| --- | --- | --- |
| `PORT` | Backend portu | `4000` |
| `CLIENT_ORIGIN` | Frontend başqa domendə işləyirsə, icazə verilən ünvanlar (vergüllə) | `http://localhost:5173` |
| `DATA_FILE` | Otaqların saxlandığı fayl | `data/rooms.json` |
| `ROOM_TTL_HOURS` | Boş otaq neçə saatdan sonra silinir | `72` |
| `YOUTUBE_API_KEY` | Növbədə YouTube axtarışı | boş (axtarış görünmür) |
| `ICE_SERVERS` | Səsli və görüntülü söhbət üçün STUN/TURN serverləri, JSON siyahısı | Google-un açıq STUN serverləri |
| `STATIC_DIR` | Hazır frontend-i backend-dən vermək | boş |
| `EXTENSION_DIR` | Genişlənmənin faylları (ZIP buradan yığılır) | `../extension` |

`frontend/.env` (nümunə: `frontend/.env.example`):

| Dəyişən | Nə üçündür | Susmaya görə |
| --- | --- | --- |
| `VITE_API_URL` | Frontend backend-dən ayrı yerləşdirilirsə, backend-in ünvanı | boş (eyni ünvan) |
| `BACKEND_URL` | Dev serverin sorğuları ötürdüyü ünvan | `http://localhost:4000` |

## Qeydlər

- Səsli və görüntülü söhbətdə hər kəs hər kəsə birbaşa qoşulur, ona görə kiçik qruplar üçün nəzərdə tutulub: hər yeni adam hamının trafikini artırır.
- Sərt şəbəkələrdə (iş şəbəkələri, bəzi mobil operatorlar) birbaşa bağlantı alınmır; orada `ICE_SERVERS` ilə TURN serveri vermək lazımdır.
- Otaqlar `DATA_FILE`-da saxlanır, server yenidən başlayanda itmir.
- YouTube, Vimeo və Twitch reklamları və girişləri öz pleyerlərində göstərir. Belə pleyer ilişəndə tətbiq klikləri birbaşa pleyerin özünə ötürür.
- Genişlənmə Netflix pleyerinin rəsmi olmayan daxili API-sindən istifadə edir. Netflix onu dəyişsə, `extension/netflix-main.js` faylını yeniləmək lazım ola bilər. Reklamlı Netflix paketində reklam fasilələri sinxronu bir anlıq poza bilər.

## Klaviatura qısayolları

| Düymə | Əməl |
| --- | --- |
| `Space`, `K` | Oynat / fasilə |
| `J`, `L` | 10 saniyə geri / irəli |
| `←`, `→` | 5 saniyə geri / irəli |
| `↑`, `↓` | Səsi artır / azalt |
| `M` | Səsi bağla |
| `F` | Tam ekran |
| `T` | Kino rejimi |
| `C` | Mesaj yazmağa keç |
| `D` | Uçan mesajlar |
| `S` | Altyazını aç / bağla |
| `N` | Növbəti video |
| `1`–`8` | Reaksiyalar |
| `B` | Anı qeyd et |
| `?` | Qısayolların siyahısı |

## Quruluş

```
backend/            Express 5, Socket.IO, Zod
  src/http.ts       REST: otaq yaratmaq, siyahı, önizləmə, axtarış
  src/sockets.ts    otaq hadisələri: sinxron, söhbət, növbə, sorğular, WebRTC siqnalı
  src/logic.ts      otaq qaydaları
  src/media.ts      linkdən mənbəni tanımaq
  src/extension.ts  genişlənməni ZIP kimi vermək (yüklənən ünvan üçün)
  src/store.ts      otaqların yaddaşda və faylda saxlanması
frontend/           React 19, Vite, Tailwind CSS v4, React Router 7, zustand
  src/pages/        ana səhifə, otaq və genişlənmə səhifəsi
  src/stage/        ekran: pleyer, zaman xətti, idarə paneli, üst qatlar
  src/players/      hər mənbə üçün pleyer və sinxron mühərriki (sync.ts)
  src/rtc/          səsli və görüntülü söhbət
  src/components/   zal, söhbət, növbə, sorğular, insanlar
  src/dialogs/      dəvət, profil, ayarlar, otaq məlumatı, qısayollar
  src/i18n/         az, en, tr, ru
  src/lib/extension.ts  səhifə ilə genişlənmə arasında əlaqə
  src/stage/Remote.tsx  Netflix və başqa saytlar üçün ekran
extension/          Chrome genişlənməsi (Manifest V3)
  bridge.js         WatchParty səhifəsi ilə genişlənmə arasında körpü
  background.js     otaq tabını film tabı ilə cütləşdirir, mesajları daşıyır
  player.js         film tabında videonu tapır və idarə edir, vəziyyəti bildirir, üstdəki HUD
  netflix-main.js   Netflix pleyerinin öz API-si (irəli çəkmə üçün)
  popup.*           ikona klikləyəndə açılan pəncərə
```
