/*
 * ============================================================
 * PROJECT  : IoT Kontrol Relay 4 Channel + Monitoring DHT11
 * MCU      : ESP32
 * DATABASE : Firebase Realtime Database
 * ============================================================
 * KOMPONEN:
 *  - Relay 4 channel (Active LOW)
 *    - Relay 1 -> GPIO 23
 *    - Relay 2 -> GPIO 19
 *    - Relay 3 -> GPIO 18 (RUSAK - dikunci OFF permanen)
 *    - Relay 4 -> GPIO 5
 *  - Sensor DHT11 -> GPIO 4
 * ============================================================
 * LIBRARY YANG DIBUTUHKAN (install via Library Manager):
 *  - Firebase ESP32 Client by Mobizt
 *  - DHT sensor library by Adafruit
 *  - Adafruit Unified Sensor by Adafruit
 * ============================================================
 * ARSITEKTUR:
 *  - Stream listener untuk /relay dan /mode
 *    ESP32 tidak perlu polling terus - Firebase PUSH perubahan
 *    ke ESP32 secara realtime → response time jauh lebih cepat
 *  - Polling tetap ada sebagai fallback jika stream terputus
 *  - Mode "manual" dihapus - relay bisa dikontrol kapanpun
 *    kecuali saat animasi variasi1/variasi2 berjalan
 * ============================================================
 * CHANGELOG (FIX):
 *  1. Variasi 2 - relay 3 dikunci OFF permanen (hardware rusak)
 *  2. Variasi 1 - index array sequence dijaga agar tidak OOB
 *  3. Stream check - gunakan httpConnected() bukan readStream()
 *     untuk menghindari false restart saat tidak ada data baru
 *  4. Sensor - dikirim dalam 1 JSON update ke /sensor
 * ============================================================
 */

#include <WiFi.h>
#include <FirebaseESP32.h>
#include <DHT.h>

// ============================================================
// KONFIGURASI WiFi
// ============================================================
#define WIFI_SSID       "Sumur Tua"
#define WIFI_PASSWORD   "gula_gulamanis@"

// ============================================================
// KONFIGURASI FIREBASE
// ============================================================
#define DATABASE_URL    "https://fir-iot-zuzu-default-rtdb.asia-southeast1.firebasedatabase.app"
#define DATABASE_SECRET "CoKVUj0GCd3gvr3ks3TC3bA3Xd3BKxA5ZWTbzHet"

// ============================================================
// KONFIGURASI PIN
// ============================================================
#define PIN_RELAY_1  23
#define PIN_RELAY_2  19
#define PIN_RELAY_3  18  // Relay 3 rusak - dikunci HIGH (OFF)
#define PIN_RELAY_4  5
#define PIN_DHT      4
#define DHT_TYPE     DHT11

// ============================================================
// INTERVAL (milliseconds)
// ============================================================
#define INTERVAL_SENSOR    3000  // Kirim sensor setiap 3 detik
#define INTERVAL_CHASE     300   // Kecepatan animasi variasi 1
#define INTERVAL_BLINK     300   // Kecepatan animasi variasi 2
#define INTERVAL_RECONNECT 5000  // Coba reconnect stream tiap 5 detik

// ============================================================
// OBJEK
// ============================================================
DHT dht(PIN_DHT, DHT_TYPE);
FirebaseData fbdo;        // Untuk stream listener
FirebaseData fbdo_write;  // Untuk kirim sensor (terpisah dari stream)
FirebaseAuth auth;
FirebaseConfig config;

// ============================================================
// VARIABEL GLOBAL
// ============================================================
String currentMode     = "off";
unsigned long lastSensorTime   = 0;
unsigned long lastAnimTime     = 0;
unsigned long lastReconnect    = 0;
unsigned long lastStreamCheck  = 0;
bool streamReady       = false;

// ============================================================
// FUNGSI: Cek apakah mode saat ini adalah animasi
// ============================================================
bool isAnimationMode() {
  return (currentMode == "variasi1" || currentMode == "variasi2");
}

