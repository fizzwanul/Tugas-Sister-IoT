/*
 * Smart Egg Incubator - End Device (NodeMCU ESP8266 + DHT22 + LED)
 * Kelompok 5 - Sistem Tertanam & IoT (FTI Universitas Andalas)
 * Anggota:
 *   - Fatia Azzahra          (2411513014)
 *   - Hafizh Ikhwanul Muslim (2411512022)
 *   - Fadlan Avicenna Anwary (2311513022)
 */
//vvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvv
#include <ESP8266WiFi.h>
#include <PubSubClient.h>
#include <DHT.h>

// 1. Konfigurasi Wi-Fi (ESP8266 hanya mendukung Wi-Fi 2,4 GHz)
const char* ssid = "A";
const char* password = "22222222";

// 2. Broker MQTT publik gratis
const char* mqtt_server = "broker.emqx.io";
const char* mqtt_topic_dht = "unand/iot/kelompok5/dht";
const char* mqtt_topic_led = "unand/iot/kelompok5/led";
//^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^

WiFiClient espClient;
PubSubClient client(espClient);

//vvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvv
#define DHTPIN 4       // Pin D2 (GPIO 4) untuk DATA sensor DHT
#define DHTTYPE DHT22  // Ganti ke DHT11 jika memakai DHT11
#define LED_PIN 14     // Pin D5 (GPIO 14) untuk 1 LED luar (lewat resistor ke GND)


DHT dht(DHTPIN, DHTTYPE);
const float BATAS_SUHU = 30.0;
bool ledNyala = false;
//^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^

//vvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvv
void setLed(bool nyala) {
  ledNyala = nyala;
  // LED luar dengan anoda ke GPIO (lewat resistor) dan katoda ke GND: HIGH = nyala, LOW = mati
  digitalWrite(LED_PIN, ledNyala ? HIGH : LOW);
}

void callback(char* topic, byte* payload, unsigned int length) {
  String pesan = "";
  for (unsigned int i = 0; i < length; i++) {
    pesan += (char)payload[i];
  }
  pesan.trim();
  pesan.toUpperCase();

  if (String(topic) == mqtt_topic_led) {
    if (pesan == "ON" || pesan == "1") {
      setLed(true);
      Serial.println("LED luar dinyalakan via MQTT");
    } else if (pesan == "OFF" || pesan == "0") {
      setLed(false);
      Serial.println("LED luar dimatikan via MQTT");
    }
  }
}
//^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^

//vvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvv
void setup() {
  Serial.begin(115200);
  pinMode(LED_PIN, OUTPUT);
  setLed(false);
  dht.begin();

  WiFi.begin(ssid, password);
  Serial.print("Menghubungkan ke Wi-Fi");
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
  }
  Serial.println("\nWiFi Terhubung! IP: " + WiFi.localIP().toString());

  client.setServer(mqtt_server, 1883);
  client.setCallback(callback);
}

void reconnect() {
  while (!client.connected()) {
    String clientId = "ESP8266_Kelompok5_" + String(random(0xffff), HEX);
    if (client.connect(clientId.c_str())) {
      Serial.println("Terhubung ke MQTT Broker!");
      client.subscribe(mqtt_topic_led);
    } else {
      delay(2000);
    }
  }
}
//^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^

void loop() {
  if (!client.connected()) {
    reconnect();
  }
  client.loop();

  float suhu = dht.readTemperature();
  float kelembapan = dht.readHumidity();

  if (!isnan(suhu) && !isnan(kelembapan)) {
    // Nyalakan LED luar otomatis jika suhu >= batas
    if (suhu >= BATAS_SUHU) {
      setLed(true);
    } else {
      setLed(false);
    }

    String payload = "{\"suhu\":" + String(suhu, 1) +
                     ",\"kelembapan\":" + String(kelembapan, 1) +
                     ",\"led\":\"" + (ledNyala ? "ON" : "OFF") + "\"}";

    client.publish(mqtt_topic_dht, payload.c_str());
    Serial.println("Kirim via Wi-Fi: " + payload);
  } else {
    Serial.println("Gagal membaca sensor DHT!");
  }

  delay(2000);
}
