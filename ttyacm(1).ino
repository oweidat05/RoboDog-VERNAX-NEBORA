// ============================================================
// UPLOAD THIS CODE TO:
// ESP32-S3 WITHOUT EXTERNAL ANTENNA
// Role: TEST / DEVELOPMENT CONTROLLER
// Serial port: /dev/ttyACM0
//
// This controller sends the current command every 50 milliseconds.
// 50 milliseconds = 0.05 seconds = 20 packets per second.
// Keep operator_intent.h beside this sketch when compiling a copy.
//
// Do not upload this test code to the final antenna board yet.
// ============================================================

#include <esp_now.h>
#include <WiFi.h>
#include <esp_random.h>
#include <freertos/FreeRTOS.h>
#include <freertos/queue.h>
#include <atomic>
#include "operator_intent.h"

// MAC address of the robot-side ESP32-CAM.
uint8_t robotMacAddress[] = {0x78, 0x42, 0x1C, 0x6C, 0xCC, 0xDC};

// Test LMK encryption key: exactly 16 bytes.
// Replace this test key with a secure random key later.
uint8_t encryptionKey[16] = {
  0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08,
  0x09, 0x0A, 0x0B, 0x0C, 0x0D, 0x0E, 0x0F, 0x10
};

// Test PMK: exactly 16 bytes.
// The Controller and Robot must use the same PMK.
uint8_t primaryMasterKey[16] = {
  0x11, 0x12, 0x13, 0x14, 0x15, 0x16, 0x17, 0x18,
  0x19, 0x1A, 0x1B, 0x1C, 0x1D, 0x1E, 0x1F, 0x20
};


// NEW: verified sessions recover after either board restarts.
// Upload BOTH revised sketches. Old and new packet layouts are incompatible.
// These are still TEST keys and this sketch does not control motors or the camera.
const uint8_t *peerMacAddress = robotMacAddress;

// Session protocol version 2. Both boards MUST use this packet layout.
// The existing encrypted ESP-NOW peer protects every message, including setup.
enum MessageType : uint8_t { HELLO = 1, CHALLENGE, PROOF, READY, CONTROL, ACK };
struct ControlPacket {
  uint32_t format;
  uint32_t counter;           // Increasing number inside this session.
  uint8_t requestId[16];      // Random ID made by the Controller.
  uint8_t sessionId[16];      // Fresh challenge made by the Robot.
  uint8_t version;
  uint8_t type;
  char command;
  uint8_t reserved;
};
static_assert(sizeof(ControlPacket) == 44, "Packet layout must match both boards");
struct ReceivedPacket {
  ControlPacket packet;
  uint32_t receivedAt;
};

const uint32_t packetFormat = 0x52444F47;
const uint32_t sendEveryMs = 50;          // 0.05 seconds = 20 packets/second.
const uint32_t connectionTimeoutMs = 300; // 0.3 seconds, NOT microseconds.
const uint32_t retryEveryMs = 250;        // 0.25 seconds = 4 retries/second.
const uint32_t handshakeTimeoutMs = 2000; // 2 seconds per setup attempt.
const uint32_t showStatusEveryMs = 1000;  // 1 second between status lines.
const int receiveQueueSize = 12;
QueueHandle_t receiveQueue = nullptr;
bool radioReady = false;
uint32_t lastStatusTime = 0;

// Only statistics are shared with Wi-Fi callbacks. Session state lives in loop.
std::atomic<uint32_t> deliveredPacketCount{0};
std::atomic<uint32_t> failedPacketCount{0};
std::atomic<uint32_t> rejectedSenderCount{0};
std::atomic<uint32_t> rejectedSizeCount{0};
std::atomic<uint32_t> droppedPacketCount{0};
uint32_t rejectedFormatCount = 0;
uint32_t rejectedSessionCount = 0;
uint32_t rejectedReplayCount = 0;
uint32_t rejectedCommandCount = 0;
uint32_t stalePacketCount = 0;

