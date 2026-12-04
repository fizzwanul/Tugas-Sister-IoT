/*
 * Smart Egg Incubator - Raspberry Pi Gateway Simulator (Node.js)
 * Kelompok 5 - Sistem Tertanam & IoT (FTI Universitas Andalas)
 * Anggota:
 *   - Fatia Azzahra          (2411513014)
 *   - Hafizh Ikhwanul Muslim (2411512022)
 *   - Fadlan Avicenna Anwary (2311513022)
 */

'use strict';

const wpi = require('wiring-pi');
const Client = require('azure-iot-device').Client;
const Message = require('azure-iot-device').Message;
const Protocol = require('azure-iot-device-mqtt').Mqtt;

// Primary Connection String Azure IoT Hub (kelompok5projectsisterIoT / raspi-gateaway-kel5)
// Catatan: SharedAccessKey disamarkan demi keamanan kredensial cloud.
const connectionString = 'HostName=kelompok5projectsisterIoT.azure-devices.net;DeviceId=raspi-gateaway-kel5;SharedAccessKey=<DISAMARKAN>';

const LEDPin = 4;
const topicDht = 'unand/iot/kelompok5/dht';
const BATAS_SUHU = 30.0;
const DELAY_SIMULASI_MS = 200; // Simulasi delay pemrosesan pada gateway (ms)

var messageId = 0;
var ledNyala = false;
var client;

function setLedState(nyala) {
  ledNyala = Boolean(nyala);
  wpi.digitalWrite(LEDPin, ledNyala ? 1 : 0);
}

function blinkLED() {
  setLedState(true);
  setTimeout(function () {
    setLedState(false);
  }, 500);
}

function sendToAzure(dataSensor) {
  var waktuMulai = Date.now();
  messageId++;
  var currentMsgId = messageId;

  var suhu = Number(dataSensor.suhu);
  var kelembapan = Number(dataSensor.kelembapan);
  var alertSuhu = !isNaN(suhu) && suhu >= BATAS_SUHU;

  if (alertSuhu) {
    setLedState(true);
  }

  // Simulasi delay pemrosesan gateway sebelum meneruskan ke Azure IoT Hub
  setTimeout(function () {
    var durasiGateway = Date.now() - waktuMulai;

    var payload = JSON.stringify({
      messageId: currentMsgId,
      deviceId: 'GatewayRaspi-Kel5',
      sourceDevice: dataSensor.deviceId || 'esp8266-dht-kel5',
      suhu: suhu,
      kelembapan: kelembapan,
      led: ledNyala ? 'ON' : 'OFF',
      suhu_alert: alertSuhu,
      delay_ms: DELAY_SIMULASI_MS,
      durasi_proses_ms: durasiGateway
    });

    var message = new Message(payload);
    message.properties.add('dhtAlert', alertSuhu ? 'true' : 'false');
    console.log('Terima DHT dari ESP8266 & kirim ke Azure: ' + payload);

    client.sendEvent(message, function (err) {
      var totalDurasi = Date.now() - waktuMulai;
      if (err) {
        console.error('Gagal kirim ke Azure: ' + err.toString());
      } else {
        if (alertSuhu) {
          blinkLED();
        }
        console.log('Message sent to Azure IoT Hub (via MQTT) | Total durasi proses: ' + totalDurasi + ' ms\n');
      }
    });
  }, DELAY_SIMULASI_MS);
}

function onCloudMessage(msg) {
  var perintah = msg.getData().toString().trim().toUpperCase();
  console.log('Pesan diterima dari IoT Hub:', perintah);

  if (perintah === 'ON' || perintah === '1' || perintah === 'LED_ON') {
    setLedState(true);
    console.log('LED simulator dinyalakan (ON)');
  } else if (perintah === 'OFF' || perintah === '0' || perintah === 'LED_OFF') {
    setLedState(false);
    console.log('LED simulator dimatikan (OFF)');
  }

  client.complete(msg, function (err) {
    if (err) {
      console.error('Gagal complete message:', err.toString());
    }
  });
}

function onSetLedMethod(request, response) {
  var payloadStr = String(request.payload || '').trim().toUpperCase();
  if (payloadStr.includes('ON') || payloadStr === '1' || request.payload === true) {
    setLedState(true);
  } else if (payloadStr.includes('OFF') || payloadStr === '0' || request.payload === false) {
    setLedState(false);
  }

  response.send(200, { led: ledNyala ? 'ON' : 'OFF', status: 'OK' }, function (err) {
    if (err) {
      console.error('Gagal mengirim respons Direct Method:', err.toString());
    }
  });
}

// Koneksi MQTT via WebSocket ke broker.emqx.io (port 8084 WSS)
function hubungkanKeESP8266() {
  var ws = new WebSocket('wss://broker.emqx.io:8084/mqtt', 'mqtt');
  ws.binaryType = 'arraybuffer';

  ws.onopen = function () {
    var cid = 'RaspiGW_Kel5_' + Math.floor(Math.random() * 10000);
    var enc = new TextEncoder();
    var cidBytes = enc.encode(cid);

    var connectPkt = new Uint8Array(14 + cidBytes.length);
    connectPkt.set([0x10, 12 + cidBytes.length, 0x00, 0x04, 77, 81, 84, 84, 0x04, 0x02, 0x00, 0x3C, 0x00, cidBytes.length]);
    connectPkt.set(cidBytes, 14);
    ws.send(connectPkt);
  };

  ws.onmessage = function (evt) {
    var buf = new Uint8Array(evt.data);
    var pktType = buf[0] & 0xF0;

    if (pktType === 0x20) {
      console.log('Gateway siap menerima data DHT dari ESP8266 via broker.emqx.io...');
      var enc = new TextEncoder();
      var topBytes = enc.encode(topicDht);
      var subPkt = new Uint8Array(7 + topBytes.length);
      subPkt.set([0x82, 5 + topBytes.length, 0x00, 0x01, 0x00, topBytes.length]);
      subPkt.set(topBytes, 6);
      subPkt[6 + topBytes.length] = 0x00;
      ws.send(subPkt);
    }

    if (pktType === 0x30) {
      var pos = 1;
      var mult = 1, remLen = 0, b;
      do {
        b = buf[pos++];
        remLen += (b & 127) * mult;
        mult *= 128;
      } while ((b & 128) !== 0);

      var topLen = (buf[pos] << 8) | buf[pos + 1];
      var payloadBytes = buf.slice(pos + 2 + topLen);
      var jsonStr = new TextDecoder().decode(payloadBytes);

      try {
        var dataAsli = JSON.parse(jsonStr);
        sendToAzure(dataAsli);
      } catch (e) {
        console.error('Format data DHT tidak valid:', jsonStr);
      }
    }
  };

  ws.onerror = function () {
    console.error('Koneksi WebSocket ke broker.emqx.io terganggu.');
  };
}

wpi.setup('wpi');
wpi.pinMode(LEDPin, wpi.OUTPUT);
setLedState(false);

client = Client.fromConnectionString(connectionString, Protocol);
client.open(function (err) {
  if (err) {
    console.error('[IoT hub Client] Connect error: ' + err.message);
    return;
  }
  console.log('Raspi Simulator terhubung ke Azure IoT Hub!');
  client.on('message', onCloudMessage);
  client.onDeviceMethod('setLed', onSetLedMethod);
  hubungkanKeESP8266();
});
