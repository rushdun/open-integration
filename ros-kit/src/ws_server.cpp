// SPDX-License-Identifier: Apache-2.0
// Rushdun ROS kit - Copyright (c) 2026 Hashim Abdul. See NOTICE.

#include "rushdun_bridge/ws_server.hpp"

#include <arpa/inet.h>
#include <fcntl.h>
#include <netdb.h>
#include <netinet/in.h>
#include <netinet/tcp.h>
#include <poll.h>
#include <sys/socket.h>
#include <sys/types.h>
#include <unistd.h>

#include <algorithm>
#include <cctype>
#include <cerrno>
#include <chrono>
#include <cstring>
#include <deque>

#ifndef MSG_NOSIGNAL
#define MSG_NOSIGNAL 0  // macOS: SO_NOSIGPIPE is set on each socket instead
#endif

namespace rushdun
{

// ------------------------------------------------------------------ helpers

std::string sha1(const std::string & data)
{
  uint32_t h0 = 0x67452301, h1 = 0xEFCDAB89, h2 = 0x98BADCFE, h3 = 0x10325476, h4 = 0xC3D2E1F0;
  std::string msg = data;
  const uint64_t bit_len = static_cast<uint64_t>(data.size()) * 8;
  msg += static_cast<char>(0x80);
  while (msg.size() % 64 != 56) {msg += '\0';}
  for (int i = 7; i >= 0; --i) {msg += static_cast<char>((bit_len >> (i * 8)) & 0xFF);}

  auto rol = [](uint32_t v, int n) {return (v << n) | (v >> (32 - n));};
  for (size_t off = 0; off < msg.size(); off += 64) {
    uint32_t w[80];
    for (int i = 0; i < 16; ++i) {
      const auto * p = reinterpret_cast<const unsigned char *>(msg.data() + off + i * 4);
      w[i] = (uint32_t(p[0]) << 24) | (uint32_t(p[1]) << 16) | (uint32_t(p[2]) << 8) | p[3];
    }
    for (int i = 16; i < 80; ++i) {w[i] = rol(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);}
    uint32_t a = h0, b = h1, c = h2, d = h3, e = h4;
    for (int i = 0; i < 80; ++i) {
      uint32_t f, k;
      if (i < 20) {
        f = (b & c) | (~b & d);
        k = 0x5A827999;
      } else if (i < 40) {
        f = b ^ c ^ d;
        k = 0x6ED9EBA1;
      } else if (i < 60) {
        f = (b & c) | (b & d) | (c & d);
        k = 0x8F1BBCDC;
      } else {
        f = b ^ c ^ d;
        k = 0xCA62C1D6;
      }
      const uint32_t tmp = rol(a, 5) + f + e + k + w[i];
      e = d;
      d = c;
      c = rol(b, 30);
      b = a;
      a = tmp;
    }
    h0 += a;
    h1 += b;
    h2 += c;
    h3 += d;
    h4 += e;
  }
  std::string out;
  for (uint32_t h : {h0, h1, h2, h3, h4}) {
    for (int i = 3; i >= 0; --i) {out += static_cast<char>((h >> (i * 8)) & 0xFF);}
  }
  return out;
}

std::string base64_encode(const std::string & data)
{
  static const char * tbl = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  std::string out;
  size_t i = 0;
  const auto * p = reinterpret_cast<const unsigned char *>(data.data());
  for (; i + 2 < data.size(); i += 3) {
    const uint32_t v = (uint32_t(p[i]) << 16) | (uint32_t(p[i + 1]) << 8) | p[i + 2];
    out += tbl[(v >> 18) & 63];
    out += tbl[(v >> 12) & 63];
    out += tbl[(v >> 6) & 63];
    out += tbl[v & 63];
  }
  if (i + 1 == data.size()) {
    const uint32_t v = uint32_t(p[i]) << 16;
    out += tbl[(v >> 18) & 63];
    out += tbl[(v >> 12) & 63];
    out += "==";
  } else if (i + 2 == data.size()) {
    const uint32_t v = (uint32_t(p[i]) << 16) | (uint32_t(p[i + 1]) << 8);
    out += tbl[(v >> 18) & 63];
    out += tbl[(v >> 12) & 63];
    out += tbl[(v >> 6) & 63];
    out += '=';
  }
  return out;
}

std::string websocket_accept(const std::string & key)
{
  return base64_encode(sha1(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"));
}

bool valid_utf8(const std::string & s)
{
  const auto * p = reinterpret_cast<const unsigned char *>(s.data());
  const size_t n = s.size();
  size_t i = 0;
  auto cont = [&](size_t k) {return k < n && (p[k] & 0xC0) == 0x80;};
  while (i < n) {
    const unsigned char c = p[i];
    if (c < 0x80) {
      ++i;
    } else if (c >= 0xC2 && c <= 0xDF) {
      if (!cont(i + 1)) {return false;}
      i += 2;
    } else if (c == 0xE0) {
      if (i + 1 >= n || p[i + 1] < 0xA0 || p[i + 1] > 0xBF || !cont(i + 2)) {return false;}
      i += 3;
    } else if ((c >= 0xE1 && c <= 0xEC) || c == 0xEE || c == 0xEF) {
      if (!cont(i + 1) || !cont(i + 2)) {return false;}
      i += 3;
    } else if (c == 0xED) {
      if (i + 1 >= n || p[i + 1] < 0x80 || p[i + 1] > 0x9F || !cont(i + 2)) {return false;}
      i += 3;
    } else if (c == 0xF0) {
      if (i + 1 >= n || p[i + 1] < 0x90 || p[i + 1] > 0xBF || !cont(i + 2) || !cont(i + 3)) {
        return false;
      }
      i += 4;
    } else if (c >= 0xF1 && c <= 0xF3) {
      if (!cont(i + 1) || !cont(i + 2) || !cont(i + 3)) {return false;}
      i += 4;
    } else if (c == 0xF4) {
      if (i + 1 >= n || p[i + 1] < 0x80 || p[i + 1] > 0x8F || !cont(i + 2) || !cont(i + 3)) {
        return false;
      }
      i += 4;
    } else {
      return false;
    }
  }
  return true;
}

bool origin_matches(const std::string & pattern, const std::string & origin)
{
  size_t p = 0, o = 0, star = std::string::npos, mark = 0;
  auto eq = [](char a, char b) {
      return std::tolower(static_cast<unsigned char>(a)) == std::tolower(static_cast<unsigned char>(b));
    };
  while (o < origin.size()) {
    if (p < pattern.size() && pattern[p] == '*') {
      star = p++;
      mark = o;
    } else if (p < pattern.size() && eq(pattern[p], origin[o])) {
      ++p;
      ++o;
    } else if (star != std::string::npos) {
      p = star + 1;
      o = ++mark;
    } else {
      return false;
    }
  }
  while (p < pattern.size() && pattern[p] == '*') {++p;}
  return p == pattern.size();
}

std::string encode_frame(uint8_t opcode, const std::string & payload)
{
  std::string f;
  f.reserve(payload.size() + 10);
  f += static_cast<char>(0x80 | (opcode & 0x0F));
  const uint64_t n = payload.size();
  if (n < 126) {
    f += static_cast<char>(n);
  } else if (n <= 0xFFFF) {
    f += static_cast<char>(126);
    f += static_cast<char>((n >> 8) & 0xFF);
    f += static_cast<char>(n & 0xFF);
  } else {
    f += static_cast<char>(127);
    for (int i = 7; i >= 0; --i) {f += static_cast<char>((n >> (i * 8)) & 0xFF);}
  }
  f += payload;
  return f;
}

namespace
{

constexpr uint8_t kText = 0x1, kBinary = 0x2, kClose = 0x8, kPing = 0x9, kPong = 0xA;
constexpr size_t kMaxHandshake = 8192;
constexpr double kHandshakeTimeout = 10.0;
constexpr double kCloseTimeout = 2.0;

std::string lower(std::string s)
{
  for (auto & c : s) {c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));}
  return s;
}

std::string trim(const std::string & s)
{
  size_t a = 0, b = s.size();
  while (a < b && (s[a] == ' ' || s[a] == '\t')) {++a;}
  while (b > a && (s[b - 1] == ' ' || s[b - 1] == '\t' || s[b - 1] == '\r')) {--b;}
  return s.substr(a, b - a);
}

bool has_token(const std::string & header_value, const std::string & token)
{
  const std::string v = lower(header_value);
  size_t start = 0;
  while (start <= v.size()) {
    size_t end = v.find(',', start);
    if (end == std::string::npos) {end = v.size();}
    if (trim(v.substr(start, end - start)) == token) {return true;}
    start = end + 1;
  }
  return false;
}

std::string http_response(const std::string & status, const std::string & body,
  const std::string & extra = "")
{
  return "HTTP/1.1 " + status + "\r\nContent-Type: text/plain; charset=utf-8\r\n" +
         "Content-Length: " + std::to_string(body.size()) + "\r\n" + extra +
         "Connection: close\r\n\r\n" + body;
}

void set_nonblock(int fd)
{
  const int fl = fcntl(fd, F_GETFL, 0);
  if (fl >= 0) {fcntl(fd, F_SETFL, fl | O_NONBLOCK);}
}

}  // namespace

// ------------------------------------------------------------------ server

struct WsServer::Conn
{
  enum class State { Handshake, Open, Closing };