// Explicit declarations also help the Arduino sketch preprocessor.
bool isAllowedCommand(char command);
bool sameId(const uint8_t *left, const uint8_t *right);
bool emptyId(const uint8_t *id);
void makeRandomId(uint8_t *id);
bool validFormat(const ControlPacket &packet);
ControlPacket makePacket(uint8_t type, const uint8_t *request, const uint8_t *session);
void sendPacket(const ControlPacket &packet);
void onPacketSent(const wifi_tx_info_t *sendInfo, esp_now_send_status_t status);
void onPacketReceived(const esp_now_recv_info_t *info, const uint8_t *data, int length);
bool startRadio();

bool isAllowedCommand(char command) {
  return command == 'F' || command == 'B' || command == 'L' ||
         command == 'R' || command == 'S';
}
bool sameId(const uint8_t *left, const uint8_t *right) {
  return memcmp(left, right, 16) == 0;
}
bool emptyId(const uint8_t *id) {
  const uint8_t zero[16] = {};
  return sameId(id, zero);
}
void makeRandomId(uint8_t *id) {
  // Wi-Fi is already running, providing entropy to the hardware random source.
  do { esp_fill_random(id, 16); } while (emptyId(id));
}
bool validFormat(const ControlPacket &packet) {
  if (packet.format != packetFormat || packet.version != 2 ||
      packet.reserved != 0 || packet.type < HELLO || packet.type > ACK ||
      emptyId(packet.requestId)) {
    rejectedFormatCount++;
    return false;
  }
  if (packet.type == HELLO ? !emptyId(packet.sessionId) : emptyId(packet.sessionId)) {
    rejectedFormatCount++;
    return false;
  }
  if (packet.type != CONTROL && packet.type != ACK &&
      (packet.counter != 0 || packet.command != 'S')) {
    rejectedFormatCount++;
    return false;
  }
  if ((packet.type == CONTROL || packet.type == ACK) &&
      !isAllowedCommand(packet.command)) {
    rejectedCommandCount++;
    return false;
  }
  return true;
}
ControlPacket makePacket(uint8_t type, const uint8_t *request, const uint8_t *session) {
  ControlPacket packet = {}; // Clear every byte before sending.
  packet.format = packetFormat;
  packet.version = 2;
  packet.type = type;
  packet.command = 'S';
  memcpy(packet.requestId, request, 16);
  if (session != nullptr) memcpy(packet.sessionId, session, 16);
  return packet;
}
void sendPacket(const ControlPacket &packet) {
  if (esp_now_send(peerMacAddress, reinterpret_cast<const uint8_t *>(&packet),
                   sizeof(packet)) != ESP_OK) failedPacketCount++;
}
void onPacketSent(const wifi_tx_info_t *sendInfo, esp_now_send_status_t status) {
  (void)sendInfo;
  if (status == ESP_NOW_SEND_SUCCESS) deliveredPacketCount++;
  else failedPacketCount++;
}
void onPacketReceived(const esp_now_recv_info_t *info, const uint8_t *data, int length) {
  if (info == nullptr || memcmp(info->src_addr, peerMacAddress, 6) != 0) {
    rejectedSenderCount++;
    return;
  }
  if (data == nullptr || length != static_cast<int>(sizeof(ControlPacket))) {
    rejectedSizeCount++;
    return;
  }
  ReceivedPacket received = {};
  received.receivedAt = millis();
  memcpy(&received.packet, data, sizeof(received.packet));
  // This callback runs in the Wi-Fi task. Never print or run actions here.
  if (xQueueSend(receiveQueue, &received, 0) != pdTRUE) droppedPacketCount++;
}
bool startRadio() {
  if (!WiFi.mode(WIFI_STA)) return false;
  Serial.print("Board MAC: ");
  Serial.println(WiFi.macAddress());
  receiveQueue = xQueueCreate(receiveQueueSize, sizeof(ReceivedPacket));
  if (receiveQueue == nullptr || esp_now_init() != ESP_OK) return false;
  if (esp_now_set_pmk(primaryMasterKey) != ESP_OK) return false;
  esp_now_peer_info_t peer = {};
  memcpy(peer.peer_addr, peerMacAddress, 6);
  peer.channel = 0; // Preserve the working radio channel configuration.
  peer.ifidx = WIFI_IF_STA;
  peer.encrypt = true;
  memcpy(peer.lmk, encryptionKey, 16);
  if (esp_now_add_peer(&peer) != ESP_OK) return false;
  if (esp_now_register_send_cb(onPacketSent) != ESP_OK) return false;
  if (esp_now_register_recv_cb(onPacketReceived) != ESP_OK) return false;
  return true;
}

