// SPDX-License-Identifier: Apache-2.0
// Rushdun ROS kit - Copyright (c) 2026 Hashim Abdul. See NOTICE.
//
// Tests for the parts of the bridge that do not need ROS: SHA-1, base64,
// UTF-8 checks, origin matching, JSON reading, the link-status computation
// and a live WebSocket round trip over a real socket.
//
//   ws_server_test            run the unit and socket tests
//   ws_server_test --serve    run a test server for test/ws-client.mjs
//       [--port N] [--max-queue BYTES] [--sndbuf BYTES] [--capacity BPS]
//       [--origin PATTERN]...

#include <arpa/inet.h>
#include <netinet/in.h>
#include <sys/socket.h>
#include <unistd.h>

#include <atomic>
#include <chrono>
#include <cmath>
#include <csignal>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <iostream>
#include <map>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

#include "rushdun_bridge/json_lite.hpp"
#include "rushdun_bridge/link_stats.hpp"
#include "rushdun_bridge/ws_server.hpp"

#ifndef MSG_NOSIGNAL
#define MSG_NOSIGNAL 0
#endif

using rushdun::Level;

namespace
{

int g_failures = 0;
int g_checks = 0;

#define CHECK(cond) \
  do { \
    ++g_checks; \
    if (!(cond)) { \
      ++g_failures; \
      std::fprintf(stderr, "FAIL %s:%d: %s\n", __FILE__, __LINE__, #cond); \
    } \
  } while (0)

std::string hex(const std::string & s)
{
  static const char * d = "0123456789abcdef";
  std::string out;
  for (unsigned char c : s) {
    out += d[c >> 4];
    out += d[c & 15];
  }
  return out;
}

bool near(double a, double b, double tol) {return std::fabs(a - b) <= tol;}

// ------------------------------------------------------------------ unit tests

void test_crypto()
{
  CHECK(hex(rushdun::sha1("")) == "da39a3ee5e6b4b0d3255bfef95601890afd80709");
  CHECK(hex(rushdun::sha1("abc")) == "a9993e364706816aba3e25717850c26c9cd0d89d");
  CHECK(hex(rushdun::sha1(std::string(1000, 'a'))) == "291e9a6c66994949b57ba5e650361e98fc36b1ba");
  CHECK(rushdun::base64_encode("") == "");
  CHECK(rushdun::base64_encode("f") == "Zg==");
  CHECK(rushdun::base64_encode("fo") == "Zm8=");
  CHECK(rushdun::base64_encode("foo") == "Zm9v");
  CHECK(rushdun::base64_encode("foobar") == "Zm9vYmFy");
  // RFC 6455 section 1.3 example.
  CHECK(rushdun::websocket_accept("dGhlIHNhbXBsZSBub25jZQ==") == "s3pPLMBiTxaQ9kYGzzhZRbK+xOo=");
}

void test_utf8_and_origin()
{
  CHECK(rushdun::valid_utf8("plain ascii"));
  CHECK(rushdun::valid_utf8("caf\xc3\xa9 \xe2\x82\xac \xf0\x9f\x9a\x97"));
  CHECK(!rushdun::valid_utf8("\xc0\xaf"));          // overlong
  CHECK(!rushdun::valid_utf8("\xed\xa0\x80"));      // surrogate
  CHECK(!rushdun::valid_utf8("\xe2\x82"));          // truncated
  CHECK(!rushdun::valid_utf8("\xf4\x90\x80\x80"));  // above U+10FFFF

  CHECK(rushdun::origin_matches("https://rushdun.pages.dev", "https://rushdun.pages.dev"));
  CHECK(rushdun::origin_matches("https://*.rushdun.pages.dev", "https://abc123.rushdun.pages.dev"));
  CHECK(!rushdun::origin_matches("https://*.rushdun.pages.dev", "https://rushdun.pages.dev.evil.io"));
  CHECK(rushdun::origin_matches("http://localhost:*", "http://localhost:8080"));
  CHECK(!rushdun::origin_matches("http://localhost:*", "http://localhost.evil.io"));
  CHECK(!rushdun::origin_matches("https://rushdun.pages.dev", "https://evil.example"));
  CHECK(rushdun::origin_matches("*", "https://anything"));

  const std::string f = rushdun::encode_frame(0x1, std::string(200, 'x'));
  CHECK(f.size() == 204 && static_cast<unsigned char>(f[0]) == 0x81 && f[1] == 126);
  const std::string g = rushdun::encode_frame(0x1, std::string(70000, 'x'));
  CHECK(g.size() == 70010 && f[1] == 126 && g[1] == 127);
}

void test_json()
{
  std::map<std::string, rushdun::JsonValue> m;
  CHECK(rushdun::parse_object(
      R"({"type":"control","steer":-0.25,"throttle":1e-1,"brake":0,"ok":true,)"
      R"("nested":{"a":[1,2,{"b":"}"}]},"s":"a\"b\u00e9"})", m));
  CHECK(m["type"].string == "control");
  CHECK(near(m["steer"].number, -0.25, 1e-12));
  CHECK(near(m["throttle"].number, 0.1, 1e-12));
  CHECK(m["ok"].kind == rushdun::JsonValue::Kind::Bool && m["ok"].boolean);
  CHECK(m["nested"].kind == rushdun::JsonValue::Kind::Object);
  CHECK(m["nested"].raw == R"({"a":[1,2,{"b":"}"}]})");
  CHECK(m["s"].string == "a\"b\xc3\xa9");
  CHECK(!rushdun::parse_object("[1,2]", m));
  CHECK(!rushdun::parse_object("{\"a\":1", m));
  CHECK(!rushdun::parse_object("{\"a\":1} x", m));
  CHECK(!rushdun::parse_object("{\"a\":01}", m));
  CHECK(rushdun::json_quote("a\"b\n\x01") == "\"a\\\"b\\n\\u0001\"");
  CHECK(rushdun::json_number(1.5) == "1.5");
  CHECK(rushdun::json_number(-0.0000001, 3) == "0");
  CHECK(rushdun::json_number(NAN) == "null");
}