  ClientId id = 0;
  int fd = -1;
  std::string peer;
  State state = State::Handshake;
  std::string in;
  std::deque<OutMsg> out;
  size_t out_offset = 0;
  size_t queue_bytes = 0;
  LinkMonitor monitor;
  double opened_t = 0.0;
  double last_rx = 0.0;
  double last_ping = 0.0;
  double close_deadline = 0.0;
  bool wr_shut = false;
  bool dead = false;
  bool announced = false;  // on_open was delivered
  std::string close_reason;

  explicit Conn(double t)
  : monitor(t), opened_t(t), last_rx(t), last_ping(t) {}
};

WsServer::WsServer(Options options)
: opt_(std::move(options))
{
  t0_ = std::chrono::duration<double>(std::chrono::steady_clock::now().time_since_epoch()).count();
}

WsServer::~WsServer() {stop();}

double WsServer::now() const
{
  return std::chrono::duration<double>(std::chrono::steady_clock::now().time_since_epoch()).count() -
         t0_;
}

void WsServer::log(const std::string & line)
{
  if (on_log) {on_log(line);}
}

bool WsServer::start(std::string * error)
{
  if (running_) {return true;}
  auto fail = [&](const std::string & what) {
      if (error) {*error = what + ": " + std::strerror(errno);}
      if (listen_fd_ >= 0) {::close(listen_fd_);}
      listen_fd_ = -1;
      return false;
    };

  addrinfo hints{};
  hints.ai_family = AF_UNSPEC;
  hints.ai_socktype = SOCK_STREAM;
  hints.ai_flags = AI_PASSIVE | AI_NUMERICSERV;
  addrinfo * res = nullptr;
  const std::string port = std::to_string(opt_.port);
  const int gai = getaddrinfo(opt_.host.empty() ? nullptr : opt_.host.c_str(), port.c_str(), &hints,
      &res);
  if (gai != 0) {
    if (error) {*error = "cannot resolve host '" + opt_.host + "': " + gai_strerror(gai);}
    return false;
  }
  int last_errno = 0;
  for (addrinfo * ai = res; ai; ai = ai->ai_next) {
    const int fd = ::socket(ai->ai_family, ai->ai_socktype, ai->ai_protocol);
    if (fd < 0) {
      last_errno = errno;
      continue;
    }
    fcntl(fd, F_SETFD, FD_CLOEXEC);
    int one = 1;
    setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &one, sizeof(one));
    if (::bind(fd, ai->ai_addr, ai->ai_addrlen) == 0 && ::listen(fd, 16) == 0) {
      listen_fd_ = fd;
      break;
    }
    last_errno = errno;
    ::close(fd);
  }
  freeaddrinfo(res);
  if (listen_fd_ < 0) {
    errno = last_errno;
    return fail("cannot listen on " + opt_.host + ":" + port);
  }
  set_nonblock(listen_fd_);