// ============================================================
// FUNGSI: Matikan semua relay
// Active LOW -> HIGH = OFF
// ============================================================
void allRelayOff() {
  digitalWrite(PIN_RELAY_1, HIGH);
  digitalWrite(PIN_RELAY_2, HIGH);
  digitalWrite(PIN_RELAY_3, HIGH);  // Relay 3 selalu HIGH (OFF)
  digitalWrite(PIN_RELAY_4, HIGH);
}

// ============================================================
// FUNGSI: Set relay berdasarkan nomor (1-4)
// Active LOW -> LOW = ON, HIGH = OFF
// FIX: Relay 3 dikunci OFF karena hardware rusak
// ============================================================
void setRelay(int num, bool state) {
  int pin;
  switch (num) {
    case 1: pin = PIN_RELAY_1; break;
    case 2: pin = PIN_RELAY_2; break;
    case 3:
      // Relay 3 rusak - abaikan perintah ON, selalu paksa OFF
      digitalWrite(PIN_RELAY_3, HIGH);
      return;
    case 4: pin = PIN_RELAY_4; break;
    default: return;
  }
  digitalWrite(pin, state ? LOW : HIGH);
}

// ============================================================
// FUNGSI: Baca semua relay dari Firebase (1 request JSON)
// Dipakai saat stream baru connect atau reconnect
// ============================================================
void applyRelayFromFirebase() {
  // Baca semua relay dalam 1 request JSON ke path /relay
  if (Firebase.getJSON(fbdo_write, "/relay")) {
    FirebaseJson &json = fbdo_write.jsonObject();
    FirebaseJsonData result;

    // Parse setiap channel dari JSON response
    json.get(result, "ch1");
    if (result.success) setRelay(1, result.boolValue);

    json.get(result, "ch2");
    if (result.success) setRelay(2, result.boolValue);

    // ch3 tetap dipanggil tapi setRelay(3,...) akan selalu OFF
    json.get(result, "ch3");
    if (result.success) setRelay(3, result.boolValue);

    json.get(result, "ch4");
    if (result.success) setRelay(4, result.boolValue);
  }
}

// ============================================================
// CALLBACK: Dipanggil Firebase saat ada perubahan di /
// ============================================================
void streamCallback(StreamData data) {
  String path = data.dataPath();
  String type = data.dataType();

  Serial.println("Stream update - path: " + path + " type: " + type);

  // ── Perubahan di /mode ──────────────────────────────────
  if (path == "/mode" && type == "string") {
    String newMode = data.stringData();
    if (newMode != currentMode) {
      currentMode  = newMode;
      lastAnimTime = 0;
      Serial.println("Mode berganti: " + currentMode);

      // Saat keluar animasi, sinkron relay dari Firebase
      if (!isAnimationMode()) {
        allRelayOff();
        applyRelayFromFirebase();
      }
    }
  }

  // ── Perubahan di /relay (semua channel sekaligus) ───────
  else if (path == "/relay" && type == "json") {
    if (!isAnimationMode()) {
      FirebaseJson json;
      json.setJsonData(data.jsonString());
      FirebaseJsonData result;

      json.get(result, "ch1");
      if (result.success) setRelay(1, result.boolValue);

      json.get(result, "ch2");
      if (result.success) setRelay(2, result.boolValue);

      // ch3 tetap dipanggil tapi setRelay(3,...) akan selalu OFF
      json.get(result, "ch3");
      if (result.success) setRelay(3, result.boolValue);

      json.get(result, "ch4");
      if (result.success) setRelay(4, result.boolValue);
    }
  }

  // ── Perubahan di /relay/chX (satu channel) ──────────────
  else if (path.startsWith("/relay/") && type == "boolean") {
    if (!isAnimationMode()) {
      String ch = path.substring(7);
      bool state = data.boolData();

      if      (ch == "ch1") setRelay(1, state);
      else if (ch == "ch2") setRelay(2, state);
      else if (ch == "ch3") setRelay(3, state);  // akan selalu OFF di setRelay()
      else if (ch == "ch4") setRelay(4, state);

      Serial.println(ch + " -> " + (state ? "ON" : "OFF"));
    }
  }

  // ── Root update (saat pertama connect) ──────────────────
  else if (path == "/" && type == "json") {
    FirebaseJson json;
    json.setJsonData(data.jsonString());
    FirebaseJsonData result;

    json.get(result, "mode");
    if (result.success) {
      currentMode = result.stringValue;
      Serial.println("Mode awal dari stream: " + currentMode);
    }

    if (!isAnimationMode()) {
      applyRelayFromFirebase();
    }
  }
}

