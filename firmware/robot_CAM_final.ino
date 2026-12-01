// ==========================================
// Robot ESP32-CAM - يستقبل الأوامر المشفرة من الـController
// جهاز: ESP32-CAM على /dev/ttyUSB0
// ==========================================
#include <esp_now.h>
#include <WiFi.h>
#include "espnow_lab_keys.h"

// MAC address لجهاز الـController (ESP32-S3 MicroPython) - محدّث 2026-12-01
uint8_t controllerMacAddress[] = {0xDC, 0xDA, 0x0C, 0x55, 0x19, 0xF0};

typedef struct {
  uint32_t counter;
  char command;
} CommandMessage;

uint32_t lastAcceptedCounter = 0;
bool firstMessageReceived = false;

uint32_t rejectedReplayCount = 0;
uint32_t rejectedUnknownSenderCount = 0;
uint32_t acceptedCommandCount = 0;

void executeCommand(char cmd) {
  switch (cmd) {
    case 'F':
      Serial.println("[EXEC] تنفيذ: قدام");
      break;
    case 'B':
      Serial.println("[EXEC] تنفيذ: ورا");
      break;
    case 'L':
      Serial.println("[EXEC] تنفيذ: يسار");
      break;
    case 'R':
      Serial.println("[EXEC] تنفيذ: يمين");
      break;
    case 'S':
      Serial.println("[EXEC] تنفيذ: توقف");
      break;
    default:
      Serial.println("[WARN] أمر غير معروف");
      break;
  }
}

// دالة الاستقبال - متوافقة مع ESP32 Arduino Core 3.x
// التغيير: الباراميتر الأول صار esp_now_recv_info_t* بدل uint8_t* mac_addr
void onDataReceived(const esp_now_recv_info_t *info, const uint8_t *data, int len) {

  // التحقق من هوية المرسل
  if (memcmp(info->src_addr, controllerMacAddress, 6) != 0) {
    rejectedUnknownSenderCount++;
    Serial.println("[SECURITY ALERT] رسالة من مرسل غير معروف - تم الرفض");
    return;
  }

  if (len != sizeof(CommandMessage)) {
    Serial.println("[SECURITY ALERT] حجم رسالة غير متوقع");
    return;
  }

  CommandMessage msg;
  memcpy(&msg, data, sizeof(msg));

  // التحقق من الـ Counter لمنع Replay Attack
  if (firstMessageReceived && msg.counter <= lastAcceptedCounter) {
    rejectedReplayCount++;
    Serial.printf("[SECURITY ALERT] احتمال Replay Attack - counter=%u\n", msg.counter);
    return;
  }

  lastAcceptedCounter = msg.counter;
  firstMessageReceived = true;
  acceptedCommandCount++;

  Serial.printf("[OK] أمر مقبول #%u: %c\n", msg.counter, msg.command);
  executeCommand(msg.command);
}

void setup() {
  Serial.begin(115200);
  delay(1000);
  WiFi.mode(WIFI_STA);

  Serial.print("MAC الخاص بهاد الجهاز (Robot): ");
  Serial.println(WiFi.macAddress());

  if (esp_now_init() != ESP_OK) {
    Serial.println("خطأ: فشل تهيئة ESP-NOW");
    return;
  }

  esp_now_register_recv_cb(onDataReceived);
  esp_now_set_pmk(ESPNOW_PMK);

  esp_now_peer_info_t peerInfo = {};
  memcpy(peerInfo.peer_addr, controllerMacAddress, 6);
  peerInfo.channel = 0;
  peerInfo.encrypt = true;
  memcpy(peerInfo.lmk, ESPNOW_LMK, 16);

  if (esp_now_add_peer(&peerInfo) != ESP_OK) {
    Serial.println("خطأ: فشل إضافة الـController كـ peer");
    return;
  }

  Serial.println("الروبوت جاهز لاستقبال الأوامر المشفرة");
}

void loop() {
  static unsigned long lastReport = 0;
  if (millis() - lastReport > 10000) {
    Serial.printf("[STATS] مقبول: %u | رفض(Replay): %u | رفض(مجهول): %u\n",
                  acceptedCommandCount, rejectedReplayCount, rejectedUnknownSenderCount);
    lastReport = millis();
  }
}