  sockaddr_storage ss{};
  socklen_t len = sizeof(ss);
  if (getsockname(listen_fd_, reinterpret_cast<sockaddr *>(&ss), &len) == 0) {
    if (ss.ss_family == AF_INET) {
      bound_port_ = ntohs(reinterpret_cast<sockaddr_in *>(&ss)->sin_port);
    } else if (ss.ss_family == AF_INET6) {
      bound_port_ = ntohs(reinterpret_cast<sockaddr_in6 *>(&ss)->sin6_port);
    }
  }

  int fds[2];
  if (pipe(fds) != 0) {return fail("cannot create wake pipe");}
  wake_r_ = fds[0];
  wake_w_ = fds[1];
  set_nonblock(wake_r_);
  set_nonblock(wake_w_);
  fcntl(wake_r_, F_SETFD, FD_CLOEXEC);
  fcntl(wake_w_, F_SETFD, FD_CLOEXEC);

  running_ = true;
  thread_ = std::thread([this] {loop();});
  return true;
}

void WsServer::stop()
{
  if (!running_.exchange(false)) {return;}
  wake();
  if (thread_.joinable()) {thread_.join();}
  std::lock_guard<std::mutex> lk(mu_);
  for (auto & kv : conns_) {
    if (kv.second->fd >= 0) {::close(kv.second->fd);}
  }
  conns_.clear();
  if (listen_fd_ >= 0) {::close(listen_fd_);}
  if (wake_r_ >= 0) {::close(wake_r_);}
  if (wake_w_ >= 0) {::close(wake_w_);}
  listen_fd_ = wake_r_ = wake_w_ = -1;
}