// ============================================================
// CALLBACK: Dipanggil saat stream timeout/error
// ============================================================
void streamTimeoutCallback(bool timeout) {
  if (timeout) {
    Serial.println("Stream timeout - akan reconnect...");
    streamReady = false;
  }
}

// ============================================================
// FUNGSI: Start stream listener ke path /
// ============================================================
void startStream() {
  if (!Firebase.beginStream(fbdo, "/")) {
    Serial.println("Gagal start stream: " + fbdo.errorReason());
    streamReady = false;
    return;
  }

  Firebase.setStreamCallback(fbdo, streamCallback, streamTimeoutCallback);
  streamReady = true;
  Serial.println("Stream aktif - listening ke Firebase...");
}

// ============================================================
// FUNGSI: Animasi Variasi 1 - Ping Pong
// Urutan: R1 -> R2 -> R4 -> R2 -> R1 -> dst (R3 dilewati)
// FIX: Index dijaga agar tidak keluar batas array (0-2)
// ============================================================
void runVariasi1() {
  unsigned long now = millis();
  static int pingPongStep  = 0;
  static bool goingForward = true;
  int sequence[] = {1, 2, 4};  // 3 elemen, index 0-2

  if (now - lastAnimTime >= INTERVAL_CHASE) {
    lastAnimTime = now;

    // FIX: Clamp index sebelum akses array
    if (pingPongStep < 0) pingPongStep = 0;
    if (pingPongStep > 2) pingPongStep = 2;

    allRelayOff();
    setRelay(sequence[pingPongStep], true);

    // Update langkah berikutnya
    if (goingForward) {
      pingPongStep++;
      if (pingPongStep >= 3) {
        pingPongStep = 1;   // Balik dari ujung kanan
        goingForward = false;
      }
    } else {
      pingPongStep--;
      if (pingPongStep < 0) {
        pingPongStep = 1;   // Balik dari ujung kiri
        goingForward = true;
      }
    }
  }
}

// ============================================================
// FUNGSI: Animasi Variasi 2 - Alternating Blink
// FIX: Relay 3 dikunci OFF - tidak ikut animasi karena rusak
// Pola: R1+R4 ON <-> R2 ON, bergantian
// ============================================================
void runVariasi2() {
  unsigned long now = millis();
  if (now - lastAnimTime >= INTERVAL_BLINK) {
    lastAnimTime = now;
    static bool toggle = false;
    toggle = !toggle;

    if (toggle) {
      setRelay(1, true);  setRelay(2, false);
      setRelay(3, false); // Relay 3 rusak - selalu OFF
      setRelay(4, false);
    } else {
      setRelay(1, false); setRelay(2, true);
      setRelay(3, false); // Relay 3 rusak - selalu OFF
      setRelay(4, true);
    }
  }
}

// ============================================================
// FUNGSI: Kirim data sensor suhu dan kelembapan ke Firebase
// FIX: Dikirim dalam 1 JSON update ke /sensor (lebih efisien)
// ============================================================
void sendSensorData() {
  // Membaca data suhu dari sensor DHT
  float suhu = dht.readTemperature();

  // Membaca data kelembapan dari sensor DHT
  float kelembapan = dht.readHumidity();

  // Validasi pembacaan sensor
  if (isnan(suhu) || isnan(kelembapan)) {
    Serial.println("ERROR: Gagal membaca sensor DHT11!");
    return;
  }

  // FIX: Kirim suhu dan kelembapan dalam 1 JSON update
  FirebaseJson sensorJson;
  sensorJson.set("suhu", suhu);
  sensorJson.set("kelembapan", kelembapan);

  if (Firebase.setJSON(fbdo_write, "/sensor", sensorJson)) {
    Serial.println("Sensor -> Suhu: " + String(suhu) + " C | Kelembapan: " + String(kelembapan) + " %");
  } else {
    Serial.println("Gagal kirim sensor: " + fbdo_write.errorReason());
  }
}

