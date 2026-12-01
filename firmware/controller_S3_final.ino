// ==========================================
// Controller ESP32-S3 - يرسل أوامر مشفرة
// جهاز: ESP32-S3 على /dev/ttyACM0
// ==========================================
#include <esp_now.h>
#include <WiFi.h>
#include "espnow_lab_keys.h"

// MAC address لجهاز الروبوت (ESP32-CAM) - محدّث بالقيمة الحقيقية
uint8_t robotMacAddress[] = {0x78, 0x42, 0x1C, 0x6C, 0xCC, 0xDC};

// هيكل الأمر المرسل - فيه counter لمنع Replay Attack
typedef struct {
  uint32_t counter;
  char command;          // 'F'=قدام, 'B'=ورا, 'L'=يسار, 'R'=يمين, 'S'=توقف
} CommandMessage;

uint32_t messageCounter = 0;

// دالة استجابة الإرسال - متوافقة مع ESP32 Arduino Core 3.x
void onDataSent(const wifi_tx_info_t *tx_info, esp_now_send_status_t status) {
  Serial.print("حالة الإرسال: ");
  Serial.println(status == ESP_NOW_SEND_SUCCESS ? "نجح" : "فشل");
}

void setup() {
  Serial.begin(115200);
  delay(1000);
  WiFi.mode(WIFI_STA);

  Serial.print("MAC الخاص بهاد الجهاز (Controller): ");
  Serial.println(WiFi.macAddress());

  if (esp_now_init() != ESP_OK) {
    Serial.println("خطأ: فشل تهيئة ESP-NOW");
    return;
  }

  esp_now_register_send_cb(onDataSent);
  esp_now_set_pmk(ESPNOW_PMK);

  esp_now_peer_info_t peerInfo = {};
  memcpy(peerInfo.peer_addr, robotMacAddress, 6);
  peerInfo.channel = 0;
  peerInfo.encrypt = true;
  memcpy(peerInfo.lmk, ESPNOW_LMK, 16);

  if (esp_now_add_peer(&peerInfo) != ESP_OK) {
    Serial.println("خطأ: فشل إضافة الروبوت كـ peer");
    return;
  }

  Serial.println("جاهز لإرسال الأوامر المشفرة");
  Serial.println("اكتب حرف وابعته: F/B/L/R/S");
}

void sendCommand(char cmd) {
  CommandMessage msg;
  msg.counter = messageCounter++;
  msg.command = cmd;

  esp_err_t result = esp_now_send(robotMacAddress, (uint8_t *)&msg, sizeof(msg));

  if (result != ESP_OK) {
    Serial.println("خطأ بالإرسال");
  }
}

void loop() {
  if (Serial.available()) {
    char c = Serial.read();
    if (c == 'F' || c == 'B' || c == 'L' || c == 'R' || c == 'S') {
      sendCommand(c);
    }
  }
}