void WsServer::wake()
{
  if (wake_w_ >= 0) {
    const char b = 1;
    ssize_t r = ::write(wake_w_, &b, 1);
    (void)r;
  }
}

std::vector<WsServer::ClientId> WsServer::clients() const
{
  std::lock_guard<std::mutex> lk(mu_);
  std::vector<ClientId> ids;
  for (const auto & kv : conns_) {
    if (kv.second->state == Conn::State::Open && !kv.second->dead) {ids.push_back(kv.first);}
  }
  return ids;
}

size_t WsServer::client_count() const {return clients().size();}

void WsServer::enqueue_locked(Conn & c, std::string wire, const std::string & topic, bool droppable)
{
  const double t = now();
  const size_t n = wire.size();
  c.out.push_back({std::move(wire), topic, droppable});
  c.queue_bytes += n;
  if (c.state == Conn::State::Open) {c.monitor.on_demand(t, topic, n);}

  if (c.queue_bytes <= opt_.max_queue_bytes) {return;}
  // Over the limit: drop the oldest droppable messages, never the one being written.
  for (size_t i = (c.out_offset > 0 ? 1 : 0); i < c.out.size() && c.queue_bytes > opt_.max_queue_bytes; ) {
    if (c.out[i].droppable) {
      c.queue_bytes -= c.out[i].wire.size();
      c.monitor.on_dropped(t, c.out[i].topic, 1);
      c.out.erase(c.out.begin() + static_cast<std::ptrdiff_t>(i));
    } else {
      ++i;
    }
  }
  if (c.queue_bytes > 4 * opt_.max_queue_bytes) {
    c.dead = true;
    c.close_reason = "send queue full of undroppable messages (client too slow)";
  }
}

void WsServer::send(ClientId id, const std::string & text, const std::string & topic, Delivery d)
{
  {
    std::lock_guard<std::mutex> lk(mu_);
    auto it = conns_.find(id);
    if (it == conns_.end() || it->second->state != Conn::State::Open || it->second->dead) {return;}
    enqueue_locked(*it->second, encode_frame(kText, text), topic, d == Delivery::Droppable);
  }
  wake();
}