// ============================================================
// FUNGSI: Koneksi WiFi
// ============================================================
void connectWiFi() {
  Serial.print("Menghubungkan ke WiFi...");
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

  int attempt = 0;
  while (WiFi.status() != WL_CONNECTED && attempt < 20) {
    delay(500);
    Serial.print(".");
    attempt++;
  }

  if (WiFi.status() == WL_CONNECTED) {
    Serial.println("\nWiFi terhubung! IP: " + WiFi.localIP().toString());
  } else {
    Serial.println("\nGagal WiFi. Restart...");
    ESP.restart();
  }
}

// ============================================================
// SETUP
// ============================================================
void setup() {
  Serial.begin(115200);
  Serial.println("\n=== ESP32 IoT Firebase (Stream Mode) ===");

  // Inisialisasi pin relay sebagai OUTPUT
  // Set HIGH dulu agar relay tidak nyala saat boot (active LOW)
  pinMode(PIN_RELAY_1, OUTPUT); digitalWrite(PIN_RELAY_1, HIGH);
  pinMode(PIN_RELAY_2, OUTPUT); digitalWrite(PIN_RELAY_2, HIGH);
  pinMode(PIN_RELAY_3, OUTPUT); digitalWrite(PIN_RELAY_3, HIGH);  // Relay 3 rusak - dikunci OFF
  pinMode(PIN_RELAY_4, OUTPUT); digitalWrite(PIN_RELAY_4, HIGH);

  // Inisialisasi sensor DHT11
  dht.begin();

  // Koneksi WiFi
  connectWiFi();

  // Konfigurasi Firebase
  config.database_url = DATABASE_URL;
  config.signer.tokens.legacy_token = DATABASE_SECRET;

  // Inisialisasi Firebase
  Firebase.begin(&config, &auth);
  Firebase.reconnectWiFi(true);

  // fbdo untuk stream - buffer lebih besar untuk terima JSON
  fbdo.setBSSLBufferSize(2048, 2048);
  fbdo.setResponseSize(2048);

  // fbdo_write untuk kirim sensor - buffer lebih kecil cukup
  fbdo_write.setBSSLBufferSize(1024, 1024);
  fbdo_write.setResponseSize(1024);

  // Tunggu Firebase siap
  Serial.print("Menunggu Firebase...");
  int fbAttempt = 0;
  while (!Firebase.ready() && fbAttempt < 20) {
    Serial.print(".");
    delay(300);
    fbAttempt++;
  }
  Serial.println(Firebase.ready() ? "\nFirebase siap!" : "\nFirebase timeout, lanjut...");

  // Start stream listener
  startStream();

  Serial.println("=== Sistem Siap ===");
}

// ============================================================
// LOOP
// ============================================================
void loop() {
  unsigned long now = millis();

  // Cek koneksi WiFi, reconnect jika terputus
  if (WiFi.status() != WL_CONNECTED) {
    if (now - lastReconnect >= INTERVAL_RECONNECT) {
      lastReconnect = now;
      Serial.println("WiFi terputus, reconnect...");
      WiFi.reconnect();
    }
    return;
  }

  // FIX: Cek stream menggunakan httpConnected() bukan readStream()
  // readStream() return false saat tidak ada data baru (bukan hanya saat mati)
  // sehingga bisa memicu false restart stream yang sebenarnya masih sehat
  if (now - lastStreamCheck >= INTERVAL_RECONNECT) {
    lastStreamCheck = now;
    if (!streamReady || !fbdo.httpConnected()) {
      Serial.println("Stream mati, restart...");
      startStream();
    }
  }

  // Jalankan animasi sesuai mode
  if (currentMode == "variasi1") {
    runVariasi1();
  } else if (currentMode == "variasi2") {
    runVariasi2();
  }

  // Kirim data sensor secara periodik
  if (now - lastSensorTime >= INTERVAL_SENSOR) {
    lastSensorTime = now;
    if (Firebase.ready()) {
      sendSensorData();
    }
  }
}