// ===== CONTROLLER: session setup and ordinary control =====
enum ConnectionStep { WAIT_CHALLENGE, WAIT_READY, CONNECTED };
ConnectionStep connectionStep = WAIT_CHALLENGE;
uint8_t requestId[16] = {};
uint8_t sessionId[16] = {};
uint32_t messageCounter = 0;
uint32_t lastAckCounter = 0;
uint32_t lastAckTime = 0;
uint32_t lastSendTime = 0;
uint32_t lastRetryTime = 0;
uint32_t handshakeStartTime = 0;
const uint32_t replyTimeoutMs = 1000; // 1 second without new Robot ACKs.
bool hasRobotAck = false;
bool sendingPaused = false;
OperatorIntent operatorIntent;

void sendHandshake();
void beginNewSession();
void sendCurrentCommand();
void processPacket(const ReceivedPacket &received);
void readCommand();

void sendHandshake() {
  const uint8_t type = connectionStep == WAIT_CHALLENGE ? HELLO : PROOF;
  sendPacket(makePacket(type, requestId,
             connectionStep == WAIT_CHALLENGE ? nullptr : sessionId));
  lastRetryTime = millis();
}
void beginNewSession() {
  operatorIntent.reset(); // Never carry an old movement into a new connection.
  hasRobotAck = false;
  connectionStep = WAIT_CHALLENGE;
  makeRandomId(requestId);
  memset(sessionId, 0, sizeof(sessionId));
  handshakeStartTime = millis();
  Serial.println("[SESSION] Connecting. Movement commands are locked.");
  sendHandshake();
}
bool expireOperatorIntent() {
  if (!operatorIntent.expire(millis())) return false;
  Serial.println("[SAFE] Local input expired. Enter S before a new movement.");
  return true;
}
void sendCurrentCommand() {
  if (sendingPaused || connectionStep != CONNECTED) return;
  // Renew before uint32_t wraps; never accept a counter wrap in one session.
  if (messageCounter == UINT32_MAX) {
    beginNewSession();
    return;
  }
  ControlPacket packet = makePacket(CONTROL, requestId, sessionId);
  packet.counter = ++messageCounter;
  expireOperatorIntent();
  packet.command = operatorIntent.command();
  sendPacket(packet);
  lastSendTime = millis();
}
void processPacket(const ReceivedPacket &received) {
  const ControlPacket &packet = received.packet;
  if (uint32_t(millis() - received.receivedAt) >= connectionTimeoutMs) {
    stalePacketCount++;
    return;
  }
  if (!validFormat(packet)) return;
  if (!sameId(packet.requestId, requestId)) { rejectedSessionCount++; return; }
  if (packet.type == CHALLENGE && connectionStep != CONNECTED) {
    memcpy(sessionId, packet.sessionId, 16);
    connectionStep = WAIT_READY;
    sendHandshake();
    return;
  }
  if (!sameId(packet.sessionId, sessionId)) { rejectedSessionCount++; return; }
  if (packet.type == READY && connectionStep == WAIT_READY) {
    connectionStep = CONNECTED;
    messageCounter = 0; // Reset ONLY after verified setup for this fresh request.
    lastAckCounter = 0;
    hasRobotAck = false;
    lastAckTime = millis();
    operatorIntent.reset();
    Serial.println("[SESSION] Session ready. Sending Stop and waiting for its ACK.");
    sendCurrentCommand();
    return;
  }
  if (packet.type == ACK && connectionStep == CONNECTED) {
    if (packet.counter == 0 || packet.counter <= lastAckCounter ||
        packet.counter > messageCounter) { rejectedReplayCount++; return; }
    // First confirmation must acknowledge Stop before keyboard movement unlocks.
    if (!hasRobotAck && packet.command != 'S') { rejectedCommandCount++; return; }
    lastAckCounter = packet.counter;
    lastAckTime = received.receivedAt;
    if (!hasRobotAck) Serial.println("[SESSION] Robot confirmed Stop. Enter S before a movement command.");
    hasRobotAck = true;
    return;
  }
  // Duplicate READY messages cannot reset an active counter.
  rejectedFormatCount++;
}
void readCommand() {
  if (Serial.available() <= 0) return;
  const char typedCommand = Serial.read();
  if (typedCommand == 'P') {
    sendingPaused = !sendingPaused;
    operatorIntent.reset();
    if (sendingPaused) {
      hasRobotAck = false;
      Serial.println("[TEST] PAUSED. No packets sent. Robot timeout is 300 ms (0.3 seconds).");
    } else {
      Serial.println("[TEST] Resuming through a new session with Stop.");
      beginNewSession();
    }
  } else if (isAllowedCommand(typedCommand)) {
    if (sendingPaused) Serial.println("[TEST] Command ignored because sending is PAUSED.");
    else if (connectionStep != CONNECTED || !hasRobotAck)
      Serial.println("[SAFE] Wait for the Robot to confirm Stop first.");
    else {
      if (operatorIntent.accept(typedCommand, millis())) {
        Serial.print("[INPUT] Current command is now: ");
        Serial.println(operatorIntent.command());
      } else {
        Serial.println("[SAFE] Enter S before a movement command.");
      }
      sendCurrentCommand();
    }
  }
}
void setup() {
  Serial.begin(115200);
  delay(1000); // 1 second for Serial Monitor; never wait for a USB connection.
  radioReady = startRadio();
  if (!radioReady) { Serial.println("[START ERROR] Radio setup failed. Check settings."); return; }
  Serial.println("F=Forward B=Backward L=Left R=Right S=Stop P=Pause/resume");
  Serial.println("Control interval: 50 ms (0.05 seconds). Test keys are still in use.");
  Serial.println("Local motion input expires after 300 ms without a new movement input.");
  beginNewSession();
}
void loop() {
  if (!radioReady) { delay(1); return; }
  // Reply loss triggers a NEW session, never an unsafe counter reset.
  if (!sendingPaused && connectionStep == CONNECTED &&
      uint32_t(millis() - lastAckTime) >= replyTimeoutMs) beginNewSession();
  ReceivedPacket received;
  for (int i = 0; i < receiveQueueSize &&
       xQueueReceive(receiveQueue, &received, 0) == pdTRUE; ++i) {
    if (!sendingPaused) processPacket(received);
  }
  if (expireOperatorIntent()) sendCurrentCommand();
  readCommand();
  const uint32_t currentTime = millis();
  if (!sendingPaused) {
    if (connectionStep != CONNECTED) {
      if (uint32_t(currentTime - handshakeStartTime) >= handshakeTimeoutMs) beginNewSession();
      else if (uint32_t(currentTime - lastRetryTime) >= retryEveryMs) sendHandshake();
    } else if (uint32_t(currentTime - lastSendTime) >= sendEveryMs) sendCurrentCommand();
  }
  if (uint32_t(currentTime - lastStatusTime) >= showStatusEveryMs) {
    Serial.printf("[STATUS] Radio=%s | Command=%c | RobotAck=%u | Delivered=%u | Failed=%u | Sender=%u | Size=%u | Session=%u | Replay=%u | Format=%u | BadCommand=%u | Stale=%u | QueueDrop=%u\n",
      sendingPaused ? "PAUSED" : (connectionStep == CONNECTED && hasRobotAck ? "SENDING" : "CONNECTING"),
      operatorIntent.command(), lastAckCounter, deliveredPacketCount.load(), failedPacketCount.load(),
      rejectedSenderCount.load(), rejectedSizeCount.load(), rejectedSessionCount,
      rejectedReplayCount, rejectedFormatCount, rejectedCommandCount, stalePacketCount,
      droppedPacketCount.load());
    lastStatusTime = currentTime;
  }
}