void WsServer::broadcast(const std::string & text, const std::string & topic, Delivery d,
  ClientId except)
{
  bool any = false;
  {
    std::lock_guard<std::mutex> lk(mu_);
    std::string wire;
    for (auto & kv : conns_) {
      Conn & c = *kv.second;
      if (kv.first == except || c.state != Conn::State::Open || c.dead) {continue;}
      if (wire.empty()) {wire = encode_frame(kText, text);}
      enqueue_locked(c, wire, topic, d == Delivery::Droppable);
      any = true;
    }
  }
  if (any) {wake();}
}

std::vector<WsServer::ClientReport> WsServer::link_reports(const LinkConfig & cfg)
{
  std::lock_guard<std::mutex> lk(mu_);
  std::vector<ClientReport> out;
  const double t = now();
  for (auto & kv : conns_) {
    Conn & c = *kv.second;
    if (c.state != Conn::State::Open || c.dead) {continue;}
    out.push_back({kv.first, c.peer, c.monitor.tick(t, c.queue_bytes, cfg)});
  }
  return out;
}

void WsServer::start_close_locked(Conn & c, uint16_t code, const std::string & reason)
{
  if (c.state == Conn::State::Closing) {return;}
  const bool was_open = c.state == Conn::State::Open;
  c.state = Conn::State::Closing;
  c.close_deadline = now() + kCloseTimeout;
  if (c.close_reason.empty()) {c.close_reason = reason;}
  if (was_open) {
    std::string payload;
    payload += static_cast<char>((code >> 8) & 0xFF);
    payload += static_cast<char>(code & 0xFF);
    payload += reason.substr(0, 120);
    // Pending frames are no longer useful once we close.
    while (c.out.size() > (c.out_offset > 0 ? 1u : 0u)) {
      c.queue_bytes -= c.out.back().wire.size();
      c.out.pop_back();
    }
    c.out.push_back({encode_frame(kClose, payload), "", false});
    c.queue_bytes += c.out.back().wire.size();
  }
}

void WsServer::accept_clients(std::vector<std::pair<ClientId, std::string>> & /*opened*/)
{
  for (;;) {
    sockaddr_storage ss{};
    socklen_t len = sizeof(ss);
    const int fd = ::accept(listen_fd_, reinterpret_cast<sockaddr *>(&ss), &len);
    if (fd < 0) {
      if (errno == EINTR) {continue;}
      return;  // EAGAIN or a transient error
    }
    fcntl(fd, F_SETFD, FD_CLOEXEC);
    set_nonblock(fd);
    if (conns_.size() >= opt_.max_clients * 2) {
      ::close(fd);
      log("refused a connection: too many open connections");
      continue;
    }
    int one = 1;
    setsockopt(fd, IPPROTO_TCP, TCP_NODELAY, &one, sizeof(one));
#ifdef SO_NOSIGPIPE
    setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &one, sizeof(one));
#endif
    if (opt_.socket_send_buffer > 0) {
      int sz = static_cast<int>(opt_.socket_send_buffer);
      setsockopt(fd, SOL_SOCKET, SO_SNDBUF, &sz, sizeof(sz));
    }
    char host[NI_MAXHOST] = "?", serv[NI_MAXSERV] = "?";
    getnameinfo(reinterpret_cast<sockaddr *>(&ss), len, host, sizeof(host), serv, sizeof(serv),
      NI_NUMERICHOST | NI_NUMERICSERV);
    auto c = std::make_unique<Conn>(now());
    c->id = next_id_++;
    c->fd = fd;
    c->peer = std::string(host) + ":" + serv;
    conns_[c->id] = std::move(c);
  }
}

