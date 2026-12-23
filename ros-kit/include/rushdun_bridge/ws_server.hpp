// SPDX-License-Identifier: Apache-2.0
// Rushdun ROS kit - Copyright (c) 2026 Hashim Abdul. See NOTICE.
//
// Small WebSocket server (RFC 6455) on POSIX sockets, written for the Rushdun
// bridge. Text messages only; fragmented and binary messages are refused.
// It runs its own thread; send() and the stats calls are thread safe. No ROS
// dependency, so it can be built and tested on its own.

#ifndef RUSHDUN_BRIDGE__WS_SERVER_HPP_
#define RUSHDUN_BRIDGE__WS_SERVER_HPP_

#include <atomic>
#include <cstddef>
#include <cstdint>
#include <functional>
#include <map>
#include <memory>
#include <mutex>
#include <string>
#include <thread>
#include <utility>
#include <vector>

#include "rushdun_bridge/link_stats.hpp"

namespace rushdun
{

/// SHA-1 digest (20 bytes) of `data`.
std::string sha1(const std::string & data);
/// Standard base64 with padding.
std::string base64_encode(const std::string & data);
/// Sec-WebSocket-Accept value for a Sec-WebSocket-Key.
std::string websocket_accept(const std::string & key);
/// True if `s` is valid UTF-8 (no overlongs, no surrogates).
bool valid_utf8(const std::string & s);
/// True if `origin` matches `pattern`, where '*' matches any run of characters.
bool origin_matches(const std::string & pattern, const std::string & origin);
/// Encodes one unmasked server frame.
std::string encode_frame(uint8_t opcode, const std::string & payload);

class WsServer
{
public:
  using ClientId = uint64_t;

  struct Options
  {
    std::string host = "127.0.0.1";
    uint16_t port = 8765;                       // 0 picks a free port
    size_t max_clients = 16;
    size_t max_message_bytes = 1 << 20;         // largest accepted incoming message
    size_t max_queue_bytes = 4u << 20;          // drop oldest droppable messages above this
    size_t socket_send_buffer = 0;              // SO_SNDBUF; 0 keeps the system default
    std::vector<std::string> allowed_origins;   // empty: any origin
    bool allow_missing_origin = true;           // clients that send no Origin header
    double ping_interval_s = 15.0;              // 0 disables pings
    double idle_timeout_s = 60.0;               // close if nothing received; 0 disables
  };

  /// Droppable messages (frames) may be discarded, oldest first, when the
  /// send queue is over max_queue_bytes. Reliable messages never are.
  enum class Delivery { Droppable, Reliable };

  struct ClientReport
  {
    ClientId id;
    std::string peer;
    LinkReport report;
  };

  explicit WsServer(Options options);
  ~WsServer();
  WsServer(const WsServer &) = delete;
  WsServer & operator=(const WsServer &) = delete;

  // Callbacks run on the server thread. They may call send().
  std::function<void(ClientId, const std::string & peer)> on_open;
  std::function<void(ClientId, const std::string & text)> on_message;
  std::function<void(ClientId, const std::string & reason)> on_close;
  std::function<void(const std::string & line)> on_log;

  /// Binds and starts the server thread. Returns false and sets `error` on failure.
  bool start(std::string * error = nullptr);
  void stop();
  bool running() const {return running_.load();}
  /// The port actually bound (useful with port 0).
  uint16_t port() const {return bound_port_;}

  /// Queues a text message for one client. `topic` labels it in the link stats.
  void send(ClientId id, const std::string & text, const std::string & topic, Delivery d);
  /// Queues a text message for every open client except `except` (0: none).
  void broadcast(
    const std::string & text, const std::string & topic, Delivery d,
    ClientId except = 0);

  std::vector<ClientId> clients() const;
  size_t client_count() const;

  /// Closes the current stats window of every client and rates it.
  std::vector<ClientReport> link_reports(const LinkConfig & cfg);

  /// Seconds on the server's monotonic clock.
  double now() const;

private:
  struct OutMsg
  {
    std::string wire;
    std::string topic;
    bool droppable;
  };
  struct Conn;

  void loop();
  void wake();
  void accept_clients(std::vector<std::pair<ClientId, std::string>> & opened);
  bool handle_handshake(Conn & c);
  bool handle_frames(Conn & c, std::vector<std::pair<ClientId, std::string>> & messages);
  bool flush(Conn & c);
  void enqueue_locked(Conn & c, std::string wire, const std::string & topic, bool droppable);
  void start_close_locked(Conn & c, uint16_t code, const std::string & reason);
  void log(const std::string & line);

  Options opt_;
  int listen_fd_ = -1;
  int wake_r_ = -1;
  int wake_w_ = -1;
  uint16_t bound_port_ = 0;
  std::atomic<bool> running_{false};
  std::thread thread_;
  mutable std::mutex mu_;
  std::map<ClientId, std::unique_ptr<Conn>> conns_;
  ClientId next_id_ = 1;
  double t0_ = 0.0;
};

}  // namespace rushdun

#endif  // RUSHDUN_BRIDGE__WS_SERVER_HPP_