void test_compute_link()
{
  rushdun::LinkConfig cfg;  // warn 0.70, alarm 0.90, growth 3

  rushdun::LinkInput in;
  in.window_s = 2.0;
  in.capacity_bps = 1'000'000;  // 1 Mbit/s
  in.demand_bytes = 2 * 50'000;  // 400 kbit/s = 40 %
  in.sent_bytes = in.demand_bytes;
  in.topics = {{"/odom", 2 * 50'000, 60, 0}};
  auto r = compute_link(in, cfg);
  CHECK(r.level == Level::Ok);
  CHECK(near(r.demand_bps, 400'000, 1));
  CHECK(near(r.sent_bps, 400'000, 1));
  CHECK(r.topics.size() == 1 && near(r.topics[0].rate_hz, 30, 1e-9) && r.topics[0].level == Level::Ok);

  in.demand_bytes = 2 * 90'000;  // 720 kbit/s = 72 % -> yellow
  r = compute_link(in, cfg);
  CHECK(r.level == Level::Yellow);
  CHECK(r.reasons.size() == 1 && r.reasons[0] == "demand_near_capacity");

  in.demand_bytes = 2 * 115'000;  // 920 kbit/s = 92 % -> red
  in.topics = {{"/odom", 2 * 115'000, 60, 0}};
  r = compute_link(in, cfg);
  CHECK(r.level == Level::Red && r.reasons[0] == "demand_over_capacity");
  CHECK(r.topics[0].level == Level::Red);

  // Unknown capacity: demand alone never warns.
  in.capacity_bps = 0;
  in.topics.clear();
  r = compute_link(in, cfg);
  CHECK(r.level == Level::Ok && r.capacity_bps == 0);

  // Queue grew three ticks in a row -> yellow.
  in.queue_growth_ticks = 3;
  in.queue_bytes = 300'000;
  r = compute_link(in, cfg);
  CHECK(r.level == Level::Yellow && r.reasons[0] == "queue_growing");
  in.queue_growth_ticks = 2;
  CHECK(compute_link(in, cfg).level == Level::Ok);

  // Any drop in the window -> red, also for that topic.
  in.dropped = 4;
  in.topics = {{"/camera_frame", 1000, 10, 4}, {"/odom", 1000, 60, 0}};
  r = compute_link(in, cfg);
  CHECK(r.level == Level::Red);
  CHECK(r.topics[0].topic == "/camera_frame" && r.topics[0].level == Level::Red);
  CHECK(r.topics[1].level == Level::Ok);

  // Custom thresholds.
  rushdun::LinkConfig strict;
  strict.warn_ratio = 0.5;
  strict.alarm_ratio = 0.6;
  rushdun::LinkInput in2;
  in2.window_s = 1.0;
  in2.capacity_bps = 1000;
  in2.demand_bytes = 70;  // 560 bit/s = 56 %
  CHECK(compute_link(in2, strict).level == Level::Yellow);
  in2.demand_bytes = 80;  // 64 %
  CHECK(compute_link(in2, strict).level == Level::Red);

  // JSON shape.
  const std::string js = rushdun::link_message_json(r, 12.5);
  std::map<std::string, rushdun::JsonValue> m;
  CHECK(rushdun::parse_object(js, m));
  CHECK(m["type"].string == "link");
  CHECK(m["capacity_bps"].kind == rushdun::JsonValue::Kind::Null);
  CHECK(m["level"].string == "red");
  CHECK(m["topics"].kind == rushdun::JsonValue::Kind::Array);
  CHECK(m.count("demand_bps") && m.count("sent_bps") && m.count("queue_bytes") && m.count("dropped"));
}

void test_link_monitor()
{
  rushdun::LinkConfig cfg;
  // A link that takes 100 kB/s (800 kbit/s) while the app asks for 30 Hz x 2 kB.
  {
    rushdun::LinkMonitor mon(0.0);
    for (int i = 0; i < 90; ++i) {  // 3 s at 30 Hz
      const double t = i / 30.0;
      mon.on_demand(t, "/odom", 2000);
      mon.on_sent(t, 2000);
    }
    auto r = mon.tick(3.0, 0, cfg);
    CHECK(r.level == Level::Ok);
    CHECK(near(r.demand_bps, 480'000, 10'000));  // 60 kB/s over the 2 s window
    CHECK(r.topics.size() == 1 && near(r.topics[0].rate_hz, 30, 1));
    CHECK(mon.estimated_capacity_bps() == 0);   // never saturated, so unknown
    CHECK(r.capacity_bps == 0);
  }
  // Slow consumer: demand 200 kB/s, socket takes 100 kB/s, queue grows.
  {
    rushdun::LinkMonitor mon(0.0);
    uint64_t queue = 0;
    rushdun::LinkReport r;
    std::vector<Level> levels;
    for (int s = 0; s < 6; ++s) {
      for (int k = 0; k < 100; ++k) {
        const double t = s + k / 100.0;
        mon.on_demand(t, "/camera_frame", 2000);  // 200 kB/s
        mon.on_sent(t, 1000);                     // 100 kB/s
        queue += 1000;
      }
      r = mon.tick(s + 1.0, queue, cfg);
      levels.push_back(r.level);
    }
    // Ticks 1-2: queue growing but not yet for 3 ticks, capacity unknown.
    CHECK(levels[0] == Level::Ok && levels[1] == Level::Ok);
    // Tick 3: growth streak reaches 3 -> at least yellow; capacity now measured.
    CHECK(levels[2] != Level::Ok);
    CHECK(near(mon.estimated_capacity_bps(), 800'000, 1));
    // Demand 1.6 Mbit/s over a 0.8 Mbit/s capacity -> red.
    CHECK(r.level == Level::Red);
    CHECK(near(r.capacity_bps, 800'000, 1));
    CHECK(near(r.sent_bps, 800'000, 1));
    bool has_over = false, has_growth = false;
    for (const auto & why : r.reasons) {
      has_over |= why == "demand_over_capacity";
      has_growth |= why == "queue_growing";
    }
    CHECK(has_over && has_growth);
  }
  // Drops make the window red, then it clears once the drop leaves the window.
  {
    rushdun::LinkMonitor mon(0.0);
    mon.on_demand(0.5, "/camera_frame", 5000);
    mon.on_dropped(0.6, "/camera_frame", 2);
    auto r = mon.tick(1.0, 0, cfg);
    CHECK(r.level == Level::Red && r.dropped == 2 && r.dropped_total == 2);
    CHECK(r.topics.size() == 1 && r.topics[0].dropped == 2 && r.topics[0].level == Level::Red);
    r = mon.tick(3.0, 0, cfg);
    CHECK(r.level == Level::Ok && r.dropped == 0 && r.dropped_total == 2);
  }
  // A configured capacity overrides the estimate.
  {
    rushdun::LinkConfig fixed;
    fixed.capacity_bps = 100'000;
    rushdun::LinkMonitor mon(0.0);
    for (int i = 0; i < 20; ++i) {mon.on_demand(i * 0.1, "/odom", 500);}  // 40 kbit/s over 2 s
    auto r = mon.tick(2.0, 0, fixed);
    CHECK(r.capacity_bps == 100'000);
    CHECK(r.level == Level::Ok);
    // Window 1..3 s: 10 old + 30 new messages = 20 kB = 80 kbit/s.
    for (int i = 0; i < 30; ++i) {mon.on_demand(2.0 + i * 0.03, "/odom", 500);}
    r = mon.tick(3.0, 0, fixed);
    CHECK(r.level == Level::Yellow);  // 80 kbit/s on 100 kbit/s
  }
}

// ------------------------------------------------------------------ socket test

int connect_to(uint16_t port)
{
  const int fd = ::socket(AF_INET, SOCK_STREAM, 0);
  sockaddr_in a{};
  a.sin_family = AF_INET;
  a.sin_port = htons(port);
  a.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
  if (::connect(fd, reinterpret_cast<sockaddr *>(&a), sizeof(a)) != 0) {
    ::close(fd);
    return -1;
  }
  timeval tv{3, 0};
  setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &tv, sizeof(tv));
  return fd;
}

std::string read_http(int fd)
{
  std::string s;
  char c;
  while (s.find("\r\n\r\n") == std::string::npos && ::recv(fd, &c, 1, 0) == 1) {s += c;}
  return s;
}

void send_masked(int fd, uint8_t op, const std::string & payload)
{
  std::string f;
  f += static_cast<char>(0x80 | op);
  const unsigned char mask[4] = {0x12, 0x34, 0x56, 0x78};
  if (payload.size() < 126) {
    f += static_cast<char>(0x80 | payload.size());
  } else {
    f += static_cast<char>(0x80 | 126);
    f += static_cast<char>(payload.size() >> 8);
    f += static_cast<char>(payload.size() & 0xFF);
  }
  f.append(reinterpret_cast<const char *>(mask), 4);
  for (size_t i = 0; i < payload.size(); ++i) {f += static_cast<char>(payload[i] ^ mask[i % 4]);}
  ::send(fd, f.data(), f.size(), MSG_NOSIGNAL);
}

bool read_exact(int fd, std::string & out, size_t n)
{
  out.clear();
  char buf[4096];
  while (out.size() < n) {
    const ssize_t r = ::recv(fd, buf, std::min(sizeof(buf), n - out.size()), 0);
    if (r <= 0) {return false;}
    out.append(buf, static_cast<size_t>(r));
  }
  return true;
}

bool read_frame(int fd, uint8_t & op, std::string & payload)
{
  std::string h;
  if (!read_exact(fd, h, 2)) {return false;}
  op = static_cast<unsigned char>(h[0]) & 0x0F;
  uint64_t len = static_cast<unsigned char>(h[1]) & 0x7F;
  if (len == 126) {
    if (!read_exact(fd, h, 2)) {return false;}
    len = (uint64_t(static_cast<unsigned char>(h[0])) << 8) | static_cast<unsigned char>(h[1]);
  } else if (len == 127) {
    if (!read_exact(fd, h, 8)) {return false;}
    len = 0;
    for (int i = 0; i < 8; ++i) {len = (len << 8) | static_cast<unsigned char>(h[i]);}
  }
  return read_exact(fd, payload, static_cast<size_t>(len));
}

const char * kHandshake =
  "GET / HTTP/1.1\r\nHost: 127.0.0.1\r\nUpgrade: websocket\r\nConnection: keep-alive, Upgrade\r\n"
  "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n";

void test_socket()
{
  rushdun::WsServer::Options opt;
  opt.port = 0;  // free port
  opt.allowed_origins = {"https://rushdun.pages.dev", "http://localhost:*"};
  rushdun::WsServer server(opt);
  std::mutex mu;
  std::vector<std::string> received;
  std::atomic<int> opens{0}, closes{0};
  server.on_open = [&](rushdun::WsServer::ClientId id, const std::string &) {
      ++opens;
      server.send(id, R"({"type":"hello","server":"test"})", "", rushdun::WsServer::Delivery::Reliable);
    };
  server.on_message = [&](rushdun::WsServer::ClientId id, const std::string & text) {
      {
        std::lock_guard<std::mutex> lk(mu);
        received.push_back(text);
      }
      server.send(id, text, "/echo", rushdun::WsServer::Delivery::Droppable);
    };
  server.on_close = [&](rushdun::WsServer::ClientId, const std::string &) {++closes;};
  std::string err;
  CHECK(server.start(&err));
  if (!server.running()) {
    std::fprintf(stderr, "server did not start: %s\n", err.c_str());
    return;
  }
  CHECK(server.port() != 0);
  std::printf("socket test: server on 127.0.0.1:%u\n", server.port());

  // Allowed origin: handshake, hello, echo, ping, close.
  {
    const int fd = connect_to(server.port());
    CHECK(fd >= 0);
    const std::string req = std::string(kHandshake) + "Origin: https://rushdun.pages.dev\r\n\r\n";
    ::send(fd, req.data(), req.size(), 0);
    const std::string resp = read_http(fd);
    CHECK(resp.rfind("HTTP/1.1 101", 0) == 0);
    CHECK(resp.find("Sec-WebSocket-Accept: s3pPLMBiTxaQ9kYGzzhZRbK+xOo=") != std::string::npos);
    uint8_t op = 0;
    std::string payload;
    CHECK(read_frame(fd, op, payload) && op == 0x1 && payload.find("\"hello\"") != std::string::npos);

    const std::string big(300, 'z');
    const std::string msg = R"({"type":"state","pad":")" + big + "\"}";
    send_masked(fd, 0x1, msg);
    CHECK(read_frame(fd, op, payload) && op == 0x1 && payload == msg);

    send_masked(fd, 0x9, "hi");
    CHECK(read_frame(fd, op, payload) && op == 0xA && payload == "hi");

    send_masked(fd, 0x8, std::string("\x03\xe8", 2));
    CHECK(read_frame(fd, op, payload) && op == 0x8 && payload.size() >= 2);
    ::close(fd);
  }
  // Unmasked client frame -> protocol error close.
  {
    const int fd = connect_to(server.port());
    const std::string req = std::string(kHandshake) + "\r\n";  // no Origin: allowed by default
    ::send(fd, req.data(), req.size(), 0);
    CHECK(read_http(fd).rfind("HTTP/1.1 101", 0) == 0);
    uint8_t op = 0;
    std::string payload;
    CHECK(read_frame(fd, op, payload) && op == 0x1);  // hello
    const char raw[] = {static_cast<char>(0x81), 0x02, 'h', 'i'};
    ::send(fd, raw, sizeof(raw), 0);
    CHECK(read_frame(fd, op, payload) && op == 0x8 && payload.size() >= 2 &&
      ((static_cast<unsigned char>(payload[0]) << 8) | static_cast<unsigned char>(payload[1])) == 1002);
    ::close(fd);
  }
  // Disallowed origin -> 403.
  {
    const int fd = connect_to(server.port());
    const std::string req = std::string(kHandshake) + "Origin: https://evil.example\r\n\r\n";
    ::send(fd, req.data(), req.size(), 0);
    CHECK(read_http(fd).rfind("HTTP/1.1 403", 0) == 0);
    ::close(fd);
  }
  // Plain HTTP GET -> 200 info text.
  {
    const int fd = connect_to(server.port());
    const std::string req = "GET / HTTP/1.1\r\nHost: x\r\n\r\n";
    ::send(fd, req.data(), req.size(), 0);
    CHECK(read_http(fd).rfind("HTTP/1.1 200", 0) == 0);
    ::close(fd);
  }
  std::this_thread::sleep_for(std::chrono::milliseconds(300));
  CHECK(opens == 2);
  CHECK(closes == 2);
  {
    std::lock_guard<std::mutex> lk(mu);
    CHECK(received.size() == 1);
  }
  server.stop();
}

// ------------------------------------------------------------------ serve mode

std::atomic<bool> g_stop{false};

int serve(int argc, char ** argv)
{
  rushdun::WsServer::Options opt;
  opt.port = 0;
  opt.allowed_origins = {"https://rushdun.pages.dev", "https://*.rushdun.pages.dev",
    "https://rushdun.github.io", "http://localhost", "http://localhost:*",
    "http://127.0.0.1", "http://127.0.0.1:*"};
  bool custom_origins = false;
  rushdun::LinkConfig cfg;
  for (int i = 2; i + 1 < argc; i += 2) {
    const std::string k = argv[i];
    const std::string v = argv[i + 1];
    if (k == "--port") {
      opt.port = static_cast<uint16_t>(std::stoi(v));
    } else if (k == "--max-queue") {
      opt.max_queue_bytes = std::stoul(v);
    } else if (k == "--sndbuf") {
      opt.socket_send_buffer = std::stoul(v);
    } else if (k == "--capacity") {
      cfg.capacity_bps = std::stod(v);
    } else if (k == "--origin") {
      if (!custom_origins) {opt.allowed_origins.clear();}
      custom_origins = true;
      opt.allowed_origins.push_back(v);
    }
  }

  rushdun::WsServer server(opt);
  struct Flood
  {
    double hz = 0;
    size_t bytes = 0;
    double until = 0;
    double next = 0;
  };
  std::mutex mu;
  std::map<rushdun::WsServer::ClientId, Flood> floods;

  server.on_log = [](const std::string & line) {std::fprintf(stderr, "[server] %s\n", line.c_str());};
  server.on_open = [&](rushdun::WsServer::ClientId id, const std::string &) {
      server.send(id, R"({"type":"hello","server":"rushdun_bridge_test","version":1})", "",
        rushdun::WsServer::Delivery::Reliable);
    };
  server.on_close = [&](rushdun::WsServer::ClientId id, const std::string &) {
      std::lock_guard<std::mutex> lk(mu);
      floods.erase(id);
    };
  server.on_message = [&](rushdun::WsServer::ClientId id, const std::string & text) {
      std::map<std::string, rushdun::JsonValue> m;
      if (!rushdun::parse_object(text, m)) {return;}
      const std::string type = m["type"].string;
      if (type == "echo") {
        const std::string data = m.count("data") ? m["data"].raw : "null";
        server.send(id, "{\"type\":\"echo\",\"data\":" + data + "}", "/test/echo",
          rushdun::WsServer::Delivery::Reliable);
      } else if (type == "flood") {
        Flood f;
        f.hz = m["hz"].number;
        f.bytes = static_cast<size_t>(m["bytes"].number);
        f.until = server.now() + m["seconds"].number;
        f.next = server.now();
        std::lock_guard<std::mutex> lk(mu);
        floods[id] = f;
      } else if (type == "quit") {
        g_stop = true;
      }
    };

  std::string err;
  if (!server.start(&err)) {
    std::fprintf(stderr, "cannot start: %s\n", err.c_str());
    return 1;
  }
  std::printf("PORT %u\n", server.port());
  std::fflush(stdout);

  double next_tick = server.now() + 1.0;
  uint64_t seq = 0;
  while (!g_stop) {
    const double t = server.now();
    {
      std::lock_guard<std::mutex> lk(mu);
      for (auto & kv : floods) {
        Flood & f = kv.second;
        while (f.hz > 0 && t < f.until && f.next <= t) {
          f.next += 1.0 / f.hz;
          std::string pad(f.bytes > 64 ? f.bytes - 64 : 0, 'x');
          server.send(kv.first,
            "{\"type\":\"frame\",\"t\":" + rushdun::json_number(t, 3) + ",\"seq\":" +
            std::to_string(seq++) + ",\"pad\":\"" + pad + "\"}",
            "/test/flood", rushdun::WsServer::Delivery::Droppable);
        }
      }
    }
    if (t >= next_tick) {
      next_tick += 1.0;
      for (const auto & cr : server.link_reports(cfg)) {
        server.send(cr.id, rushdun::link_message_json(cr.report, t), "",
          rushdun::WsServer::Delivery::Reliable);
      }
    }
    std::this_thread::sleep_for(std::chrono::milliseconds(1));
  }
  server.stop();
  return 0;
}

}  // namespace

int main(int argc, char ** argv)
{
  std::signal(SIGPIPE, SIG_IGN);
  if (argc > 1 && std::string(argv[1]) == "--serve") {
    std::signal(SIGTERM, [](int) {g_stop = true;});
    std::signal(SIGINT, [](int) {g_stop = true;});
    return serve(argc, argv);
  }
  test_crypto();
  test_utf8_and_origin();
  test_json();
  test_compute_link();
  test_link_monitor();
  test_socket();
  std::printf("%d checks, %d failures\n", g_checks, g_failures);
  return g_failures == 0 ? 0 : 1;
}