bool WsServer::handle_handshake(Conn & c)
{
  const size_t end = c.in.find("\r\n\r\n");
  if (end == std::string::npos) {
    if (c.in.size() > kMaxHandshake) {
      c.out.push_back({http_response("431 Request Header Fields Too Large", "Request too large.\n"),
          "", false});
      c.queue_bytes += c.out.back().wire.size();
      start_close_locked(c, 1002, "handshake too large");
    }
    return false;
  }
  const std::string head = c.in.substr(0, end);
  c.in.erase(0, end + 4);

  std::map<std::string, std::string> h;
  size_t pos = head.find("\r\n");
  const std::string request_line = head.substr(0, pos);
  while (pos != std::string::npos) {
    const size_t next = head.find("\r\n", pos + 2);
    const std::string line = head.substr(pos + 2, next == std::string::npos ? std::string::npos :
        next - pos - 2);
    const size_t colon = line.find(':');
    if (colon != std::string::npos) {
      const std::string name = lower(trim(line.substr(0, colon)));
      const std::string value = trim(line.substr(colon + 1));
      h[name] = h.count(name) ? h[name] + ", " + value : value;
    }
    pos = next;
  }

  auto reject = [&](const std::string & status, const std::string & body,
      const std::string & extra = "") {
      c.out.push_back({http_response(status, body, extra), "", false});
      c.queue_bytes += c.out.back().wire.size();
      start_close_locked(c, 1002, "rejected: " + status);
      log("rejected " + c.peer + ": " + status + " " + trim(body));
      return false;
    };

  if (request_line.compare(0, 4, "GET ") != 0) {
    return reject("405 Method Not Allowed", "Only GET is supported.\n", "Allow: GET\r\n");
  }
  if (!h.count("upgrade") || !has_token(h["upgrade"], "websocket")) {
    c.out.push_back({http_response("200 OK",
        "Rushdun ROS bridge is running. Connect the Rushdun app to this address with ws://.\n"),
        "", false});
    c.queue_bytes += c.out.back().wire.size();
    start_close_locked(c, 1000, "plain HTTP request");
    return false;
  }
  if (!h.count("connection") || !has_token(h["connection"], "upgrade")) {
    return reject("400 Bad Request", "Missing 'Connection: Upgrade'.\n");
  }
  if (h["sec-websocket-version"] != "13") {
    return reject("426 Upgrade Required", "WebSocket version 13 required.\n",
        "Sec-WebSocket-Version: 13\r\n");
  }
  const std::string key = h["sec-websocket-key"];
  if (key.size() != 24 || key.compare(22, 2, "==") != 0) {
    return reject("400 Bad Request", "Missing or invalid Sec-WebSocket-Key.\n");
  }
  if (h.count("origin")) {
    const std::string origin = h["origin"];
    bool ok = opt_.allowed_origins.empty();
    for (const auto & pat : opt_.allowed_origins) {
      if (origin_matches(pat, origin)) {
        ok = true;
        break;
      }
    }
    if (!ok) {
      return reject("403 Forbidden",
          "Origin '" + origin + "' is not in allowed_origins.\n");
    }
  } else if (!opt_.allow_missing_origin) {
    return reject("403 Forbidden", "An Origin header is required.\n");
  }
  size_t open_count = 0;
  for (const auto & kv : conns_) {
    if (kv.second->state == Conn::State::Open && !kv.second->dead) {++open_count;}
  }
  if (open_count >= opt_.max_clients) {
    return reject("503 Service Unavailable", "Too many clients.\n");
  }

  const std::string resp = "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\n"
    "Connection: Upgrade\r\nSec-WebSocket-Accept: " + websocket_accept(key) + "\r\n\r\n";
  c.out.push_back({resp, "", false});
  c.queue_bytes += resp.size();
  c.state = Conn::State::Open;
  c.monitor = LinkMonitor(now());
  return true;
}

bool WsServer::handle_frames(Conn & c, std::vector<std::pair<ClientId, std::string>> & messages)
{
  size_t pos = 0;
  bool ok = true;
  for (;;) {
    const size_t avail = c.in.size() - pos;
    if (avail < 2) {break;}
    const auto * p = reinterpret_cast<const unsigned char *>(c.in.data() + pos);
    const bool fin = p[0] & 0x80;
    const unsigned rsv = p[0] & 0x70;
    const uint8_t op = p[0] & 0x0F;
    const bool masked = p[1] & 0x80;
    uint64_t len = p[1] & 0x7F;
    size_t hdr = 2;
    if (len == 126) {
      if (avail < 4) {break;}
      len = (uint64_t(p[2]) << 8) | p[3];
      hdr = 4;
    } else if (len == 127) {
      if (avail < 10) {break;}
      len = 0;
      for (int i = 0; i < 8; ++i) {len = (len << 8) | p[2 + i];}
      hdr = 10;
      if (len >> 63) {
        start_close_locked(c, 1002, "invalid frame length");
        ok = false;
        break;
      }
    }
    if (rsv) {
      start_close_locked(c, 1002, "reserved bits set");
      ok = false;
      break;
    }
    if (!masked) {
      start_close_locked(c, 1002, "client frames must be masked");
      ok = false;
      break;
    }
    if (op >= 0x8 && (!fin || len > 125)) {
      start_close_locked(c, 1002, "invalid control frame");
      ok = false;
      break;
    }
    if (len > opt_.max_message_bytes) {
      start_close_locked(c, 1009, "message too big");
      ok = false;
      break;
    }
    if (avail < hdr + 4 + len) {break;}
    const unsigned char * mask = p + hdr;
    std::string payload(reinterpret_cast<const char *>(p + hdr + 4), static_cast<size_t>(len));
    for (size_t i = 0; i < payload.size(); ++i) {payload[i] = static_cast<char>(payload[i] ^ mask[i % 4]);}
    pos += hdr + 4 + static_cast<size_t>(len);

    if (c.state == Conn::State::Closing) {continue;}  // ignore anything after our close
    if (op == kText) {
      if (!fin) {
        start_close_locked(c, 1003, "fragmented messages are not supported");
        ok = false;
        break;
      }
      if (!valid_utf8(payload)) {
        start_close_locked(c, 1007, "invalid UTF-8");
        ok = false;
        break;
      }
      messages.emplace_back(c.id, std::move(payload));
    } else if (op == kPing) {
      enqueue_locked(c, encode_frame(kPong, payload), "", false);
    } else if (op == kPong) {
      // keepalive answer, nothing to do
    } else if (op == kClose) {
      uint16_t code = 1000;
      if (payload.size() >= 2) {
        code = static_cast<uint16_t>((static_cast<unsigned char>(payload[0]) << 8) |
          static_cast<unsigned char>(payload[1]));
      }
      if (code == 1005 || code == 1006 || code == 1015 || code < 1000) {code = 1000;}
      start_close_locked(c, code, "closed by client");
      break;
    } else if (op == 0x0) {
      start_close_locked(c, 1003, "fragmented messages are not supported");
      ok = false;
      break;
    } else if (op == kBinary) {
      start_close_locked(c, 1003, "binary messages are not supported");
      ok = false;
      break;
    } else {
      start_close_locked(c, 1002, "unknown opcode");
      ok = false;
      break;
    }
  }
  if (pos >= c.in.size()) {
    c.in.clear();
  } else {
    c.in.erase(0, pos);
  }
  if (c.state == Conn::State::Closing) {c.in.clear();}
  return ok;
}

bool WsServer::flush(Conn & c)
{
  const double t = now();
  while (!c.out.empty()) {
    OutMsg & m = c.out.front();
    const ssize_t n = ::send(c.fd, m.wire.data() + c.out_offset, m.wire.size() - c.out_offset,
        MSG_NOSIGNAL);
    if (n > 0) {
      c.out_offset += static_cast<size_t>(n);
      c.queue_bytes -= static_cast<size_t>(n);
      c.monitor.on_sent(t, static_cast<size_t>(n));
      if (c.out_offset == m.wire.size()) {
        c.out.pop_front();
        c.out_offset = 0;
      }
    } else if (n < 0 && errno == EINTR) {
      continue;
    } else if (n < 0 && (errno == EAGAIN || errno == EWOULDBLOCK)) {
      break;
    } else {
      if (c.close_reason.empty()) {c.close_reason = std::string("write failed: ") + std::strerror(errno);}
      return false;
    }
  }
  return true;
}

void WsServer::loop()
{
  std::vector<pollfd> pfds;
  std::vector<ClientId> ids;
  char buf[65536];
  while (running_) {
    pfds.clear();
    ids.clear();
    pfds.push_back({listen_fd_, POLLIN, 0});
    pfds.push_back({wake_r_, POLLIN, 0});
    {
      std::lock_guard<std::mutex> lk(mu_);
      for (auto & kv : conns_) {
        short ev = POLLIN;
        if (!kv.second->out.empty()) {ev |= POLLOUT;}
        pfds.push_back({kv.second->fd, ev, 0});
        ids.push_back(kv.first);
      }
    }
    const int pr = ::poll(pfds.data(), pfds.size(), 100);
    if (pr < 0 && errno != EINTR) {
      log(std::string("poll failed: ") + std::strerror(errno));
      break;
    }
    if (pfds[1].revents & POLLIN) {
      while (::read(wake_r_, buf, sizeof(buf)) > 0) {}
    }

    std::vector<std::pair<ClientId, std::string>> opened, messages, closed;
    {
      std::lock_guard<std::mutex> lk(mu_);
      if (pfds[0].revents & POLLIN) {accept_clients(opened);}
      const double t = now();
      for (size_t k = 0; k < ids.size(); ++k) {
        auto it = conns_.find(ids[k]);
        if (it == conns_.end()) {continue;}
        Conn & c = *it->second;
        const short re = pfds[k + 2].revents;
        bool eof = false;
        if (re & (POLLIN | POLLHUP | POLLERR)) {
          for (;;) {
            const ssize_t n = ::recv(c.fd, buf, sizeof(buf), 0);
            if (n > 0) {
              c.last_rx = t;
              if (c.state != Conn::State::Closing) {c.in.append(buf, static_cast<size_t>(n));}
              if (c.in.size() > opt_.max_message_bytes + kMaxHandshake + 16) {break;}
              continue;
            }
            if (n == 0) {eof = true;} else if (errno == EINTR) {continue;} else if (errno != EAGAIN &&
              errno != EWOULDBLOCK)
            {
              eof = true;
            }
            break;
          }
          if (re & POLLNVAL) {eof = true;}
        }
        if (c.state == Conn::State::Handshake && !c.in.empty()) {
          if (handle_handshake(c)) {
            opened.emplace_back(c.id, c.peer);
            c.announced = true;
          }
        }
        if (c.state == Conn::State::Open && !c.in.empty()) {handle_frames(c, messages);}

        // Timers.
        if (c.state == Conn::State::Handshake && t - c.opened_t > kHandshakeTimeout) {
          c.dead = true;
          c.close_reason = "handshake timeout";
        }
        if (c.state == Conn::State::Open) {
          if (opt_.idle_timeout_s > 0 && t - c.last_rx > opt_.idle_timeout_s) {
            start_close_locked(c, 1001, "idle timeout");
          } else if (opt_.ping_interval_s > 0 && t - c.last_ping > opt_.ping_interval_s) {
            c.last_ping = t;
            enqueue_locked(c, encode_frame(kPing, "rushdun"), "", false);
          }
        }

        if (!c.dead && !c.out.empty() && !flush(c)) {c.dead = true;}
        if (c.state == Conn::State::Closing && c.out.empty() && !c.wr_shut) {
          ::shutdown(c.fd, SHUT_WR);
          c.wr_shut = true;
        }
        if (eof) {
          c.dead = true;
          if (c.close_reason.empty()) {c.close_reason = "connection closed";}
        }
        if (c.state == Conn::State::Closing && t > c.close_deadline) {c.dead = true;}
      }
      for (auto it = conns_.begin(); it != conns_.end(); ) {
        Conn & c = *it->second;
        if (!c.dead) {
          ++it;
          continue;
        }
        ::close(c.fd);
        if (c.announced) {closed.emplace_back(c.id, c.close_reason.empty() ? "closed" : c.close_reason);}
        it = conns_.erase(it);
      }
    }

    for (auto & o : opened) {
      log("client " + std::to_string(o.first) + " connected from " + o.second);
      if (on_open) {on_open(o.first, o.second);}
    }
    for (auto & m : messages) {
      if (on_message) {on_message(m.first, m.second);}
    }
    for (auto & c : closed) {
      log("client " + std::to_string(c.first) + " disconnected: " + c.second);
      if (on_close) {on_close(c.first, c.second);}
    }
  }
}

}  // namespace rushdun
